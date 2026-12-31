// Drives one omp RPC session with a vstack plugin dir linked into a throwaway omp home, against a scripted stub model.
//
//   bun drive.ts --plugin <plugin dir> --run <run dir> --name <drive> [--rpc-ui] [--no-ui] [--readiness | [--session] [--replies <replies.json>] [--ui-replies <ui.json>] <command-json>...]
//
// The home is <run>/data/home. The project cwd is <outside>/proj, where <outside> is a dir that mkdtemp makes once per
// run as <os temp dir>/vstack-verify-XXXXXX and <run>/data/outside links to. load.sh reuses the same link. omp looks for
// project skills in every parent of the cwd, so a cwd under the real home loads
// the user's ~/.claude/skills and ~/.agents/skills. omp runs with an env of only PATH, HOME, and TERM, so it never reads
// the real ~/.omp. The stub model is an OpenAI chat-completions server on a free 127.0.0.1 port.
// Each model request it gets is one line of <run>/<drive>/model-requests.jsonl. It answers with the next item of
// --replies, a JSON array of {"text": "..."} or {"tool": "<name>", "args": {...}}, and with {"text": "stub: no reply left"}
// after the last one.
//
// --ui-replies answers the dialogs in order. A native form needs a {"data":{...}} reply keyed by control name.
// Other dialogs accept {"value":"..."}, {"pick":"..."}, {"confirmed":true|false}, or {"cancelled":true}.
// --journal-binding instead keeps the dialog pending for the coordinator. The fixture cannot supply both sources.
// Each sent response is logged in <run>/<drive>/ui-responses.jsonl with its request.
//
// --rpc-ui starts omp with --mode rpc-ui so the ask tool can issue a native form.
//
// Each <command-json> is one RPC command such as '{"type":"get_state"}'. A missing id becomes c1, c2, and so on. The
// script sends one command at a time and waits for its response. A prompt that starts agent work also waits for its
// prompt_result. Every stdout frame goes to <run>/<drive>/rpc.jsonl and omp's stderr to <run>/<drive>/rpc.err.
// It prints a summary JSON (also <run>/<drive>/summary.json) and exits 0 when every command succeeded, 1 when one
// failed or timed out, and 2 on a usage error. <run>/<drive>/ must not exist yet: a drive name that an earlier drive of
// the run used is a usage error, and the script writes nothing. The omp PID goes to <run>/data/pids before the first command, and the
// script stops that process and the stub server before it exits.

import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { serveStubModel, type Reply } from "./stub-model.ts";
import { readVerifierBinding, waitForVerifierForm } from "../../../../plugin/skills/ship/scripts/verifier-progress.ts";

const STEP_TIMEOUT_MS = 90_000;
const READINESS_TIMEOUT_MS = 8_000;
const READINESS_COMMAND = "skill:setup-app-verification";
const READINESS_ANSWER = "Local readiness answer";
const READINESS_PROMPT = "Run the local controller readiness form.";

function usage(message: string): never {
  process.stderr.write(`drive.ts: ${message}\nusage: bun drive.ts --plugin <dir> --run <dir> --name <drive> [--rpc-ui] [--no-ui] [--readiness | [--session] [--replies <file>] [--ui-replies <file> | --journal-binding <file>] <command-json>...]\n`);
  process.exit(2);
}

