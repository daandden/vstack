#!/usr/bin/env python3
"""Drive the UI-only Flow panel beside ordinary ask, and separate answer recording, in native omp."""
import argparse
from contextlib import ExitStack
import errno
import fcntl
import json
from html.parser import HTMLParser
import os
from pathlib import Path
import pty
import re
import select
import shlex
import shutil
import signal
import socket
import struct
import subprocess
import tempfile
import termios
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import urlopen

from flow_native_answers import NativeAnswers, click_point, initial_questions, question as native_question
from flow_native_outcomes import CASES as OUTCOME_CASES, CONTINUE, REQUIRED, STEER, NativeOutcomes, non_consent

NOTE = '[data-role="omp.btw.note"]'
PANEL_BODY = '[data-role="vstack.flow-panel.body"]'
FORM = '[data-role="omp.ask.card"]'
COMPOSER = '.tn-pane.on:not(.off) .sf-editor'


def owned_processes(home, port):
    # A detached CLI or worker no longer has omp as its parent. Match the unique run HOME instead.
    home_arg = re.escape(str(home))
    namespace = re.compile(rf"(?<!\S)HOME={home_arg}(?!\S)")
    host = re.compile(rf"/(?:managed-host|host)\.ts --home {home_arg} --port {port}(?!\S)")
    result = subprocess.run(["ps", "axeww", "-o", "pid=,stat=,command="], check=True,
                            capture_output=True, text=True, errors="replace", timeout=5)
    processes = []
    for line in result.stdout.splitlines():
        pid, state, command = line.split(maxsplit=2)
        if not state.startswith("Z") and namespace.search(command):
            processes.append({"pid": int(pid), "kind": "host" if host.search(command) else "client"})
    return processes


def stop_host_clients(home, port, stopped):
    sent = set()
    start = time.monotonic()
    while True:
        clients = [p["pid"] for p in owned_processes(home, port) if p["kind"] == "client"]
        if not clients:
            return
        elapsed = time.monotonic() - start
        if elapsed >= 5:
            raise RuntimeError(f"Flow host clients still running: {clients}")
        sig = signal.SIGTERM if elapsed < 1 else signal.SIGKILL
        for pid in clients:
            if (pid, sig) not in sent:
                try:
                    os.kill(pid, sig)
                except ProcessLookupError:
                    continue
                sent.add((pid, sig))
                stopped.append({"pid": pid, "signal": sig.name})
        time.sleep(0.05)


def verify_host_stopped(home, port, cleanup):
    deadline = time.monotonic() + 5
    while True:
        cleanup["remaining_processes"] = owned_processes(home, port)
        with socket.socket() as probe:
            probe.settimeout(1)
            result = probe.connect_ex(("127.0.0.1", port))
        if result not in (0, errno.ECONNREFUSED):
            raise OSError(result, f"Cannot inspect Flow host port {port}: {os.strerror(result)}")
        cleanup["port_listening"] = result == 0
        if not cleanup["port_listening"] and not cleanup["remaining_processes"]:
            return
        if time.monotonic() >= deadline:
            raise RuntimeError(f"Flow host port {port} listening: {cleanup['port_listening']}; "
                               f"run processes still present: {cleanup['remaining_processes']}")
        time.sleep(0.05)