let parsed;
try {
  parsed = parseArgs({
    args: Bun.argv.slice(2),
    options: { plugin: { type: "string" }, run: { type: "string" }, name: { type: "string" }, replies: { type: "string" }, "ui-replies": { type: "string" }, "journal-binding": { type: "string" }, "no-ui": { type: "boolean" }, session: { type: "boolean" }, "rpc-ui": { type: "boolean" }, readiness: { type: "boolean" } },
    allowPositionals: true,
  });
} catch (e) {
  usage((e as Error).message);
}
const { values, positionals } = parsed;
if (!values.plugin || !values.run || !values.name) usage("--plugin, --run, and --name are required");
if (!/^[a-z0-9][a-z0-9-]*$/.test(values.name)) usage(`--name must be lowercase letters, digits, and hyphens, got ${JSON.stringify(values.name)}`);
const readiness = values.readiness;
if (readiness && (positionals.length || values.replies || values["ui-replies"] || values["journal-binding"] || values.session)) {
  usage("--readiness uses its own prompt, replies, and fresh unsaved session");
}
if (!readiness && !positionals.length) usage("give at least one command");
const plugin = resolve(values.plugin);
if (!existsSync(join(plugin, "package.json"))) usage(`${plugin} has no package.json`);
const commandInputs = readiness ? [JSON.stringify({ type: "prompt", message: READINESS_PROMPT })] : positionals;
const commands = commandInputs.map((text, i) => {
  try {
    const cmd = JSON.parse(text);
    if (typeof cmd?.type !== "string") throw new Error("no type");
    return { id: `c${i + 1}`, ...cmd } as { id: string; type: string; [k: string]: unknown };
  } catch (e) {
    usage(`command ${i + 1} is not an RPC command object: ${(e as Error).message}`);
  }
});
const replies: Reply[] = readiness ? [
  { tool: "ask", args: { html: `<fieldset><legend>Local readiness form</legend><label><input type="radio" name="readiness" value="default">Default</label><label><input type="radio" name="readiness" value="second">Second</label></fieldset>` } },
  { text: "Readiness turn complete." },
] : values.replies ? JSON.parse(readFileSync(values.replies, "utf8")) : [];
if (!Array.isArray(replies)) usage("--replies must hold a JSON array");
type UiReply = { value: string } | { pick: string } | { confirmed: boolean } | { cancelled: true } | { data: Record<string, string | number | string[]> };
const uiReplies: UiReply[] = readiness ? [{ data: { readiness: READINESS_ANSWER } }]
  : values["ui-replies"] ? JSON.parse(readFileSync(values["ui-replies"], "utf8")) : [];
if (!Array.isArray(uiReplies)) usage("--ui-replies must hold a JSON array");
if (values["journal-binding"] && values["ui-replies"]) usage("Use either the Verifier journal or scripted UI replies.");
const binding = values["journal-binding"] ? readVerifierBinding(values["journal-binding"]) : undefined;
const formAborts = new Map<string, AbortController>();
const pendingDialogs = new Set<Promise<void>>();

const run = resolve(values.run);
const home = join(run, "data", "home");
if (values.name === "data") usage("--name data is the run's throwaway data dir, so pick another name");
const out = join(run, values.name);
mkdirSync(run, { recursive: true });
try {
  mkdirSync(out);
} catch (e) {
  if ((e as NodeJS.ErrnoException).code === "EEXIST") usage(`${out} exists from an earlier drive; give a new --name or use a new run dir`);
  throw e;
}
mkdirSync(join(home, ".omp", "agent"), { recursive: true });