def save(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def lines(path):
    if not path.exists():
        return []
    result = []
    records = path.read_text().splitlines(keepends=True)
    for index, line in enumerate(records):
        try:
            result.append(json.loads(line))
        except json.JSONDecodeError:
            if index == len(records) - 1 and not line.endswith(("\n", "\r")):
                break
            raise
    return result


def plain(data):
    text = data.decode("utf-8", errors="replace")
    text = re.sub(r"\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)", "", text)
    text = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", text)
    return re.sub(r"\x1b[^\n]", "", text).replace("\r", "")


def control_names(html):
    if not isinstance(html, str):
        return []

    class Controls(HTMLParser):
        def __init__(self):
            super().__init__()
            self.all_names = {}
            self.form_names = None
            self.in_form = False

        def handle_starttag(self, tag, attrs):
            if tag == "form" and self.form_names is None:
                self.form_names = {}
                self.in_form = True
            attrs = dict(attrs)
            if tag in ("input", "select", "textarea") and attrs.get("name"):
                if tag == "input" and (attrs.get("type") or "").lower() in (
                    "hidden", "button", "file", "submit", "reset", "image",
                ):
                    return
                self.all_names[attrs["name"]] = None
                if self.in_form:
                    self.form_names[attrs["name"]] = None

        def handle_endtag(self, tag):
            if tag == "form":
                self.in_form = False

    parser = Controls()
    parser.feed(html)
    parser.close()
    return list(parser.form_names if parser.form_names is not None else parser.all_names)


def fixture_ask(receipt):
    return {"html": receipt["ask"]["html"]}


def renamed_ask(receipt):
    first = receipt["ask"]["questions"][0]["id"]
    return {"html": receipt["ask"]["html"].replace(f'name="{first}"', 'name="renamed-control"')}


def html_answers(result):
    text = result["content"][0]["text"]
    header = "User answers:\n"
    assert text.startswith(header), text
    return json.JSONDecoder().raw_decode(text[len(header):])[0]


def recorded_answers(stage):
    return {question["id"]: question["answer"] for question in stage["questions"]
            if "response" in question["answer"]}


def actual_model(args, stack):
    import hashlib

    checkout, run = (Path(p).resolve() for p in (args.checkout, args.run))
    source = Path(args.session_source or os.environ.get("PI_SESSION_FILE", ""))
    records = lines(source)
    model = next((r["model"] for r in reversed(records) if r.get("type") == "model_change"), None)
    thinking = next((r["thinkingLevel"] for r in reversed(records) if r.get("type") == "thinking_level_change"), None)
    if not model or not thinking:
        raise RuntimeError("Session source lacks the last model or thinking record")
    run.mkdir(parents=True, exist_ok=False)
    prompt, config = Path(args.prompt).resolve(), Path(args.config).resolve()
    env = {k: v for k, v in os.environ.items() if not k.startswith(("PI_", "OMP_"))}
    env.update(PI_CONFIG_FILES=str(config), TERM="xterm-256color")
    with socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        env["VSTACK_FLOW_PORT"] = str(free.getsockname()[1])
    flow_home = run / "flow-home"
    scenario = prompt.read_text()
    guidance = (
        f"\n\nRuntime isolation for this disposable evaluation: retain real HOME for credentials, "
        f"but use the checkout CLI at {checkout / 'plugin/skills/flow-page/scripts/flow-page.ts'} "
        f"with explicit --home {shlex.quote(str(flow_home))} on every Flow command, "
        "including publication, recovery, export, closure, and host cleanup. "
        "Use your own fresh session and agent identity. Let the CLI start its owned host on demand "
        "using VSTACK_FLOW_PORT. The normal-HOME native extension is intentionally unbound; "
        "this proves explicit isolated CLI publication plus ordinary native ask, not automatic "
        "binding or Flow-card acceptance. VSTACK_FLOW_PORT cannot override an existing discovery "
        "record. Do not launch host.ts directly or alter normal-HOME discovery, secrets, bindings, "
        "or hosts. Do not stop foreign listeners, including port 51417. "
        "Write scenario outputs only in this run directory."
    )
    effective_prompt = scenario + guidance
    sessions = run / "sessions"
    argv = ["omp", "--no-title", "--model", model, "--thinking", thinking,
            "--approval-mode", "yolo", "--no-rules", "--no-context-files",
            "--no-extensions", "-e", str(checkout / "plugin"),
            "--config", str(config), "--session-dir", str(sessions),
            "--cwd", str(run), effective_prompt]
    save(run / "launch.json", {"argv": argv, "session_source": str(source), "model": model,
         "thinking": thinking, "checkout": str(checkout), "renderer": "tern" if args.tern else "classic",
         "prompt_sha256": hashlib.sha256(prompt.read_bytes()).hexdigest(),
         "config_sha256": hashlib.sha256(config.read_bytes()).hexdigest(),
         "effective_prompt_sha256": hashlib.sha256(effective_prompt.encode()).hexdigest(),
         "flow_home": str(flow_home), "flow_cli_guidance": guidance.strip(),
         "normal_home_extension_bound": False, "normal_home_binding_card_proven": False,
         "cleared_variables": [k for k in os.environ if k.startswith(("PI_", "OMP_"))],
         "home": env.get("HOME"), "port": env["VSTACK_FLOW_PORT"],
         "automated_controller": args.case, "human_consent": False})
    master = child = tern = None
    if args.tern:
        helper = Path(__file__).resolve().with_name("tern-verify")
        outside = Path(stack.enter_context(tempfile.TemporaryDirectory(prefix="vstack-verify-", dir="/tmp")))
        window = outside / "tern"
        window.mkdir()
        tern_env = {"PATH": env["PATH"], "HOME": str(window / "data/home"), "TERM": "xterm-256color",
                    "TERN_VERIFY_HOME": str(window / "data/home"), "VSTACK_CHECKOUT": str(checkout)}

        def tern(*words):
            result = subprocess.run([helper, words[0], window, *map(str, words[1:])], env=tern_env,
                                    capture_output=True, text=True, timeout=32)
            with (run / "tern-commands.jsonl").open("a") as log:
                log.write(json.dumps({"argv": words, "exit": result.returncode, "stdout": result.stdout,
                                      "stderr": result.stderr}) + "\n")
            result.check_returncode()
            return result.stdout

        def stop_window():
            if (window / "data").exists():
                tern("stop")

        stack.callback(stop_window)
        tern("start")
        tern("doctor")
        pane = json.loads(tern("ctl", "state"))["focused"]["id"]
        executable = str(Path(shutil.which("omp")).resolve())
        command = ["env", f"HOME={env['HOME']}", f"PI_CONFIG_FILES={config}",
                   f"VSTACK_FLOW_PORT={env['VSTACK_FLOW_PORT']}", executable, *argv[1:]]
        tern("tern", "run", pane, shlex.join(command))
    else:
        master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 55, 180, 0, 0))
        child = subprocess.Popen(argv, cwd=run, env=env, stdin=slave, stdout=slave, stderr=slave,
                                 start_new_session=True, preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0))
        os.close(slave)
    summary = {"transport_complete": False, "human_consent": False, "case": args.case}

    message_sessions = {}

    def messages():
        current = []
        for session_file in sessions.rglob("*.jsonl"):
            for record in lines(session_file):
                if record.get("type") == "message":
                    message = record["message"]
                    if message.get("role") == "toolResult":
                        message_sessions[message["toolCallId"]] = session_file
                    current.append(message)
        return current

    def send(label, value):
        inputs.append({"at_seconds": time.monotonic() - started, "label": label,
                       "bytes_hex": value.hex(), "output_byte_offset": len(captured)})
        save(run / "inputs.json", inputs)
        os.write(master, value)

    def verify_picker(current, text):
        ask_calls = [block for message in current if message.get("role") == "assistant"
                     for block in message.get("content", []) if isinstance(block, dict)
                     and block.get("type") == "toolCall" and block.get("name") == "ask"]
        if not ask_calls:
            raise RuntimeError("Visible picker has no ordinary ask call in the native session")
        asked_html = ask_calls[-1].get("arguments", {}).get("html", "")
        expected = control_names(asked_html)
        receipts = []
        decoder = json.JSONDecoder()
        for message in current:
            if message.get("role") != "toolResult":
                continue
            values = [block.get("text", "") for block in message.get("content", [])
                      if isinstance(block, dict)]
            column_truncation = (message.get("details", {}).get("meta", {})
                                 .get("limits", {}).get("columnTruncated", {}))
            artifact_id = column_truncation.get("artifactId")
            if artifact_id is not None and re.fullmatch(r"\d+", str(artifact_id)):
                # omp stores full outputs beside the owning session's JSONL file.
                artifact_dir = message_sessions[message["toolCallId"]].with_suffix("")
                artifacts = list(artifact_dir.glob(f"{artifact_id}.*.log"))
                if len(artifacts) == 1:
                    values.append(artifacts[0].read_text())
            for value in values:
                for match in re.finditer(r"\{", value):
                    try:
                        receipt, _ = decoder.raw_decode(value[match.start():])
                    except json.JSONDecodeError:
                        continue
                    if (isinstance(receipt, dict) and isinstance(receipt.get("ask"), dict)
                            and expected and [q["id"] for q in receipt["ask"].get("questions", [])] == expected):
                        receipts.append(receipt)
        if not receipts:
            raise RuntimeError("Ordinary ask has no matching CLI publication receipt")
        receipt = receipts[-1]
        if asked_html != receipt["ask"].get("html"):
            raise RuntimeError("Ordinary ask HTML differs from the matching CLI receipt's ask.html")
        if receipt.get("live", {}).get("state") != "serving":
            raise RuntimeError(f"Question reader is unavailable: {receipt.get('live')}")
        url = receipt["live"]["url"]
        with urlopen(url.rstrip("/") + "/content", timeout=10) as response:
            content = json.loads(response.read())
        ids = [question["id"] for question in receipt["ask"]["questions"]]
        visible = {question["id"]: question for question in content["questions"]}
        if (content["flow"]["id"] != receipt["flow"] or content["revision"] != receipt["revision"]
                or any(identity not in visible for identity in ids)):
            raise RuntimeError("Live question identity differs from its publication receipt")
        save(run / "live-content.json", content)
        save(run / "publication.json", receipt)
        save(run / "ask-call.json", ask_calls[-1])
        save(run / "before-picker.json", {"elapsed_seconds": time.monotonic() - started,
             "native_submit_observed": "Submit" in text, "output_bytes": len(captured),
             "normal_home_extension_bound": False, "popup_proven": False,
             "question_context": [visible[identity] for identity in ids]})

    try:
        controlled, completed_calls = False, 0
        deadline = time.monotonic() + args.deadline_seconds
        while time.monotonic() < deadline:
            card = None
            if tern:
                card = json.loads(tern("ctl", "tree", FORM))
                chunk = (json.dumps(card) + "\n").encode()
                time.sleep(0.15)
            elif select.select([master], [], [], 0.15)[0]:
                try:
                    chunk = os.read(master, 65536)
                except OSError as error:
                    if error.errno == errno.EIO:
                        chunk = b""
                    else:
                        raise
            else:
                chunk = b""
            if chunk:
                captured.extend(chunk)
                with (run / "terminal.bin").open("ab") as log:
                    log.write(chunk)
                (run / "terminal.txt").write_text(plain(captured))
            current = messages()
            calls = [m for m in current if m.get("role") == "toolResult" and m.get("toolName") == "ask"]
            save(run / "tool-results.json", calls)
            text = plain(captured)
            form_visible = bool(card["nodes"]) if card is not None else "│   Submit" in text
            if not controlled and form_visible:
                verify_picker(current, text)
                if args.case == "cancelled":
                    buttons = json.loads(tern("ctl", "tree", FORM + " .sf-btn-label"))["nodes"]
                    cancel = next(n for n in buttons if n.get("text") == "Cancel" and n["rect"][2] > 0)
                    x, y, width, height = cancel["rect"]
                    tern("clear")
                    tern("ctl", "click", x + min(8, width / 2), y + min(8, height / 2))
                    save(run / "inputs.json", [{"label": "activate native Cancel", "rect": cancel["rect"]}])
                elif args.case == "empty":
                    count = len(json.loads((run / "publication.json").read_text())["ask"]["questions"])
                    for _ in range(count):
                        send("move to the next native field without selecting an option", b"\t")
                    send("activate native Submit without a selection", b"\r")
                controlled = True
            if calls and len(calls) != completed_calls:
                completed_calls = len(calls)
                summary["attempts"] = [{"isError": m.get("isError", False), "details": m.get("details"),
                                        "content": m.get("content")} for m in calls]
                if completed_calls == 1:
                    raw = calls[0]
                    expected = {"cancelled": "cancelled", "timeout": "timed-out", "empty": "empty"}[args.case]
                    status, _ = non_consent(raw, submitted_empty=args.case == "empty")
                    if not controlled or status != expected:
                        raise AssertionError(f"Expected {expected} from the observed native form, got {raw}")
                if calls[-1].get("isError"):
                    summary.update(transport_complete=True, aborted_tool_result=True,
                                   model_continuation_observed=False)
                    break
            if calls:
                last = current[-1] if current else {}
                content = last.get("content", [])
                terminal_reply = (last.get("role") == "assistant" and
                                  not any(b.get("type") == "toolCall" for b in content if isinstance(b, dict)))
                if terminal_reply:
                    summary["transport_complete"] = True
                    break
            if child is not None and child.poll() is not None:
                raise RuntimeError(f"omp exited {child.returncode} before the scenario completed")
        else:
            raise RuntimeError("Controller deadline reached without a terminal scenario result; this is not a picker timeout")
        summary.update(picker_observed=controlled, ask_results=completed_calls,
                       elapsed_seconds=time.monotonic() - started,
                       note="Inspect actual raw results and Flow behavior. Transport completion is not acceptance.")
    except Exception as error:
        summary["error"] = repr(error)
    finally:
        if child is not None:
            os.close(master)
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()
            summary["exit_code"] = child.returncode
        if tern:
            stop_window()
        save(run / "summary.json", summary)
        print(json.dumps(summary, indent=2))
    return 0 if summary["transport_complete"] and not summary.get("unavailable") else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkout", required=True)
    parser.add_argument("--run", required=True, help="new Verify run, with no data directory yet")
    parser.add_argument("--case", choices=["native", "native-offline", "native-answers", "tui",
                        "omp-tools", "ratchet", "cancelled", "offline", "eval", "eval-read-error", *OUTCOME_CASES],
                        default="native")
    parser.add_argument("--omp-tools", type=Path, help="omp-tools plugin directory for --case omp-tools, eval or cancel")
    parser.add_argument("--tern", action="store_true", help="drive a separate real Tern renderer and capture native link clicks")
    parser.add_argument("--headless", action="store_true", help="use the Tern Ask card beside the live page in Chromium")
    parser.add_argument("--older-card", action="store_true", help="expect an Ask card that reports no moves, with --headless --case omp-tools")
    parser.add_argument("--prompt", help="Scenario file selects actual Session-model mode, without a stub provider")
    parser.add_argument("--config", help="Actual-model isolation overlay")
    parser.add_argument("--session-source", help="Persistent caller session for model and thinking discovery")
    parser.add_argument("--deadline-seconds", type=int, default=1800)
    args = parser.parse_args()
    if (args.case == "omp-tools" and not args.omp_tools) or (args.omp_tools and args.case not in ("omp-tools", "eval", "cancel")):
        parser.error("--omp-tools PLUGIN_DIR is required for --case omp-tools and optional for --case eval or cancel")
    if args.headless and not (args.omp_tools and args.tern):
        parser.error("--headless needs --tern and --omp-tools")
    if args.older_card and not (args.headless and args.case == "omp-tools"):
        parser.error("--older-card needs --headless and --case omp-tools")
    if args.omp_tools:
        args.omp_tools = args.omp_tools.resolve()
        manifest = args.omp_tools / "package.json"
        if not manifest.is_file() or json.loads(manifest.read_text())["name"] != "omp-tools":
            parser.error(f"missing omp-tools plugin: {manifest}")
    if args.prompt:
        if not args.config or args.case not in ("cancelled", "timeout", "empty"):
            parser.error("--prompt requires --config and --case cancelled|timeout|empty")
        if args.tern != (args.case == "cancelled"):
            parser.error("actual-model cancel needs --tern; use classic TUI for timeout and empty")
        with ExitStack() as stack:
            return actual_model(args, stack)
    if args.case == "cancelled":
        parser.error("--case cancelled is for actual-model mode; use --case cancel for the localhost fixture")
    if args.case in ("native-answers", "omp-tools", "tui", "eval", "eval-read-error", "ratchet", "cancel", "later-round") and not args.tern:
        parser.error(f"--case {args.case} requires --tern for its native control gestures")
    if args.case == "tui":
        args.case = "native-answers"
        args.evidence_case = "tui"
    elif args.case == "offline":
        args.case = "native-offline"
        args.evidence_case = "offline"
    native = args.case in ("native", "native-offline", "native-answers", "omp-tools")
    checkout, run = (Path(p).resolve() for p in (args.checkout, args.run))
    if json.loads((checkout / "plugin/package.json").read_text())["name"] != "vstack":
        parser.error(f"{checkout}/plugin does not name vstack")
    binaries = ["omp", "bun", "git"] + (["tern"] if args.tern else [])
    for binary in binaries:
        if not shutil.which(binary):
            parser.error(f"missing prerequisite: {binary}")
    args.bun = Path(subprocess.check_output(["bun", "-p", "process.execPath"], text=True, timeout=10).strip())
    with ExitStack() as stack:
        return run_case(args, checkout, run, native, stack)