function outsideDir(): string {
  const link = join(run, "data", "outside");
  try { return readlinkSync(link); } catch {}
  const made = mkdtempSync(join(realpathSync(tmpdir()), "vstack-verify-"));
  try {
    symlinkSync(made, link);
    return made;
  } catch {
    rmdirSync(made);
    return readlinkSync(link);
  }
}
const proj = join(outsideDir(), "proj");
mkdirSync(proj, { recursive: true });
const env = { PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}`, HOME: home, TERM: "dumb" };

const link = Bun.spawnSync(["omp", "plugin", "link", plugin], { cwd: proj, env, stdout: "pipe", stderr: "pipe" });
writeFileSync(join(out, "link.txt"), link.stdout.toString() + link.stderr.toString());
if (link.exitCode !== 0) {
  process.stderr.write(`drive.ts: omp plugin link failed (exit ${link.exitCode}), see ${join(out, "link.txt")}\n`);
  process.exit(1);
}

let readinessToolDiscovered = false;
const stub = serveStubModel(home, join(out, "model-requests.jsonl"), replies, tools => {
  if (readiness) readinessToolDiscovered ||= tools.includes("ask");
});

const rpcLog = join(out, "rpc.jsonl");
writeFileSync(rpcLog, "");
const uiLog = join(out, "ui-responses.jsonl");
writeFileSync(uiLog, "");
const DIALOGS = new Set(["select", "confirm", "input", "editor", "form"]);
let uiNext = 0;
const readinessDialogs: string[] = [];
let uiFailed = false;
function answerDialog(frame: Frame): void {
  if (binding) {
    const id = frame.id;
    uiNext++;
    if (!id || frame.secret) {
      uiFailed = true;
      if (id) sendDialog(frame, { cancelled: true });
      return;
    }
    const abort = new AbortController();
    formAborts.set(id, abort);
    const dialog = { method: frame.method, id, title: frame.title, options: frame.options, message: frame.message, html: frame.html };
    const ttl = frame.timeout > 0 ? Math.min(STEP_TIMEOUT_MS, frame.timeout) : STEP_TIMEOUT_MS;
    const pending = waitForVerifierForm(binding, dialog, ttl, abort.signal).then(answer => {
      if (!abort.signal.aborted) sendDialog(frame, answer);
    }).catch(error => {
      uiFailed = true;
      appendFileSync(uiLog, JSON.stringify({ id, journal_error: String(error) }) + "\n");
      if (!abort.signal.aborted) sendDialog(frame, { cancelled: true });
    }).finally(() => {
      formAborts.delete(id);
      pendingDialogs.delete(pending);
    });
    pendingDialogs.add(pending);
    return;
  }
  if (readiness) readinessDialogs.push(frame.method);
  const reply: UiReply = uiReplies[uiNext++] ?? { cancelled: true };
  let answer: object = frame.method === "form" && !("data" in reply) ? { cancelled: true } : reply;
  if (frame.method === "form" && !("data" in reply) && !("cancelled" in reply)) uiFailed = true;
  if (frame.method !== "form" && "pick" in reply) {
    const option = (frame.options as string[] | undefined)?.find(o => o.includes(reply.pick));
    if (option === undefined) uiFailed = true;
    answer = option === undefined ? { cancelled: true } : { value: option };
  }
  sendDialog(frame, answer, reply);
}
function sendDialog(frame: Frame, answer: object, reply = answer) {
  const response = { type: "extension_ui_response", id: frame.id, ...answer };
  appendFileSync(uiLog, JSON.stringify({ request: { method: frame.method, title: frame.title, options: frame.options, html: frame.html }, reply, response }) + "\n");
  child.stdin.write(JSON.stringify(response) + "\n");
  child.stdin.flush();
}
const child = Bun.spawn(["omp", "--mode", values["rpc-ui"] ? "rpc-ui" : "rpc", ...(values["no-ui"] ? ["--no-ui"] : []), ...(values.session ? [] : ["--no-session"]), "--no-title", "--model", "stub/stub-model"], {
  cwd: proj,
  env,
  stdin: "pipe",
  stdout: "pipe",
  stderr: Bun.file(join(out, "rpc.err")),
});
appendFileSync(join(run, "data", "pids"), `${child.pid} omp rpc for drive ${values.name}\n`);
const readinessDeadline = readiness ? performance.now() + READINESS_TIMEOUT_MS : 0;

type Frame = { type?: string; id?: string; [k: string]: any };
const waiters: Array<{ match: (f: Frame) => boolean; resolve: (f: Frame) => void }> = [];
const frames: Frame[] = [];
(async () => {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const bytes of child.stdout) {
    buffer += decoder.decode(bytes, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      if (!line.trim()) continue;
      appendFileSync(rpcLog, line + "\n");
      let frame: Frame;
      try { frame = JSON.parse(line); } catch { continue; }
      frames.push(frame);
      if (frame.type === "extension_ui_request") {
        if (frame.method === "cancel") formAborts.get(frame.targetId)?.abort();
        else if (DIALOGS.has(frame.method)) answerDialog(frame);
      }
      for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i]!.match(frame)) waiters.splice(i, 1)[0]!.resolve(frame);
    }
  }
})();
function waitFor(match: (f: Frame) => boolean): Promise<Frame | "timeout" | "exited"> {
  const seen = frames.find(match);
  if (seen) return Promise.resolve(seen);
  return Promise.race([
    new Promise<Frame>(res => waiters.push({ match, resolve: res })),
    new Promise<"timeout">(res => {
      const ms = readiness ? Math.max(0, readinessDeadline - performance.now()) : STEP_TIMEOUT_MS;
      setTimeout(() => res("timeout"), ms).unref();
    }),
    child.exited.then(() => "exited" as const),
  ]);
}

const brief = (data: unknown) => {
  const text = JSON.stringify(data);
  return text === undefined || text.length <= 2000 ? data : `${text.length} bytes, see rpc.jsonl`;
};
const results: object[] = [];
const discovery = readiness ? await waitFor(f => f.type === "available_commands_update") : undefined;
const commandDiscovered = typeof discovery === "object" && Array.isArray(discovery.commands)
  && discovery.commands.some((command: { name: string }) => command.name === READINESS_COMMAND);
let ok = !readiness || commandDiscovered;
for (const cmd of commands) {
  if (!ok) break;
  child.stdin.write(JSON.stringify(cmd) + "\n");
  child.stdin.flush();
  const response = await waitFor(f => f.type === "response" && f.id === cmd.id);
  if (typeof response === "string") { results.push({ id: cmd.id, type: cmd.type, outcome: response }); ok = false; break; }
  const result: Record<string, unknown> = { id: cmd.id, type: cmd.type, success: response.success };
  if (response.success) result.data = brief(response.data);
  else { result.error = response.error; ok = false; }
  if (response.success && (cmd.type === "prompt" || cmd.type === "abort_and_prompt") && response.data?.agentInvoked !== false) {
    const done = await waitFor(f => f.type === "prompt_result" && f.id === cmd.id);
    if (typeof done === "string") { result.prompt_result = done; ok = false; }
    else {
      result.prompt_result = { status: done.status, agentInvoked: done.agentInvoked, error: done.error };
      if (done.status !== "completed") ok = false;
    }
  }
  results.push(result);
  if (!ok) break;
}

for (const abort of formAborts.values()) abort.abort();
await Promise.all(pendingDialogs);
child.stdin.end();
const exited = await Promise.race([child.exited, new Promise(res => setTimeout(() => res("still running"), readiness ? 1_000 : 5_000).unref())]);
if (exited === "still running") child.kill();
await child.exited;
stub.stop();

if (uiFailed) ok = false;
const ask = readiness ? frames.find(f => f.type === "tool_execution_end" && f.toolName === "ask" && !f.isError) : undefined;
const text = ask?.result?.content?.find((item: { type: string }) => item.type === "text")?.text;
let formAnswer = false;
let formAnswerError: string | undefined;
const header = "User answers:\n";
if (typeof text === "string" && text.startsWith(header) && readinessDialogs.length === 1 && readinessDialogs[0] === "form") {
  try {
    const result = JSON.parse(text.slice(header.length).split("\n\n", 1)[0]!);
    formAnswer = result.readiness === READINESS_ANSWER;
  } catch (error) {
    formAnswerError = (error as Error).message;
  }
}
const readinessResult = readiness ? { command_discovered: commandDiscovered, tool_discovered: readinessToolDiscovered, form_answer: formAnswer, ...(formAnswerError ? { form_answer_error: formAnswerError } : {}) } : undefined;
if (readiness && !(commandDiscovered && readinessToolDiscovered && formAnswer)) ok = false;
const summary = { ok, drive: out, plugin, stub_port: stub.port, model_requests: stub.served(), ui_requests: uiNext, ...(uiFailed ? { ui_error: "a UI reply could not answer its request, see ui-responses.jsonl" } : {}), ...(readinessResult ? { readiness: readinessResult } : {}), results };
writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
process.exit(ok ? 0 : 1);