def run_case(args, checkout, run, native, stack):
    case = getattr(args, "evidence_case", args.case)
    out = run / ("flow-questions-" + case)
    out.mkdir(parents=True, exist_ok=False)
    data = run / "data"
    data.mkdir(exist_ok=False)
    eval_case = args.case in ("eval", "eval-read-error")
    read_fault = args.case == "eval-read-error"
    owned_window = args.tern
    follow = owned_window and not args.headless and args.case in ("native", "omp-tools")
    temp = "/tmp" if owned_window else tempfile.gettempdir()
    temp = Path(temp).resolve()
    if temp.is_relative_to(Path.home().resolve()):
        raise RuntimeError("OS temp directory is inside the real home; use TMPDIR outside it")
    outside = Path(tempfile.mkdtemp(prefix="vstack-verify-", dir=temp))
    (data / "outside").symlink_to(outside, target_is_directory=True)
    tern_run = outside / "tern"
    home = tern_run / "data/home" if owned_window else outside / "home"
    project = outside / "proj"
    project.mkdir()
    (data / "home").symlink_to(home, target_is_directory=True)
    path = os.pathsep.join([str(args.bun.parent), os.environ.get("PATH", "")])
    env = {"PATH": path, "HOME": str(home), "TERM": "xterm-256color"}
    with socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        port = free.getsockname()[1]
        env["VSTACK_FLOW_PORT"] = str(port)
    versions = {}
    pins = {"omp": "omp/19.3.0", **({"tern": "tern 0.9.40"} if args.tern else {})}
    if args.headless:
        pins = {"omp": "omp/19.9.0", "tern": "tern 1.0.7"}
    for binary, pin in pins.items():
        versions[binary] = subprocess.check_output([binary, "--version"], env=env, text=True, timeout=10).strip()
        assert versions[binary].split(" (")[0] == pin, versions
    if owned_window:
        tern_run.mkdir()
        helper = Path(__file__).resolve().with_name("tern-verify")
        tern_env = {**env, "TERN_VERIFY_HOME": str(home), "VSTACK_CHECKOUT": str(checkout)}

        def native_tern(*words):
            result = subprocess.run([helper, words[0], tern_run, *map(str, words[1:])],
                                    env=tern_env, cwd=project, capture_output=True, text=True, timeout=32)
            with (out / "tern-commands.jsonl").open("a") as log:
                log.write(json.dumps({"argv": list(words), "exit": result.returncode,
                                      "stdout": result.stdout, "stderr": result.stderr}) + "\n")
            if result.returncode:
                raise RuntimeError(f"isolated Tern {words}: {result.stdout} {result.stderr}")
            return result.stdout

        def stop_window():
            if (tern_run / "data").exists():
                for name in ("start.log", "window.log"):
                    source = tern_run / name
                    if source.exists():
                        shutil.copy2(source, out / name)
                native_tern("stop")

        stack.callback(stop_window)
        native_tern("start", *(["--headless"] if args.headless else []))
        try:
            native_tern("clear")
        except RuntimeError:
            native_tern("ctl", "tree", ".mdl, .tn-signin-card")
            native_tern("ctl", "system")
            raise
        native_tern("doctor")
        path = os.pathsep.join([str(args.bun.parent), str(Path(shutil.which("tern")).resolve().parent),
                                "/usr/bin", "/bin", "/usr/sbin", "/sbin"])
        (home / ".zprofile").write_text(f"export PATH={shlex.quote(path)}\n")
    (home / ".omp/agent").mkdir(parents=True)
    cli = checkout / "plugin/skills/flow-page/scripts/flow-page.ts"
    read_error = "fixture: ask-status could not read the bound Flow"
    failures_path = out / "ask-status-failures.txt"
    fault_marker = outside / "fail-ask-status"
    if read_fault:
        bun = args.bun
        bin_dir = outside / "bin"
        bin_dir.mkdir()
        shim = bin_dir / "bun"
        shim.write_text("#!/bin/sh\n"
                       f'if [ -f {shlex.quote(str(fault_marker))} ]; then\n'
                        '  case "$1:$2" in\n'
                        "    */flow-page/scripts/flow-page.ts:ask-status)\n"
                        f"      printf '%s\\n' {shlex.quote(read_error)} >&2\n"
                        f"      printf '%s\\n' \"$*\" >> {shlex.quote(str(failures_path))}\n"
                        "      exit 1;;\n"
                        "  esac\n"
                        "fi\n"
                        f'exec {shlex.quote(str(bun))} "$@"\n')
        shim.chmod(0o755)
        env["PATH"] = str(bin_dir) + os.pathsep + env["PATH"]
    competing = None
    command_log = []

    def command(argv, label, *, connect=True):
        command_env = env if connect else {**env, "VSTACK_FLOW_HOST": "off"}
        result = subprocess.run(argv, cwd=project, env=command_env, capture_output=True, text=True, timeout=45)
        command_log.append({"argv": argv, "cwd": str(project), "exit": result.returncode,
                            "stdout": result.stdout, "stderr": result.stderr})
        save(out / "commands.json", command_log)
        if result.returncode:
            raise RuntimeError(f"{label} failed: {result.stderr}")
        return result.stdout

    def flow_call(*args, connect=True):
        session = (out / "child-session-id.txt").read_text()
        argv = ["bun", str(cli), *args, "--home", str(home), "--session", session, "--agent", "main"]
        return json.loads(command(argv, f"Flow {args[0]}", connect=connect))

    def flow_read(*args):
        return flow_call(*args, connect=False)

    def export_flow(state, binding):
        export = out / "export"
        export.mkdir(exist_ok=True)
        save(export / "show.json", state)
        save(export / "bound.json", binding)

    generation = cli.with_name("generation.ts").as_uri()
    dest = home / ".omp/plugins/node_modules/vstack/skills"
    assert dest.resolve().is_relative_to(home), dest
    command(["bun", "-e", f"""
import {{ coherentRuntime, runtimePackages, stageRuntime }} from {json.dumps(generation)};
stageRuntime(coherentRuntime(), runtimePackages(), process.argv[1]);
""", str(dest)], "stage candidate Flow runtime into disposable HOME")
    save(out / "staged-runtime.json", {"entry": str(dest / "flow-page/scripts/flow-page.ts"),
         "manifest": str(dest / "flow-page/runtime.json"), "source": str(checkout / "plugin/skills")})
    extra_extensions = []
    if args.omp_tools:
        command(["omp", "plugin", "link", str(args.omp_tools)], "link omp-tools into disposable HOME")
        link = dest.parent.with_name("omp-tools")
        assert link.is_symlink() and link.resolve() == args.omp_tools, link
        extra_extensions = ["-e", str(link)]
    save(out / "identity.json", {"checkout": str(checkout), "home": str(home),
         "project": str(project), "env": env, "versions": versions,
         "omp": str(Path(shutil.which("omp")).resolve()),
         "bun": str(args.bun),
         "plugins": command(["omp", "plugin", "list"], "list plugins"),
         "human_consent": False})
    contribution = {"version": 1, "items": [
        {"kind": "result", "shape": "document", "ref": "fixture", "title": "Disposable picker fixture",
         "sections": [{"heading": "Context", "blocks": [{"prose": "Fixture evidence, not a real user decision."}]}]},
        {"kind": "round", "now": "The disposable fixture is ready for the first picker.", "questions": [
            {"ref": "pick", "short_name": "fixture path", "title": "Pick fixture paths", "description": "Full authored context retained on Flow.", "multi": True,
             "brief": {"unblocks": "Record the selected fixture paths.", "undo": "Run the disposable fixture again.",
                       "no_as_today": "No fixture paths have been recorded.",
                       "no_recommendation": "Selecting either path exercises the same picker behavior.",
                       "ask_reason": "explicit-decision-required", "evidence_checked": "The fixture has two options and needs an observed picker response."},
             "needs": [{"need": "Compare fixture tradeoffs.", "kind": "prose"}],
             "options": [{"label": "Alpha", "does": "Use Alpha.", "gains": ["First fixture"], "costs": ["Fixture only"]},
                         {"label": "Beta", "does": "Use Beta.", "gains": ["Second fixture"], "costs": ["Fixture only"]}]},
            {"ref": "words", "short_name": "fixture concern", "title": "Describe the fixture concern", "description": "Preserve Other words without inventing consent.",
             "brief": {"unblocks": "Verify how the session retains your note.", "undo": "Use a new test session to enter a different note.",
                       "no_recommendation": "The concern is supplied by the test driver.",
                       "ask_reason": "explicit-decision-required", "evidence_checked": "The response fixture leaves this control unselected to test words without a pick."},
             "needs": [{"need": "Explain the fixture concern.", "kind": "prose"}],
             "options": [{"label": "Proceed", "does": "Continue.", "gains": ["Progress"], "costs": ["Unresolved concern"]},
                         {"label": "Pause", "as_today": True, "does": "Wait.", "gains": ["Review"], "costs": ["Delay"]}]}]}]}
    if args.case == "native-answers":
        contribution["items"][1]["questions"] = initial_questions()
    elif native or args.headless:
        first, second = contribution["items"][1]["questions"]
        del first["multi"]
        first["title"] = "Which fixture path should the form record?"
        second["title"] = "Which optional control should remain unpicked?"
        second["description"] = "Leave this question open in the baseline."
        if args.headless and native:
            contribution["items"].extend({"kind": "assumed", "ref": name, "decision": f"Use {name}",
                                          "pick": f"Keep {name}.", "why": "The fixture uses it."}
                                         for name in ("local", "remote", "archive"))
    elif args.case in OUTCOME_CASES:
        first = contribution["items"][1]["questions"][0]
        del first["multi"]
        contribution["items"][1]["questions"] = [first]
        if args.case == "timeout":
            del first["brief"]["no_recommendation"]
            first["options"][0]["recommended"] = "Default choice for timeout evidence."
    if eval_case and not args.headless:
        del contribution["items"][1]["questions"][0]["multi"]
    if args.case == "ratchet":
        ratchet_input = {"id": "fixture", "input": "Say Alpha", "expected": "Alpha", "tag": "smoke"}
        contribution["items"][0] = {
            "kind": "result", "shape": "table", "ref": "fixture", "title": "Ratchet fixture inputs",
            "columns": ["Case", "Complete input", "Expected answer", "Tag", "Provenance"],
            "rows": [{"ref": "input", "cells": [*ratchet_input.values(), "Fixed local transport fixture"]}],
        }
        contribution["items"][1]["questions"] = [{
            "ref": "approval", "title": "Approve fixture inputs?",
            "description": "The complete input set is one disposable case with id fixture. This is UI proof, not tuning approval.",
            "brief": {"unblocks": "Drive the native Ratchet approval gate.", "undo": "Recreate the disposable approval run.",
                      "no_recommendation": "The fixture leaves the native gate unselected.",
                      "ask_reason": "explicit-decision-required", "evidence_checked": "The linked table has the single input case. The native approval gate needs an observed response."},
            "needs": [{"need": "Review the complete disposable input set.", "kind": "prose"}],
            "results": ["fixture/input"],
            "options": [
                {"label": "Approve", "does": "Approve the fixture inputs.", "gains": ["Exercise native approval"], "costs": ["Fixture only"]},
                {"label": "Revise", "does": "Return feedback without approval.", "gains": ["Keep feedback"], "costs": ["No approval"]},
                {"label": "Abort", "as_today": True, "does": "Stop the disposable run.", "gains": ["No approval"], "costs": ["No continuation"]},
            ],
        }]
    save(out / "contribution.json", contribution)
    session_dir = out / "sessions"
    session_dir.mkdir()

    def messages():
        return [entry["message"] for file in session_dir.rglob("*.jsonl") for entry in lines(file)
                if entry.get("type") == "message"]

    def asks():
        names = {"eval", "ask"} if eval_case or args.case == "ratchet" else {"ask"}
        return [m for m in messages() if m.get("role") == "toolResult" and m.get("toolName") in names]

    q = shlex.quote
    identity = '--session "$PI_SESSION_ID" --agent main'
    skill = "tune-llm-flow" if args.case == "ratchet" else "implement"
    open_command = (f'bun {q(str(cli))} open --goal "Compare the proposed changes." --status "Preparing the questions." --skill {skill} --title "Disposable Flow questions proof" '
                    f'--home "$HOME" {identity} > {q(str(out / "open.json"))} && '
                    f'printf "%s" "$PI_SESSION_ID" > {q(str(out / "child-session-id.txt"))}')
    publish_command = (f'bun {q(str(cli))} submit {q(str(out / "contribution.json"))} '
                       f'--home "$HOME" {identity} > {q(str(out / "publication.json"))}')
    phase, requests, handler_errors = 0, [], []
    inventory_error = None
    receipt = None

    def published_state(opened):
        shown = flow_read("show", "--flow", opened["flow"])
        assert shown["flow"]["id"] == opened["flow"], shown
        return shown

    def published_stage(state, opened):
        return next(stage for stage in state["stages"] if stage["id"] == opened["stage"])

    answer_case = (NativeAnswers(out, project, cli, identity, save, asks, published_stage, published_state)
                   if args.case == "native-answers" else None)
    outcome_case = (NativeOutcomes(args.case, out, save, flow_call, published_state, published_stage)
                    if args.case in OUTCOME_CASES else None)

    def live_question():
        nonlocal receipt
        receipt = json.loads((out / "publication.json").read_text())
        assert receipt["live"]["state"] == "serving", receipt
        url = receipt["live"]["url"]
        with urlopen(url, timeout=10) as response:
            html = response.read().decode()
            status = response.status
        (out / "live-page.html").write_text(html)
        assert status == 200
        content_url = url.rstrip("/") + "/content"
        with urlopen(content_url, timeout=10) as response:
            content = json.loads(response.read())
            content_status = response.status
        save(out / "live-content.json", content)
        assert content_status == 200
        assert content["flow"]["id"] == receipt["flow"], content
        assert content["revision"] == receipt["revision"], content
        assert [question["id"] for question in content["questions"]] == [
            question["id"] for question in receipt["ask"]["questions"]], content
        authored = json.dumps(content)
        if args.case == "ratchet":
            required_context = ["Ratchet fixture inputs", "Say Alpha", "Fixed local transport fixture",
                                "The complete input set is one disposable case with id fixture."]
        elif answer_case:
            required_context = ["Disposable picker fixture", "Fixture evidence, not a real user decision.",
                                "Compare Alpha and Beta for this disposable fixture.", "Use Local for multi."]
        else:
            required_context = ["Disposable picker fixture", "Fixture evidence, not a real user decision.",
                                "Full authored context retained on Flow.", "Compare fixture tradeoffs.", "Use Alpha.", "Use Beta."]
        for context in required_context:
            assert context in authored, context
        fixture_round = contribution["items"][1]
        stage = published_stage(content, receipt)
        live_round, = [item["round"] for item in stage["items"] if item["type"] == "round"]
        assert live_round["now"] == fixture_round["now"], live_round
        assert [q["brief"] for q in content["questions"]] == [
            q["brief"] for q in fixture_round["questions"]], content["questions"]
        save(out / "live-identity.json", {"url": url, "status": status, "content_url": content_url,
             "content_status": content_status, "flow": receipt["flow"],
             "revision": receipt["revision"], "question_ids": [x["id"] for x in receipt["ask"]["questions"]]})
        if args.case in ("offline", "native-offline"):
            nonlocal competing
            command(["bun", str(cli), "host", "stop", "--home", str(home)], "stop proof host for offline case")
            class Occupied(BaseHTTPRequestHandler):
                def log_message(self, *_):
                    pass
                def do_GET(self):
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(b"owned competing listener")
            competing = ThreadingHTTPServer(("127.0.0.1", int(env["VSTACK_FLOW_PORT"])), Occupied)
            threading.Thread(target=competing.serve_forever, daemon=True).start()
            bound = json.loads(command(["bun", str(cli), "bound", "--home", str(home),
                                       "--session", (out / "child-session-id.txt").read_text(), "--agent", "main"], "offline binding"))
            save(out / "offline-bound.json", bound)
            assert bound["live"]["state"] == "unavailable"
            committed = published_state(receipt)
            assert committed["revision"] == receipt["revision"], committed
            assert not recorded_answers(published_stage(committed, receipt)), committed
            save(out / "committed-before-answers.json", committed)
        if args.case == "ratchet":
            (project / "cases.jsonl").write_text(json.dumps(ratchet_input) + "\n")
            (project / "harness.ts").write_text("\n")
            (project / "prompt.md").write_text("Disposable approval proof prompt.\n")
            return ratchet_approval("FIRST_APPROVAL", initialize=True)
        if args.case == "eval":
            return eval_ask(renamed_ask(receipt))
        if read_fault:
            assert control_names(receipt["ask"]["html"]) == [q["id"] for q in receipt["ask"]["questions"]]
            current = flow_read("ask-status", *control_names(receipt["ask"]["html"]))
            assert current["binding"]["flow"] == receipt["flow"] and current["binding"]["stage"] == receipt["stage"]
            assert current["refusals"] == [], current
            save(out / "checked-receipt-ask-status.json", current)
            fault_marker.touch()
        return {"tool": "ask", "args": fixture_ask(receipt)}

    def eval_ask(arguments):
        code = 'const result = await tool.ask(' + json.dumps(arguments) + '); print(result.text);'
        return {"tool": "eval", "args": {"language": "js", "code": code}}

    def ratchet_approval(label, initialize=False):
        question = receipt["ask"]["questions"][0]["question"]
        numbered = question.partition(".")[0]
        code = 'import json\nr = ratchet("panel-fixture")\n'
        if initialize:
            code += 'await r.init(cases=["cases.jsonl"], harness=["harness.ts"], change=["prompt.md"])\n'
        code += (f'approval = await r.approve("inputs", question={question!r}, preview="Review {numbered} on the Flow page.")\n'
                 f'print("{label}", json.dumps(approval))')
        return {"tool": "eval", "args": {"language": "py", "code": code, "timeout": 60}}

    def ratchet_outcome(label, outcome):
        assert outcome["toolName"] == "eval" and not outcome.get("isError"), outcome
        text = "\n".join(part.get("text", "") for part in outcome["content"])
        return next(json.loads(line[len(label) + 1:]) for line in text.splitlines() if line.startswith(label + " "))

    def eval_answers(outcome):
        assert outcome["toolName"] == "eval" and not outcome.get("isError"), outcome
        text = "\n".join(part.get("text", "") for part in outcome["content"])
        answer = text.partition("User answers:\n")[2]
        assert answer, outcome
        return json.JSONDecoder().raw_decode(answer)[0]

    def alpha():
        return {receipt["refs"]["pick"]: "A. Alpha"}
    done = threading.Event()
    refusal_observed = threading.Event()
    direct_close_observed = threading.Event()
    submitted = threading.Event()
    partial_observed = threading.Event()
    follow_prompt = "Bind the second disposable native session."
    follow_open = out / "follow-open.json"
    follow_ready = threading.Event()
    follow_session_dir = out / "follow-sessions"

    class Model(BaseHTTPRequestHandler):
        timeout = 10

        def log_message(self, *_):
            pass

        def do_POST(self):
            nonlocal phase, inventory_error
            try:
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                requests.append({"path": self.path, "body": body})
                with (out / "model-requests.jsonl").open("a") as log:
                    log.write(json.dumps(requests[-1]) + "\n")
                last_user = next((m for m in reversed(body.get("messages", [])) if m.get("role") == "user"), {})
                probe = str(last_user.get("content", "")).strip() if not body.get("tools") else ""
                if probe == "What is 17 times 23? Answer with only the number.":
                    reply = {"text": "391"}
                elif probe.startswith("Compress into one routing hint"):
                    reply = {"text": "Use this tool when its description matches the task."}
                elif owned_window and any(
                    m.get("role") == "user" and (
                        m.get("content") == follow_prompt or
                        isinstance(m.get("content"), list) and
                        any(p.get("text") == follow_prompt for p in m["content"])
                    ) for m in body.get("messages", [])
                ):
                    if follow_open.exists():
                        reply = {"text": "FLOW_FOLLOW_SESSION_READY"}
                    else:
                        flow = json.loads((out / "open.json").read_text())["flow"]
                        reply = {"tool": "bash", "args": {"command":
                            f"bun {q(str(cli))} open --flow {q(flow)} --skill implement --status 'Building the change.' "
                            f'--home "$HOME" {identity} > {q(str(follow_open))}'}}
                elif phase == 0:
                    names = sorted(t.get("function", {}).get("name", t.get("name", "")) for t in body.get("tools", []))
                    save(out / "runtime-inventory.json", names)
                    if "flow_ask" in names:
                        inventory_error = "Fresh runtime still registers flow_ask"
                        reply = {"text": "FLOW_QUESTIONS_INVENTORY_RED"}
                        done.set()
                    else:
                        assert "ask" in names and "bash" in names, names
                        if args.case == "required-timeout":
                            reply = {"tool": "ask", "args": REQUIRED}
                            phase = "required-done"
                        else:
                            reply = {"tool": "bash", "args": {"command": open_command}}
                            phase = 1
                elif phase == 1:
                    if follow and not follow_ready.wait(timeout=25):
                        raise RuntimeError("Second session did not bind before publication")
                    reply = {"tool": "bash", "args": {"command": publish_command}}
                    phase = 2
                elif phase == 2:
                    reply = live_question()
                    phase = 3
                    if native and not answer_case:
                        reply = {"tool": "ask", "args": renamed_ask(receipt)}
                        phase = "guard"
                    elif args.case == "eval":
                        phase = "eval-guard"
                elif phase == "guard":
                    if not refusal_observed.wait(timeout=45):
                        raise RuntimeError("Native controller did not release the valid ask after checking the guard")
                    reply = {"tool": "ask", "args": fixture_ask(receipt)}
                    phase = 3
                elif phase == "eval-guard":
                    if not refusal_observed.wait(timeout=30):
                        raise RuntimeError("Native controller did not observe the Eval guard refusal")
                    reply = eval_ask(fixture_ask(receipt))
                    phase = 3
                elif answer_case:
                    reply, phase = answer_case.provider(phase, receipt, done)
                elif outcome_case:
                    def is_continuation(message):
                        if message.get("role") != "user":
                            return False
                        content = message.get("content")
                        return content == CONTINUE or isinstance(content, list) and any(
                            block.get("text") == CONTINUE for block in content)

                    continued = any(is_continuation(message) for message in body["messages"])
                    if phase == 3 and outcome_case.next_form is not None and continued:
                        reply = {"tool": "ask", "args": fixture_ask(outcome_case.next_form)}
                        phase = 4
                    else:
                        reply = {"text": "FLOW_QUESTIONS_FIXTURE_COMPLETE"}
                elif phase == 3:
                    result = asks()
                    assert result, "No dialog tool result"
                    raw = result[-1].get("details", {})
                    committed = published_state(receipt)
                    save(out / "committed-before-answers.json", committed)
                    assert not recorded_answers(published_stage(committed, receipt)), "Ask delivery must not author Flow answers"
                    if native:
                        assert submitted.wait(timeout=2), "No explicit native Submit action"
                        assert len(result) == 2 and not result[-1].get("isError") and not raw.get("timedOut"), result
                        pick_id, optional_id = [question["id"] for question in receipt["ask"]["questions"]]
                        choice = "B. Beta" if args.headless else "A. Alpha"
                        assert html_answers(result[-1]) == {pick_id: choice}, result[-1]
                        assert [(a["name"], a["answer"]) for a in raw["answers"]] == [
                            (pick_id, choice), (optional_id, "")], raw
                        item = {"kind": "answer", "question": pick_id, "response": {"status": "answered", "picks": [choice[0]]}}
                        if args.headless:
                            note, = raw["notes"]
                            assert note["name"] == pick_id and note["value"] == choice and note["text"] == "D2: ask me", note
                            item["notes"] = [{"option": choice[0], "text": note["text"], "reading": "Ask about remote access."}]
                        else:
                            assert not raw.get("notes"), raw
                        save(out / "observed-native-submit.json", result[-1])
                        save(out / "normalized-answers.json", {"version": 1, "items": [item]})
                        reply = {"tool": "bash", "args": {"command":
                            f'bun {q(str(cli))} submit {q(str(out / "normalized-answers.json"))} --home "$HOME" {identity}'
                            f' > {q(str(out / "answers-receipt.json"))}'}}
                        phase = 4
                    elif args.case == "ratchet":
                        first = ratchet_outcome("FIRST_APPROVAL", result[-1])
                        assert len(result) == 1 and first == {"approved": True}, result
                        save(out / "ratchet-first-outcome.json", first)
                        if not direct_close_observed.wait(timeout=20):
                            raise RuntimeError("Native controller did not observe the Ratchet gate close")
                        reply = ratchet_approval("REUSED_APPROVAL")
                        phase = 4
                    elif args.case == "eval":
                        assert len(result) == 2 and eval_answers(result[-1]) == alpha(), result
                        reply = {"text": "FLOW_QUESTIONS_FIXTURE_COMPLETE"}
                        done.set()
                    elif read_fault:
                        assert len(result) == 1 and result[-1]["toolName"] == "ask" and not result[-1].get("isError"), result
                        assert html_answers(result[-1]) == alpha(), result[-1]
                        if not direct_close_observed.wait(timeout=20):
                            raise RuntimeError("Native controller did not observe the direct native form close")
                        reply = eval_ask(fixture_ask(receipt))
                        phase = 4
                elif phase == 4 and native and args.headless:
                    remaining = json.loads((out / "answers-receipt.json").read_text())
                    assert remaining["ask"]["questions"] == receipt["ask"]["questions"][1:], remaining
                    if not partial_observed.wait(timeout=20):
                        raise RuntimeError("The reader did not show the partial send")
                    reply = {"tool": "ask", "args": fixture_ask(remaining)}
                    phase = 5
                elif phase == 5 and native and args.headless:
                    second = receipt["refs"]["words"]
                    result = asks()[-1]
                    assert not result.get("isError") and not result.get("details", {}).get("timedOut"), result
                    assert html_answers(result) == {second: "A. Proceed"}, result
                    save(out / "remaining-result.json", result)
                    save(out / "remaining-answer.json", {"version": 1, "items": [
                        {"kind": "answer", "question": second, "response": {"status": "answered", "picks": ["A"]}},
                        {"kind": "round", "now": "Your note asked to revisit remote access.", "questions": [{
                            **native_question("revisit", "Should the fixture use remote access?", ["Allow", "Disable"]),
                            "reopens": receipt["refs"]["remote"], "reopened_by_answer": receipt["refs"]["pick"],
                        }]},
                    ]})
                    reply = {"tool": "bash", "args": {"command":
                        f'bun {q(str(cli))} submit {q(str(out / "remaining-answer.json"))} --home "$HOME" {identity}'
                        f' > {q(str(out / "remaining-receipt.json"))}'}}
                    phase = 6
                elif phase == 4 and read_fault:
                    result = asks()
                    assert len(result) == 2 and eval_answers(result[-1]) == alpha(), result
                    reply = {"text": "FLOW_QUESTIONS_FIXTURE_COMPLETE"}
                    done.set()
                elif phase == 4 and args.case == "ratchet":
                    result = asks()
                    assert len(result) == 2, result
                    reused = ratchet_outcome("REUSED_APPROVAL", result[-1])
                    assert reused == {"approved": True, "already": True}, reused
                    save(out / "ratchet-outcomes.json", {
                        "FIRST_APPROVAL": json.loads((out / "ratchet-first-outcome.json").read_text()),
                        "REUSED_APPROVAL": reused,
                    })
                    reply = {"text": "FLOW_QUESTIONS_FIXTURE_COMPLETE"}
                    done.set()
                else:
                    reply = {"text": "FLOW_QUESTIONS_FIXTURE_COMPLETE"}
                    done.set()
                message = {"role": "assistant", "content": reply.get("text")}
                if "tool" in reply:
                    message["tool_calls"] = [{"index": 0, "id": f"fixture_{len(requests)}", "type": "function",
                        "function": {"name": reply["tool"], "arguments": json.dumps(reply["args"])}}]
                finish = "tool_calls" if "tool" in reply else "stop"
                usage = {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}
                if body.get("stream"):
                    chunks = [{"choices": [{"index": 0, "delta": message, "finish_reason": None}]},
                              {"choices": [{"index": 0, "delta": {}, "finish_reason": finish}], "usage": usage}]
                    payload = "".join("data: " + json.dumps({"id": "stub", "object": "chat.completion.chunk",
                        "created": 0, "model": "stub-model", **chunk}) + "\n\n" for chunk in chunks) + "data: [DONE]\n\n"
                else:
                    payload = json.dumps({"id": "stub", "object": "chat.completion", "created": 0, "model": "stub-model",
                        "choices": [{"index": 0, "message": message, "finish_reason": finish}], "usage": usage})
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream" if body.get("stream") else "application/json")
                self.send_header("Content-Length", str(len(payload.encode())))
                self.end_headers()
                self.wfile.write(payload.encode())
            except Exception as error:
                handler_errors.append(repr(error))
                save(out / "provider-errors.json", handler_errors)
                self.send_error(500, str(error))

    server = ThreadingHTTPServer(("127.0.0.1", 0), Model)
    server.daemon_threads = False  # Join provider requests that can still issue Flow CLI calls.
    threading.Thread(target=server.serve_forever, daemon=True).start()
    (home / ".omp/agent/models.yml").write_text(f"""providers:
  stub:
    baseUrl: http://127.0.0.1:{server.server_port}/v1
    apiKey: stub-dummy-key
    api: openai-completions
    models:
      - id: stub-model
        name: Stub Model
        input: {"[text, image]" if answer_case else "[text]"}
        contextWindow: 200000
        maxTokens: 8192
""")
    config = "startup:\n  setupWizard: false\n  showSplash: false\n"
    if outcome_case:
        config += "composer:\n  predictions: false\n"
    if answer_case:
        config += "branchSummary:\n  enabled: false\n"
    if args.case in ("timeout", "required-timeout"):
        config += "ask:\n  timeout: 5\n"
    if args.headless:
        config += ("setupVersion: 3\nadvisor:\n  enabled: false\nmarketplace:\n  autoUpdate: off\n"
                   "modelRoles:\n  default: stub/stub-model\n  smol: stub/stub-model\n  tiny: stub/stub-model\n")
        (project / ".omp").mkdir(exist_ok=True)
        save(project / ".omp/plugin-overrides.json", {"settings": {"omp-tools": {"englishCoach": False}}})
    if args.omp_tools:
        config += "englishCoach: false\n"
    if args.case == "ratchet":
        config += "ratchet:\n  enabled: true\n"
    (home / ".omp/agent/config.yml").write_text(config)
    argv = [str(Path(shutil.which("omp")).resolve()), "--no-title", "--model", "stub/stub-model",
            "--session-dir", str(session_dir), "--cwd", str(project), "--approval-mode", "yolo", "--no-rules",
            "--no-context-files", "--no-skills", "--no-extensions", "-e", str(checkout / "plugin")]
    argv += [*extra_extensions, "Run the disposable Flow questions fixture through the scripted provider."]
    save(out / "launch.json", {"argv": argv, "cwd": str(project), "case": args.case})
    child = master = None

    def ctl(*words):
        if words[0] in ("click", "key", "type"):
            native_tern("clear")
        return json.loads(native_tern("ctl", *words))

    def launch_native():
        nonlocal child, master
        if owned_window:
            ctl("size", "1600", "1000")
            if args.headless:
                native_tern("clear")
                launch = [argv[0], "--offline", *argv[1:]]
                ctl("run", json.dumps(f"cd {q(str(project))} && exec {shlex.join(with_env(launch))}"))
                return
            pane = int(native_tern("tern", "new", "tab", "--cwd", str(project), "--keep-open", "--",
                                   *with_env(argv)).strip())
            focus(pane)
            return
        master, slave = pty.openpty()
        try:
            fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 55, 180, 0, 0))
            child = subprocess.Popen(argv, cwd=project, env=env, stdin=slave, stdout=slave, stderr=slave,
                                     start_new_session=True, preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0))
        finally:
            os.close(slave)
        with (data / "pids").open("a") as log:
            log.write(f"{child.pid} omp flow-questions {case}\n")

    def with_env(args):
        return ["env", *(k + "=" + v for k, v in env.items()), *args]

    captured = bytearray()
    inputs, started = [], time.monotonic()
    refused_call_id = None

    def send(label, value):
        inputs.append({"at_seconds": time.monotonic() - started, "label": label, "bytes_hex": value.hex(),
                       "output_byte_offset": len(captured)})
        save(out / "inputs.json", inputs)
        if args.tern:
            keys = {b"\r": "Enter", b"\x1b": "Escape", b"\t": "Tab"}
            if value in keys:
                ctl("key", keys[value])
            else:
                ctl("type", json.dumps(value.decode()))
        else:
            os.write(master, value)
        deadline = time.monotonic() + 0.15
        while time.monotonic() < deadline:
            read_output(0.03)

    def wait_for_text(text, after=0):
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            if text in plain(captured[after:]):
                return
            if inventory_error:
                raise AssertionError(inventory_error)
            if handler_errors:
                raise RuntimeError(handler_errors[0])
            if not outcome_case:
                failed = next((m for m in asks() if m.get("isError") and m["toolCallId"] != refused_call_id), None)
                if failed:
                    raise RuntimeError(f"ordinary ask failed before the picker: {failed}")
            read_output(0.1)
            if child is not None and child.poll() is not None:
                raise RuntimeError(f"omp exited before {text!r}")
        raise RuntimeError(f"timed out waiting for {text!r}; inspect terminal.bin and session records")

    def read_output(timeout):
        if args.tern:
            time.sleep(timeout)
            tree = ctl("tree")
            chunk = (json.dumps(tree) + "\n").encode()
            captured.extend(chunk)
            with (out / "terminal.bin").open("ab") as log:
                log.write(chunk)
            (out / "terminal.txt").write_text(plain(captured))
            return
        if select.select([master], [], [], timeout)[0]:
            try:
                chunk = os.read(master, 65536)
            except OSError as error:
                if error.errno == errno.EIO:
                    return
                raise
            captured.extend(chunk)
            with (out / "terminal.bin").open("ab") as log:
                log.write(chunk)
            (out / "terminal.txt").write_text(plain(captured))

    def native_click(label, node, *modifiers):
        point = click_point(node["rect"])
        inputs.append({"at_seconds": time.monotonic() - started, "label": label,
                       "click": point, "modifiers": modifiers, "output_byte_offset": len(captured)})
        save(out / "inputs.json", inputs)
        ctl("click", *point, *modifiers)
        read_output(0.15)

    summary = {"ok": False, "case": args.case}
    if args.headless:
        summary["scope"] = "Headless Tern Ask card and isolated Chromium. No Tern browser pane or session switching."

    def panel_tree():
        def nodes(selector):
            return ctl("tree", selector)["nodes"]

        def contains(parent, child, slack=1):
            # The two queries run back to back while the panel settles, so edges can differ by under a pixel.
            x, y, w, h = parent["rect"]
            a, b, c, d = child["rect"]
            return x - slack <= a and y - slack <= b and a + c <= x + w + slack and b + d <= y + h + slack

        bodies = nodes(f"{NOTE} > {PANEL_BODY}")
        if not bodies:
            return {"count": 0, "nodes": []}
        notes = [node for node in nodes(NOTE) if any(contains(node, body) for body in bodies)]
        assert notes, bodies
        return {"count": len(notes), "nodes": notes,
                "links": nodes(f"{NOTE} > {PANEL_BODY} a")}

    def panel_nodes():
        return panel_tree()["nodes"] if args.tern else []

    def check_panel(label, *, link=None, error=None):
        panel = wait_native(f"{label} Flow panel", lambda: (row := panel_tree())["count"] and row)
        save(out / f"{label}.panel.json", panel)
        assert panel["count"] == 1, panel
        if link:
            assert panel["nodes"][0]["text"] == link, panel
        assert [node["text"] for node in panel["links"]] == ([link] if link else []), panel
        if error:
            assert error in panel["nodes"][0].get("text", ""), panel
        return panel

    def round_receipt(round_file, require_ask=True):
        # The shell redirect creates the file before the CLI writes it, so only a parsed receipt counts.
        try:
            current = json.loads((out / round_file).read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            return None
        return current if not require_ask or "ask" in current else None


    def panel_gone(label):
        if not args.tern:
            return
        for _ in range(50):
            read_output(0.1)
            if not panel_nodes():
                save(out / f"after-{label}.panel.json", panel_tree())
                return
        raise AssertionError(f"Flow panel still shown after {label}")

    def wait_native(label, probe, seconds=8):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            value = probe()
            if value:
                return value
            if handler_errors:
                raise RuntimeError(handler_errors[0])
            time.sleep(0.15)
        raise AssertionError(f"Timed out waiting for {label}")

    def browser(op, **fields):
        return json.loads(native_tern("tern", "browser", json.dumps({"op": op, **fields})))["ok"]

    def focus(pane):
        native_tern("tern", "focus", pane)
        wait_native(f"pane {pane} focused", lambda: ctl("state")["focused"]["id"] == pane)

    def tern_shot(name):
        native_tern("shot", name)
        for suffix in (".webp", ".layout.json"):
            shutil.copy2(tern_run / (name + suffix), out / (name + suffix))

    def native_target():
        session = (out / "child-session-id.txt").read_text()
        return json.loads(command(["bun", str(cli), "target", "--home", str(home), "--session", session],
                                  "read actual native session target"))

    def launch_follow_peer():
        wait_native("the main session's initial Flow binding", lambda: round_receipt("open.json", require_ask=False), 20)
        a = ctl("state")["focused"]["id"]
        second_argv = [str(follow_session_dir) if arg == str(session_dir) else arg for arg in argv[:-1]]
        b = int(native_tern("tern", "split", a, "down", "--cwd", str(project), "--",
                            *with_env([*second_argv, follow_prompt])).strip())
        focus(b)
        second = wait_native("second session's own CLI binding",
                             lambda: round_receipt(follow_open.name, require_ask=False), 14)
        follow_ready.set()
        focus(a)
        return a, b, second

    def prepare_following(a, b, second):
        url = receipt["live"]["url"]
        assert second["flow"] == receipt["flow"] and second["stage"] != receipt["stage"], second
        inspection = json.loads(native_tern("tern", "inspect", "--json"))
        by_pane = {pane["pane"]: pane for pane in inspection["panes"]}
        headers = {}
        for pane, directory in ((a, session_dir), (b, follow_session_dir)):
            file = Path(by_pane[pane]["omp_session_file"]).resolve()
            assert file.is_relative_to(directory), (file, directory)
            headers[str(pane)] = next(row for row in lines(file) if row["type"] == "session")
        assert headers[str(a)]["id"] == (out / "child-session-id.txt").read_text()
        assert headers[str(a)]["id"] != headers[str(b)]["id"]
        assert any({a, b} <= {block["id"] for block in tab["blocks"]}
                   for session in inspection["sessions"] for tab in session["tabs"]), inspection
        save(out / "native-pane-identities.json", {"inspection": inspection, "session_headers": headers})

        focus(a)
        no_pages = browser("blocks")["blocks"]
        save(out / "follow-no-page.json", no_pages)
        assert not no_pages, no_pages
        own = browser("open", owner=a, how="beside", url=url + "#overview")["block"]
        tab = int(native_tern("tern", "new", "tab").strip())
        focus(tab)
        other = browser("open", owner=tab, how="beside", url=url + "#overview")["block"]
        for block in (own, other):
            browser("release", block=block)

        def check(label, fragment):
            expected = {own: url + "#" + fragment, other: url + "#overview"}
            blocks = wait_native(label, lambda: page_positions() == expected and browser("blocks")["blocks"])
            save(out / f"{label}.blocks.json", blocks)
            save(out / f"{label}.state.json", ctl("state"))
            (out / f"{label}.ls.txt").write_text(native_tern("tern", "ls"))
            question = next((q for q in receipt["ask"]["questions"] if q["id"] == fragment), None)
            if question:
                reader = browser("snapshot", block=own, root="#" + fragment, depth=4, nodes=100)
                save(out / f"{label}.reader.json", reader)
                title = question["question"].partition(". ")[2]
                assert reader["url"] == expected[own] and title in json.dumps(reader["tree"]), reader
            elif fragment == "overview":
                reader = browser("snapshot", block=own, depth=2, nodes=30)
                save(out / f"{label}.reader.json", reader)
                assert reader["url"] == expected[own] and any(
                    node.get("name") == "Flow content" for node in reader["tree"].get("children", [])), reader

        def page_positions():
            return {page["block"]: page["url"] for page in browser("blocks")["blocks"]}

        focus(b)
        check("follow-select-second", second["stage"])
        focus(a)
        check("follow-select-first", receipt["stage"])
        browser("goto", block=own, url=url + "#overview")
        browser("release", block=own)
        check("follow-before-form", "overview")
        target = native_target()
        assert target["picker"] is None and target["target"] == url + "#" + receipt["stage"], target
        save(out / "before-form.target.json", target)
        return a, own, check

    reader = None

    def capture_pair(label, index, *, advance=False, recorded=None, question_id=None):
        nonlocal reader
        questions = receipt["ask"]["questions"]
        if reader is None:
            reader = subprocess.Popen([args.bun, Path(__file__).with_name("picker-reader.ts"), out,
                                       receipt["live"]["url"], questions[0]["id"]], cwd=checkout,
                                      text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                      stderr=stack.enter_context((out / "reader.log").open("w")))
        save(out / f"{label}.lease.json", live_presence())
        OutcomeUI().capture(label)
        print(json.dumps({"label": label, "question": question_id or questions[index]["id"],
                          "advance": advance, "recorded": recorded, "unreported": args.older_card}), file=reader.stdin, flush=True)
        if not select.select([reader.stdout], [], [], 16)[0] or reader.stdout.readline().strip() != label:
            raise RuntimeError(f"Reader did not show {label}. See reader.log")

    def close_reader():
        if reader is None:
            return
        reader.stdin.close()
        try:
            assert reader.wait(timeout=5) == 0, "Reader capture failed"
        except subprocess.TimeoutExpired:
            reader.kill()
            reader.wait()
            raise

    def card_position(label, index, sequence):
        question = receipt["ask"]["questions"][index]

        def reported():
            if args.older_card:
                shown = question["question"] in json.dumps(ctl("tree", FORM + ' [data-role="omp.ask.open"]'))
                return next((p for p in live_presence() if shown and "question" not in p and "sequence" not in p), None)
            return next((p for p in live_presence() if p.get("question") == question["id"]
                         and p.get("sequence") == sequence), None)

        position = wait_native(label, reported)
        save(out / f"{label}.presence.json", position)
        assert ctl("tree", FORM + ' [title="General note"]')["nodes"], "Expected the omp-tools Ask card"
        opened = ctl("tree", FORM + ' [data-role="omp.ask.open"]')
        assert question["question"] in json.dumps(opened), opened
        save(out / f"{label}.open.json", opened)
        assert not recorded_answers(published_stage(published_state(receipt), receipt))
        return position

    def drive_native(following):
        current = receipt["ask"]["questions"]
        panel_link = receipt["live"]["url"] + "#" + current[0]["id"]
        offline = args.case == "native-offline"
        expected = json.loads((out / "offline-bound.json").read_text())["live"]["error"] if offline else panel_link
        wait_for_text(current[0]["question"])
        wait_for_text(expected)
        assert len(asks()) == 1, "Form settled before explicit submit"
        if not offline:
            target = wait_native("the active form's lease", lambda: (row := native_target())["picker"] and row)
            assert target["target"] == panel_link, target
            save(out / "active-form.target.json", target)
            active = live_presence()
            assert len(active) == 1 and active[0]["questions"] == [q["id"] for q in current], active
            assert (active[0]["picker"], active[0]["session"], active[0]["stage"]) == (
                target["picker"], (out / "child-session-id.txt").read_text(), receipt["stage"]), (active, target)
            save(out / "active-form.presence.json", active)
        if args.tern:
            card = wait_native("native ask card", lambda: ctl("tree", FORM)["nodes"])
            panel = check_panel("panel", link=None if offline else panel_link, error=expected if offline else None)
            assert all(q["question"] in json.dumps(card) for q in current), card
            save(out / "panel.tree.json", ctl("tree"))
            save(out / "active-form.card.json", card)
            save(out / "panel.state.json", ctl("state"))
            tern_shot("panel")
            if args.omp_tools:
                if not args.headless:
                    assert "General note" in json.dumps(card), "Tern did not render omp-tools' Ask card"
                _, note_y, _, note_h = panel["nodes"][0]["rect"]
                assert note_y + note_h <= card[0]["rect"][1], (panel, card)

            if following:
                pane, page, check = following
                check("follow-open-form", current[0]["id"])
                tern_shot("follow-open-form")
                browser("goto", block=page, url=receipt["live"]["url"] + "#overview")
                browser("release", block=page)
                check("follow-before-link-click", "overview")
                link, = check_panel("click-note", link=panel_link)["links"]
                save(out / "click-target.json", ctl("pick", *click_point(link["rect"])))
                native_click("click exact Flow panel link", link, "cmd")
                check("click-destination", current[0]["id"])
                assert ctl("state")["focused"]["id"] == page, "Link did not focus the same-tab page"
                tern_shot("clicked-link")
                focus(pane)

            if args.headless:
                initial = card_position("first", 0, 1)
                capture_pair("first", 0)
                capture_pair("read-ahead", 1, advance=True)
                wait_native("a renewal while reading ahead",
                            lambda: any(p["picker"] == initial["picker"] and p["expires"] > initial["expires"]
                                        for p in live_presence()), 15)
                card_position("renewed", 0, 1)
                capture_pair("still-ahead", 1)
                capture_pair("back-to-first", 0, advance=True)
                send("pick Alpha and advance", b"\r")
                card_position("second", 1, 2)
                if args.older_card:
                    time.sleep(2)
                    capture_pair("stay-first", 0)
                else:
                    capture_pair("follow-second", 1)
                ctl("key", "shift+tab")
                card_position("back", 0, 3)
                capture_pair("follow-back", 0)
                OutcomeUI().pick("B. Beta")
                capture_pair("changed-pick", 0)
                ctl("key", "n")
                wait_native("Beta note editor", lambda: "Note for B. Beta" in json.dumps(ctl("tree", FORM)))
                ctl("type", json.dumps("D2: ask me"))
                wait_native("D2 note", lambda: "D2: ask me" in json.dumps(ctl("tree", FORM)))
                tern_shot("reopen-note")
                ctl("key", "Enter")
                wait_native("saved Beta note", lambda: "Note for B. Beta" not in json.dumps(ctl("tree", FORM)))
            elif args.omp_tools or offline:
                OutcomeUI().pick("A. Alpha")
            else:
                composer = wait_native("native composer", lambda: ctl("tree", COMPOSER)["nodes"])
                assert composer[0]["rect"][1] > panel["nodes"][0]["rect"][1], "Flow panel is not above the composer"
                native_click("focus the composer while the form is open", composer[0])
                focused = wait_native("composer focused while the form waits",
                                      lambda: ctl("tree", COMPOSER + ".focused")["nodes"])
                assert ctl("tree", FORM)["nodes"] and len(asks()) == 1, "Focusing the composer closed the form"
                save(out / "active-form.composer.json", focused)
                inputs.append({"at_seconds": time.monotonic() - started, "label": "return from composer and pick Alpha",
                               "keys": ["Up", "Enter"]})
                save(out / "inputs.json", inputs)
                ctl("key", "Up")
                ctl("key", "Enter")
            previous = None

            def settled_submit():
                nonlocal previous
                node = next((n for n in ctl("tree", FORM + " .sf-btn-label")["nodes"]
                             if n.get("text") == "Submit"), None)
                if not node:
                    return None
                rect = node["rect"]
                stable = previous == rect
                previous = rect
                return node if stable and ctl("pick", *click_point(rect)).get("rect") == rect else None

            native_click("submit one listed choice", wait_native("stable Submit button", settled_submit))
            submitted.set()
            wait_native("native form and panel closed", lambda: not panel_nodes() and not ctl("tree", FORM)["nodes"])
            save(out / "after-submit.tree.json", ctl("tree"))
        else:
            wait_for_text("Submit")
            (out / "active-form.terminal.txt").write_text(plain(captured))
            send("pick the first listed choice", b"\r")
            send("skip the second optional question to focus Submit", b"\t")
            send("submit one listed choice", b"\r")
            submitted.set()
        if not offline:
            settled = wait_native("advisory presence cleared", lambda: (row := native_target())["picker"] is None and row)
            assert settled["target"] == receipt["live"]["url"] + "#" + receipt["stage"], settled
            assert not (presence := live_presence()), presence
            save(out / "settled-form.presence.json", presence)
            save(out / "settled-form.target.json", settled)
        if following:
            time.sleep(1)
            following[2]("follow-after-close", current[0]["id"])
        if args.tern:
            tern_shot("after-submit")

    def drive_remaining():
        wait_native("partial answer receipt", lambda: (out / "answers-receipt.json").stat().st_size
                    if (out / "answers-receipt.json").exists() else 0)
        partial = published_state(receipt)
        save(out / "partial-state.json", partial)
        stage = published_stage(partial, receipt)
        first, second = receipt["ask"]["questions"]
        answers = recorded_answers(stage)
        assert list(answers) == [first["id"]] and answers[first["id"]]["response"]["picks"] == ["B"], answers
        assert len(stage["rounds"]) == 1 and stage["questions"][1]["open"], stage
        capture_pair("recorded", 1, recorded="You: Beta")
        partial_observed.set()
        card = wait_native("second Ask card", lambda: ctl("tree", FORM)["nodes"])
        assert second["question"] in json.dumps(card) and first["question"] not in json.dumps(card), card
        check_panel("remaining", link=receipt["live"]["url"] + "#" + second["id"])
        lease = wait_native("second form's lease", lambda: next(
            (p for p in live_presence() if p.get("question") == (None if args.older_card else second["id"])), None))
        assert lease["questions"] == [second["id"]], lease
        save(out / "remaining.lease.json", lease)
        ui = OutcomeUI()
        ui.capture("remaining")
        ui.pick("A. Proceed")
        ui.action("Submit")
        ui.settled("remaining-sent", receipt)

    def no_native_dialog(label):
        card, panel = ctl("tree", FORM), panel_tree()
        assert not card["nodes"] and not panel["nodes"], (label, card, panel)
        save(out / f"{label}.card.json", card)
        save(out / f"{label}.panel.json", panel)

    def live_presence():
        with urlopen(receipt["live"]["url"] + "presence", timeout=5) as response:
            return json.load(response)["presences"]

    def drive_specialized_dialog(route, before_results):
        ratchet = route == "ratchet"
        wait_native(f"{route} published and checked receipt", lambda: receipt and (out / "live-identity.json").exists(), 20)
        questions = receipt["ask"]["questions"]
        ids = [] if ratchet else [question["id"] for question in questions]
        stage_url = receipt["live"]["url"] + "#" + receipt["stage"]
        link = stage_url if ratchet else receipt["live"]["url"] + "#" + ids[0]
        expected = f"Flow question lookup failed: {read_error}" if read_fault else link
        card = wait_native(f"{route} native card", lambda: ctl("tree", FORM)["nodes"], 18)
        save(out / f"{route}.card.json", card)
        assert all(question["question"] in json.dumps(card) for question in questions), card
        if ratchet:
            assert all(text in json.dumps(card) for text in ("Approve", "Revise", "Abort", "on the Flow page.")), card
        if args.omp_tools and not args.headless:
            assert "General note" in json.dumps(card), "Eval did not open omp-tools' Ask card"
        panel = check_panel(route, link=None if read_fault else link, error=expected if read_fault else None)
        save(out / f"{route}.links.json", {"nodes": panel["links"]})
        save(out / f"{route}.tree.json", ctl("tree"))
        save(out / f"{route}.state.json", ctl("state"))
        tern_shot(route + "-panel")
        active = wait_native(f"{route} advisory presence", live_presence)
        save(out / f"{route}.presence.json", active)
        assert len(active) == 1 and active[0]["stage"] == receipt["stage"] and active[0]["questions"] == ids, active
        target = native_target()
        assert target["target"] == link and target["picker"] == active[0]["picker"], target
        save(out / f"{route}.target.json", target)
        assert active[0]["session"] == (out / "child-session-id.txt").read_text(), active
        assert len(asks()) == before_results and ctl("tree", FORM)["nodes"], "Dialog settled before explicit input"
        if ratchet:
            send("explicitly choose Approve in the Ratchet gate", b"\r")
        else:
            if args.headless:
                card_position("eval-first", 0, 1)
                capture_pair("eval-first", 0)
            send(f"select Alpha in {route}", b"\r")
            if args.headless:
                card_position("eval-second", 1, 2)
                capture_pair("eval-second", 1)
            submit = next(node for node in ctl("tree", FORM + " .sf-btn-label")["nodes"] if node["text"] == "Submit")
            native_click(f"explicitly submit {route}", submit)
        wait_native(f"{route} form and panel closed", lambda: not panel_nodes() and not ctl("tree", FORM)["nodes"])
        no_native_dialog(f"after-{route}")
        save(out / f"after-{route}.tree.json", ctl("tree"))
        settled = wait_native(f"{route} presence cleared", lambda: (row := native_target())["picker"] is None and row)
        assert settled["target"] == stage_url and not live_presence(), settled
        save(out / f"after-{route}.target.json", settled)
        save(out / f"after-{route}.presence.json", live_presence())
        tern_shot(f"after-{route}")

    def drive_eval_guard():
        deadline = time.monotonic() + 20
        while True:
            no_native_dialog("eval-refusal")
            if result := asks():
                break
            if handler_errors:
                raise RuntimeError(handler_errors[0])
            assert time.monotonic() < deadline, "Eval returned no guard refusal"
            time.sleep(0.15)
        assert len(result) == 1 and result[0]["toolName"] == "eval", result
        refusal = "\n".join(part.get("text", "") for part in result[0]["content"])
        save(out / "eval-guard-refusal.json", result[0])
        assert all(text in refusal for text in ("renamed-control", "not a published question", "ask.html")), refusal
        target = native_target()
        assert target["picker"] is None and not live_presence(), target
        save(out / "eval-refusal.target.json", target)
        refusal_observed.set()

    def observe_ratchet_reuse():
        deadline = time.monotonic() + 15
        while True:
            no_native_dialog("ratchet-reuse")
            assert not live_presence(), "Reused approval opened Picker presence"
            if len(asks()) == 2:
                break
            if handler_errors:
                raise RuntimeError(handler_errors[0])
            assert time.monotonic() < deadline, "Ratchet returned no reused approval"
            time.sleep(0.15)
        save(out / "ratchet-reuse.target.json", native_target())

    class OutcomeUI:
        offset = 0

        def capture(self, name):
            read_output(0.05)
            if args.tern:
                save(out / f"{name}.card.json", ctl("tree", FORM))
                save(out / f"{name}.panel.json", panel_tree())
                tern_shot(name)
            else:
                (out / f"{name}.terminal.txt").write_text(plain(captured[self.offset:]))

        def active(self, name, title, current):
            link = current["live"]["url"] + "#" + current["ask"]["questions"][0]["id"] if current else None
            if args.tern:
                wait_native(title, lambda: title in json.dumps(ctl("tree", FORM)))
                if link:
                    check_panel(name, link=link)
                else:
                    assert not panel_nodes(), "Unbound form unexpectedly has a Flow panel"
            else:
                wait_for_text(title, self.offset)
                wait_for_text("Submit", self.offset)
                if link:
                    wait_for_text(link, self.offset)
            assert len(asks()) == (0 if name == "active" else 1), "Form settled before its gesture"
            if current:
                target = wait_native("Picker presence", lambda: (row := native_target())["picker"] and row)
                assert target["target"] == link, target
                save(out / f"{name}.target.json", target)
            self.capture(name)
            if args.headless:
                card_position("cancel-first", 0, 1)
                capture_pair("before-cancel", 0)

        def settled(self, name, current):
            if args.tern:
                wait_native("native form and panel removed", lambda: not ctl("tree", FORM)["nodes"] and not panel_nodes())
            if current:
                target = wait_native("Picker presence cleared", lambda: (row := native_target())["picker"] is None and row)
                save(out / f"{name}.target.json", target)
            self.capture(name)

        def click_text(self, selector, label):
            def visible():
                return next((n for n in ctl("tree", FORM + " " + selector)["nodes"]
                             if n.get("text") == label and n["rect"][2] > 0), None)

            native_click(label, wait_native(label, visible))

        def action(self, label):
            if args.tern:
                self.click_text(".sf-btn-label", label)
            else:
                assert label == "Submit", "The classic rows renderer has no native Cancel button"
                send("focus native Submit", b"\t")
                send("activate native Submit", b"\r")

        def pick(self, label):
            if args.tern:
                self.click_text(".sf-item-label", label)
            else:
                if label.startswith("B. "):
                    send("focus the second native option", b"\x1b[B")
                send("change the draft without submitting", b" ")

        def focus_composer(self, while_asking):
            if args.tern:
                composer = wait_native("composer", lambda: ctl("tree", COMPOSER)["nodes"])
                native_click("focus composer", composer[0])
            elif while_asking:
                send("focus native Submit", b"\t")
                send("leave native Submit for the composer", b"\t")

        def message(self, text):
            self.focus_composer(while_asking=text != CONTINUE)
            send("type plain composer message", text.encode())
            if text != CONTINUE:
                self.capture("composer-with-draft")
            self.offset = len(captured)
            send("send plain composer message", b"\r")

        def abort(self):
            self.focus_composer(while_asking=True)
            send("interrupt the whole turn from the composer", b"\x1b")

        def result(self, count):
            def observed():
                read_output(0.05)
                results = asks()
                assert len(results) <= count, results
                return results[-1] if len(results) == count else None

            return wait_native("native ask tool result", observed, 20)

    def drive_outcomes():
        required = args.case == "required-timeout"
        first = None if required else wait_native(
            "checked live publication", lambda: (out / "live-identity.json").exists() and receipt, 25)
        assertions = outcome_case.drive(first, OutcomeUI())
        if args.headless:
            capture_pair("cancelled", 0, recorded="cancelled")
        outcomes = asks()
        calls = [block for message in messages() if message.get("role") == "assistant"
                 for block in message.get("content", []) if isinstance(block, dict)
                 and block.get("type") == "toolCall" and block.get("name") == "ask"]
        expected = [REQUIRED if required else fixture_ask(first)]
        if outcome_case.next_form:
            expected.append(fixture_ask(outcome_case.next_form))
        assert [call["arguments"] for call in calls] == expected, calls
        assert [call["id"] for call in calls] == [result["toolCallId"] for result in outcomes], outcomes
        assert not handler_errors, handler_errors
        save(out / "ask-calls.json", calls)
        save(out / "tool-results.json", outcomes)
        if required:
            session, = [entry["id"] for file in session_dir.rglob("*.jsonl") for entry in lines(file)
                        if entry.get("type") == "session"]
            (out / "child-session-id.txt").write_text(session)
            binding = flow_read("bound")
            assert binding["binding"] is None, binding
            save(out / "unbound-native-session.json", binding)
            assertions += outcome_case.public_only(outcomes[0], contribution["items"])
        else:
            if args.case == "interrupted":
                assert any(m.get("role") == "user" and STEER in json.dumps(m.get("content")) for m in messages())
            assert all(first["live"]["url"] not in file.read_text() for file in session_dir.rglob("*.jsonl"))
            assert first["live"]["url"] not in json.dumps(requests), "Flow link leaked into model requests"
        summary.update(ok=True, assertions=assertions, stub_requests=len(requests), human_consent=False)

    def drive_regular():
        nonlocal refused_call_id
        peer = launch_follow_peer() if follow else None
        following = None
        if native and not answer_case:
            deadline = time.monotonic() + 30
            while True:
                read_output(0.1)
                if args.tern:
                    tree = ctl("tree")
                    assert not panel_nodes() and not ctl("tree", FORM)["nodes"], "Renamed control opened a form or Flow panel"
                assert "A. Alpha" not in plain(captured), "Renamed control opened a form"
                if handler_errors:
                    raise RuntimeError(handler_errors[0])
                result = asks()
                if result or time.monotonic() >= deadline:
                    break
            assert len(result) == 1 and result[0].get("isError"), result
            refusal = "\n".join(part.get("text", "") for part in result[0]["content"])
            assert all(text in refusal for text in ('"renamed-control"', "not a published question", "ask.html")), refusal
            refused_call_id = result[0]["toolCallId"]
            save(out / "guard-refusal.json", result[0])
            if args.tern:
                save(out / "guard-refusal.tree.json", tree)
                save(out / "guard-refusal.panel.json", panel_tree())
            if peer:
                following = prepare_following(*peer)
            refusal_observed.set()
        if answer_case:
            current = wait_native("checked live answer fixture", lambda: (out / "live-identity.json").exists() and receipt, 25)
            link = current["live"]["url"] + "#" + current["ask"]["questions"][0]["id"]
            wait_native("answer fixture form", lambda: ctl("tree", FORM)["nodes"])
            check_panel("panel", link=link)
            assert not asks(), "The answer form settled before input"
            save(out / "panel.tree.json", ctl("tree"))
            tern_shot("panel")
            drive_answer_history = answer_case.drive(ctl, native_click, wait_native, tern_shot, panel_nodes)
        elif native:
            drive_native(following)
            if args.headless:
                drive_remaining()
        elif args.case == "eval":
            drive_eval_guard()
            drive_specialized_dialog("eval", 1)
        elif read_fault:
            drive_specialized_dialog("direct", 0)
            direct_failures = len(failures_path.read_text().splitlines())
            assert direct_failures > 0, "No failed ask-status call during the direct form"
            direct_close_observed.set()
            drive_specialized_dialog("eval", 1)
        elif args.case == "ratchet":
            drive_specialized_dialog("ratchet", 0)
            direct_close_observed.set()
            observe_ratchet_reuse()
        deadline = time.monotonic() + 15
        while not done.is_set() and time.monotonic() < deadline:
            read_output(0.1)
            if handler_errors:
                raise RuntimeError(handler_errors[0])
            if child is not None and child.poll() is not None:
                raise RuntimeError("omp exited before fixture completion")
        assert done.is_set(), "provider never reached completion; inspect repeated picker or missing tool result"
        for _ in range(15):
            read_output(0.1)
        panel_gone("completion")
        result = asks()
        flow_messages = [entry for file in session_dir.rglob("*.jsonl") for entry in lines(file)
                         if entry.get("type") == "custom_message" and entry.get("customType") == "vstack-flow"
                         and entry.get("display") is not False]
        save(out / "flow-messages.json", flow_messages)
        assert not flow_messages, "Unsolicited Flow message after question or completion"
        completion = next(m for m in reversed(messages()) if m.get("role") == "assistant")
        completion_text = "".join(c.get("text", "") for c in completion.get("content", []) if isinstance(c, dict))
        assert "FLOW_QUESTIONS_FIXTURE_COMPLETE" in completion_text, "Missing terminal completion"
        assert receipt["live"]["url"] not in completion_text, "Completion repeats the Flow link"
        save(out / "tool-results.json", result)
        panel_phrases = ["vstack.flow-panel.body", receipt["live"]["url"]]
        for file in session_dir.rglob("*.jsonl"):
            assert all(phrase not in file.read_text() for phrase in panel_phrases), "Flow panel leaked into persisted history"
        assert all(phrase not in json.dumps(requests) for phrase in panel_phrases), "Flow panel leaked into model requests"
        assert not handler_errors, handler_errors
        assert inventory_error is None, inventory_error
        assert len(result) == (3 if native and args.headless else 2), result
        opened = json.loads((out / "open.json").read_text())
        state = published_state(opened)
        stage = published_stage(state, opened)
        save(out / "persisted-state.json", state)
        assert len(stage["rounds"]) == (2 if answer_case or native and args.headless else 1), state
        expected_ids = [q["id"] for q in receipt["ask"]["questions"]]
        if answer_case:
            expected_ids.append(answer_case.second["refs"]["typed"])
        elif native and args.headless:
            expected_ids.append(json.loads((out / "remaining-receipt.json").read_text())["refs"]["revisit"])
        assert [q["id"] for q in stage["questions"]] == expected_ids, stage
        answers = recorded_answers(stage)
        if answer_case:
            assert set(answers) == set(answer_case.expected), answers
        elif native:
            pick = receipt["refs"]["pick"]
            expected_answer = {"status": "answered", "picks": ["B" if args.headless else "A"]}
            expected_responses = {pick: expected_answer}
            if args.headless:
                expected_responses[receipt["refs"]["words"]] = {"status": "answered", "picks": ["A"]}
            assert {key: value["response"] for key, value in answers.items()} == expected_responses, answers
            final_receipt = "remaining-receipt.json" if args.headless else "answers-receipt.json"
            answer_receipt = json.loads((out / final_receipt).read_text())
            assert state["flow"]["id"] == answer_receipt["flow"] and state["revision"] == answer_receipt["revision"]
            if args.case in ("native", "omp-tools"):
                with urlopen(receipt["live"]["url"] + "content", timeout=5) as response:
                    content = json.load(response)
                save(out / "answered-live-content.json", content)
                assert content["revision"] == state["revision"]
                assert {q["id"]: q["answer"]["response"] for q in content["questions"]
                        if q["stage"] == receipt["stage"] and "response" in q["answer"]} == expected_responses
                if args.headless:
                    for questions in (stage["questions"], content["questions"]):
                        assert questions[0]["answer"]["notes"][0]["text"] == "D2: ask me"
                        assert questions[-1]["open"] and questions[-1]["reopens"] == "assumed-2"
                        assert questions[-1]["reopened_by_answer"] == pick
                    capture_pair("reopened", None, recorded="D2", question_id=answer_receipt["refs"]["revisit"])
        else:
            assert [r["id"] for r in stage["results"]] == [receipt["refs"]["fixture"]], stage
            assert not answers and state["revision"] == receipt["revision"], stage
            if read_fault:
                failures = failures_path.read_text().splitlines()
                assert len(failures) > direct_failures and all("ask-status --session " in call for call in failures), failures
        calls = [c for m in messages() if m.get("role") == "assistant"
                 for c in m.get("content", []) if isinstance(c, dict) and c.get("type") == "toolCall"]
        ask_calls = [c for c in calls if c.get("name") == "ask"]
        save(out / "ask-calls.json", ask_calls)
        if args.case == "ratchet" or args.case == "eval":
            assert not ask_calls, "A separate ordinary ask ran"
        if eval_case:
            eval_calls = [c["arguments"] for c in calls if c.get("name") == "eval"]
            forms = [fixture_ask(receipt)] if read_fault else [renamed_ask(receipt), fixture_ask(receipt)]
            assert eval_calls == [eval_ask(form)["args"] for form in forms], eval_calls
            save(out / "eval-calls.json", eval_calls)
        calls_by_id = {c["id"]: c for c in ask_calls}
        for index, outcome in enumerate(r for r in result if r["toolName"] == "ask"):
            original = calls_by_id[outcome["toolCallId"]]
            if answer_case:
                expected = fixture_ask(answer_case.second if index == 1 else receipt)
            elif native and args.headless and index == 2:
                expected = fixture_ask(json.loads((out / "answers-receipt.json").read_text()))
            else:
                expected = renamed_ask(receipt) if native and index == 0 else fixture_ask(receipt)
            assert original["arguments"] == expected, "Ask HTML differs from the expected receipt form"
        publications = [c for c in calls if c.get("name") == "bash" and
                        str(out / "contribution.json") in c.get("arguments", {}).get("command", "")]
        assert len(publications) == 1, "Expected exactly one round publication"
        session_id = (out / "child-session-id.txt").read_text()
        bound = flow_read("bound")
        binding = bound["binding"]
        assert (binding["session"], binding["agent"], binding["flow"], binding["stage"]) == (
            session_id, "main", opened["flow"], opened["stage"]), binding
        save(out / "binding.json", bound)
        export_flow(state, bound)
        assertions = ["fresh inventory omits flow_ask", "live content matches the committed question identities",
                      "Flow panel text absent from session entries and model requests", "no automatic Flow message or completion link"]
        if args.case != "ratchet" and args.case != "eval":
            assertions.append("ordinary ask sends the receipt's ask.html unchanged")
        if not answer_case and native:
            assertions.append("the renamed control is refused without opening the picker or Flow panel")
        if answer_case:
            drive_answer_history()
            assertions.append("the unsettled native answer form has one Flow panel with the exact first-question URL")
            assertions.append("listed and exact Other values record the same pick; multi and concern words survive CLI and HTTP readback")
            assertions.append("the selected-option Note and returned image stay linked to the original Flow question")
            assertions.append("the native /tree re-answer creates a different session answer without changing Flow history")
        elif native:
            assertions.append("one explicit native Submit records only the submitted pick through a separate CLI contribution")
            if args.case == "native-offline":
                assertions.append("the actual unavailable-host error appears while the native form remains usable")
            else:
                assertions.append("the live panel and advisory lease identify the first asked question")
                if following:
                    assertions.append("selected-session changes, form opening, and the actual panel click move only the existing same-tab page")
                    assertions.append("closing the form clears the lease without moving the page")
                if args.older_card:
                    assertions.append("without a report the page keeps the first question, names none as on screen and shows the question count")
                elif args.headless:
                    assertions.append("the page stays ahead across renewal, follows the second question and back, and records Beta instead of Alpha")
                if args.headless:
                    assertions.append("the Beta note D2: ask me reopens D2 in a question linked to the submitted answer")
                    assertions.append("the second card asks only the blank question and both picks settle in one round")
        elif read_fault:
            assertions.append("the unchanged receipt passed the live and ask-status checks before fault injection")
            assertions.append("direct and Eval native forms show the actual read error and each clears its panel and presence")
        elif args.case == "eval":
            assertions.append("Eval refuses the renamed control without a dialog, panel, or presence")
            assertions.append("Eval opens the unchanged receipt with a first-question link and clears panel and presence at settlement")
        elif args.case == "ratchet":
            assertions.append("the fresh approval shows the native gate and Stage link, then clears its panel and presence")
            assertions.append("reused approval opens neither a gate nor a Flow panel, and no ordinary ask runs")
        if args.tern:
            assertions.append("the flow note is gone after the call settles")
        summary.update(ok=True, flow=opened["flow"],
                       session_id=session_id, stub_requests=len(requests), live=receipt["live"], assertions=assertions,
                       human_consent=False)

    try:
        launch_native()
        if outcome_case:
            drive_outcomes()
        else:
            drive_regular()
    except Exception as error:
        summary["error"] = repr(error)
    finally:
        follow_ready.set()
        refusal_observed.set()
        direct_close_observed.set()
        identity_file = out / "child-session-id.txt"
        if (out / "open.json").exists():
            try:
                opened = json.loads((out / "open.json").read_text())
                state = published_state(opened)
                bound = flow_read("bound")
                save(out / "persisted-state-final.json", state)
                save(out / "binding.json", bound)
                save(out / "tool-results-final.json", asks())
                if not (out / "export").exists():
                    export_flow(state, bound)
            except Exception as error:
                summary.update(ok=False, export_error=repr(error))
        cleanup = {"ok": False, "port": port, "stopped_processes": [], "errors": []}
        summary["cleanup"] = cleanup

        def cleanup_step(label, action):
            try:
                action()
                return True
            except Exception as error:
                cleanup["errors"].append(f"{label}: {error!r}")
                return False

        def stop_child():
            if child.poll() is not None:
                return
            child.terminate()
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait(timeout=5)

        def stop_host():
            stop = ["bun", str(cli), "host", "stop", "--home", str(home)]
            if identity_file.exists():
                stop += ["--session", identity_file.read_text(), "--agent", "main"]
            host = json.loads(command(stop, "stop owned Flow host"))["host"]
            cleanup["host_stop"] = host
            if host["state"] != "stopped":
                raise RuntimeError(f"Flow host stop did not report stopped: {host}")

        cleanup_step("stop accepting provider requests", server.shutdown)
        cleanup_step("close isolated Chromium", close_reader)
        if master is not None:
            cleanup_step("close PTY", lambda: os.close(master))
        if owned_window:
            cleanup_step("quit owned Tern window", lambda: ctl("quit"))
        if child is not None:
            cleanup_step("stop native child", stop_child)
        cleanup_step("join provider requests", server.server_close)
        # A detached picker clear can start a host, so keep the offline fixture's competing listener until clients stop.
        cleanup_step("stop host clients", lambda: stop_host_clients(home, port, cleanup["stopped_processes"]))
        if competing:
            cleanup_step("stop competing listener", competing.shutdown)
            cleanup_step("close competing listener", competing.server_close)
        cleanup_step("authenticate and stop owned Flow host", stop_host)
        if owned_window:
            cleanup_step("stop owned Tern daemon", stop_window)
        cleanup_step("verify Flow shutdown", lambda: verify_host_stopped(home, port, cleanup))
        if not cleanup["errors"]:
            cleanup_step("remove disposable HOME and fixture data", lambda: (shutil.rmtree(outside), shutil.rmtree(data)))
        cleanup["ok"] = not cleanup["errors"]
        if not cleanup["ok"]:
            summary.update(ok=False, cleanup_error="; ".join(cleanup["errors"]))
        save(out / "summary.json", summary)
        print(json.dumps(summary, indent=2))
    return 0 if summary["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
