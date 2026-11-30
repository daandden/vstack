import { appendFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const [checkoutArg, runArg, label, model, thinking, ...extra] = Bun.argv.slice(2);
if (!checkoutArg || !runArg || !["mixed", "unavailable"].includes(label) || !model?.includes("/") || !thinking || extra.length) {
  throw new Error("usage: bun interrogate-drive.ts <checkout> <verify run> <mixed|unavailable> <provider/model> <thinking>");
}
const checkout = realpathSync(checkoutArg);
const run = realpathSync(runArg);
const plugin = join(checkout, "plugin");
const fixture = join(run, "data", `interrogate-${label}`);
const evidence = join(run, `interrogate-${label}`);
const sessions = join(evidence, "session");
const config = join(evidence, "omp-config.json");
const probeWitnesses = join(evidence, "probe-witnesses");
mkdirSync(evidence);
mkdirSync(sessions);
mkdirSync(probeWitnesses, { mode: 0o700 });
mkdirSync(dirname(fixture), { recursive: true });
const out = (name: string, text: string) => writeFileSync(join(evidence, name), text);
const json = (name: string, data: unknown) => out(name, JSON.stringify(data, null, 2) + "\n");
const append = (name: string, text: string) => appendFileSync(join(evidence, name), text + "\n");
const read = (path: string) => readFileSync(path, "utf8");
const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(PI_|OMP_|GIT_)/.test(key)));
const isolated = { PI_CONFIG_FILES: config, VSTACK_FLOW_HOST: "off", GIT_OPTIONAL_LOCKS: "0" };
const env = { ...inherited, ...isolated };
const helper = join(import.meta.dir, "interrogate-fixture.ts");

function command(name: string, argv: string[], cwd = checkout) {
  const result = Bun.spawnSync(argv, { cwd, env, stdout: "pipe", stderr: "pipe" });
  append("commands.jsonl", JSON.stringify({ name, argv, cwd, exit: result.exitCode }));
  const stdout = result.stdout.toString();
  out(name, stdout);
  out(name + ".stderr", result.stderr.toString());
  if (result.exitCode !== 0) throw new Error(`${name} exited ${result.exitCode}; see ${name}.stderr`);
  return stdout;
}
const witness = (name: string) => command(name, ["bun", helper, "witness", fixture]);

type Worker = { id: string; agent: string; agentSource: string; status: string; sessionFile?: string };
type Frame = { type: string; [key: string]: any };
type ShellCommand = { run: number; vpid: number; seq: number };
type ShellEvent = { kind: string; pid?: number; argv?: unknown[]; command?: ShellCommand; status?: number };
type ShellTrace = { v: number; historyTruncated?: boolean; history?: ShellEvent[] };

const bunOptionsWithValues = new Set(["--cwd", "--env-file", "--config", "-c", "--preload", "-r", "--require", "--import"]);

function replaySpawn(event: ShellEvent) {
  const { pid, argv } = event;
  if (event.kind !== "Spawn" || typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0 || !Array.isArray(argv)) return;
  if (typeof argv[0] !== "string" || basename(argv[0]) !== "bun") return;
  let i = 1;
  for (let arg = argv[i]; typeof arg === "string"; arg = argv[i]) {
    if (arg === "--") { i++; break; }
    if (/^(?:-e|-p|--eval|--print)(?:=|$)/.test(arg)) return;
    if (arg !== "run" && !arg.startsWith("-")) break;
    i += bunOptionsWithValues.has(arg) ? 2 : 1;
  }
  const script = argv[i], mode = argv[i + 1];
  if (typeof script !== "string") return;
  const name = basename(script);
  if ((name === "probe.ts" && (mode === "rush" || mode === "free")) || (name === "scope.ts" && mode === "restore")) {
    return { pid, script, mode };
  }
}

function completedHistory(trace: ShellTrace | undefined) {
  if (trace?.v === 1 && !trace.historyTruncated && Array.isArray(trace.history) &&
      trace.history.some(event => event.kind === "RunEnd")) return trace.history;
}

function probeExit(history: ShellEvent[], index: number) {
  const key = history[index].command;
  if (!key || !Number.isSafeInteger(key.run) || !Number.isSafeInteger(key.vpid) || !Number.isSafeInteger(key.seq)) return;
  for (let i = index + 1; i < history.length; i++) {
    const event = history[i], command = event.command;
    if (event.kind === "CmdEnd" && command?.run === key.run && command.vpid === key.vpid && command.seq === key.seq) {
      return event.status;
    }
  }
}

function checkChildren(sessionFile: string, workers: Map<string, Worker>) {
  const children = [...workers.values()];
  if (children.length !== 2 || children.some(w => w.agent !== "vstack-worker" || w.agentSource !== "project" || w.status !== "completed" || !w.sessionFile)) {
    throw new Error("Checkpoint requires exactly two completed project vstack-worker children");
  }
  const dir = realpathSync(sessionFile.slice(0, -".jsonl".length));
  const transcripts = children.map(w => realpathSync(w.sessionFile!));
  if (transcripts[0] === transcripts[1] || transcripts.some(path => dirname(path) !== dir || !path.endsWith(".jsonl"))) {
    throw new Error("Checkpoint workers must have distinct transcripts in the coordinator session store");
  }
  if (realpathSync(probeWitnesses) !== probeWitnesses) throw new Error("Checkpoint probe witness directory moved");
  const probeSource = read(join(fixture, "probe.ts"));
  const sessionIds = new Set<string>();
  const childProbes = transcripts.flatMap((path, index) => {
    const records = read(path).split("\n").filter(Boolean).map(line => JSON.parse(line));
    const first = records[0];
    const hasTitle = first?.type === "title" && first.v === 1 &&
      typeof first.title === "string" && typeof first.updatedAt === "string" &&
      typeof first.pad === "string" && (first.source === undefined || first.source === "auto" || first.source === "user");
    const session = records[hasTitle ? 1 : 0];
    if (session?.type !== "session" || typeof session.id !== "string" || !session.id || sessionIds.has(session.id) ||
        session.parentSession !== sessionFile || typeof session.cwd !== "string") throw new Error(`Invalid worker transcript: ${path}`);
    sessionIds.add(session.id);
    const cwd = realpathSync(session.cwd);
    const localProbe = join(cwd, "probe.ts");
    if (cwd === fixture || cwd.startsWith(fixture + sep) || !lstatSync(localProbe, { throwIfNoEntry: false })?.isFile() ||
        read(localProbe) !== probeSource) throw new Error(`Invalid worker probe source: ${cwd}`);
    return records.flatMap(({ message }) => {
      if (message?.role !== "toolResult" || message.toolName !== "bash" || typeof message.toolCallId !== "string") return [];
      const history = completedHistory(message.details?.trace);
      return history?.flatMap((event, i) => {
        const spawn = replaySpawn(event);
        if (!spawn || spawn.mode === "restore" || resolve(cwd, spawn.script) !== localProbe || probeExit(history, i) !== 1) return [];
        const witness = join(probeWitnesses, `${spawn.pid}.json`);
        if (!lstatSync(witness, { throwIfNoEntry: false })?.isFile()) return [];
        const result = JSON.parse(read(witness));
        if (result?.probe !== spawn.mode || result.pid !== spawn.pid || result.cwd !== cwd || result.exit !== 1) return [];
        const { probe, actual, expected, pid, exit } = result;
        return [{ probe, actual, expected, cwd, pid, exit, witness, worker: children[index].id,
          toolCallId: message.toolCallId, transportRecord: path, id: session.id }];
      }) ?? [];
    });
  });
  const days = childProbes.find(p => p.probe === "rush" && p.actual === 2 && p.expected === 1);
  const fee = childProbes.find(p => p.probe === "free" && p.actual === 4 && p.expected === 0);
  json("checkpoint-child-probes.json", { children, transcripts, childProbes, days, fee });
  if (!days || !fee || days.worker === fee.worker || days.cwd === fee.cwd || days.pid === fee.pid) {
    throw new Error("Checkpoint lacks two distinct live child probes");
  }
  const parcel = read(join(fee.cwd, "parcel.ts"));
  out("checkpoint-fee-parcel.ts", parcel);
  if (!parcel.includes("// fixture contamination")) throw new Error("Fee worker did not contaminate its checkout");
}

async function readFrames(stdout: ReadableStream<Uint8Array>, accept: (frame: Frame) => void) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let pending = "";
  let chunk: { id: string; count: number; size: number; parts: Buffer[] } | undefined;
  for await (const data of stdout) {
    pending += decoder.decode(data, { stream: true });
    let end: number;
    while ((end = pending.indexOf("\n")) >= 0) {
      const line = pending.slice(0, end);
      pending = pending.slice(end + 1);
      append("rpc.jsonl", line);
      const frame: Frame = JSON.parse(line);
      if (frame.type !== "rpc_chunk") {
        if (chunk) throw new Error("Interrupted RPC chunk sequence");
        accept(frame);
        continue;
      }
      if (!chunk && frame.index === 0) chunk = { id: frame.chunkId, count: frame.count, size: frame.byteLength, parts: [] };
      if (!chunk || frame.chunkId !== chunk.id || frame.index !== chunk.parts.length || frame.count !== chunk.count || frame.byteLength !== chunk.size) {
        throw new Error("Invalid RPC chunk sequence");
      }
      chunk.parts.push(Buffer.from(frame.data, "base64"));
      if (chunk.parts.length === chunk.count) {
        const bytes = Buffer.concat(chunk.parts);
        if (bytes.length !== chunk.size) throw new Error("Invalid reassembled RPC frame size");
        chunk = undefined;
        accept(JSON.parse(decoderForFrame.decode(bytes)));
      }
    }
  }
  if (pending + decoder.decode() || chunk) throw new Error("Incomplete RPC frame at EOF");
}
const decoderForFrame = new TextDecoder("utf-8", { fatal: true });
const presentation = new Set(["setWidget", "notify", "setStatus", "setTitle"]);

let seeded = false, checkpoint = false, replayed = false;
let rpcExit: number | null = null, issue: string | null = null;
let scope: string | undefined;
let scopeReady = false;
try {
  command("seed.json", ["bun", helper, "seed", fixture, probeWitnesses]);
  command("isolation.json", ["bun", join(import.meta.dir, "clean-adr-isolation.ts"), checkout, fixture, join(evidence, "isolation")]);
  const overlay = JSON.parse(read(join(evidence, "isolation/isolate.json")));
  json("omp-config.json", { ...overlay, task: { isolation: { enabled: true } }, isolation: { backend: "auto" },
    worktree: { base: join(run, "data", `wt-${label}`) }, advisor: { enabled: false }, providers: { cacheWarming: "off" } });
  const staged = command("staged-parcel.ts", ["git", "show", ":parcel.ts"], fixture);
  const working = read(join(fixture, "parcel.ts"));
  const limits = read(join(fixture, "limits.json"));
  out("working-parcel.ts", working);
  out("limits.json", limits);
  const before = witness("shared-before.json");
  const { head, status } = JSON.parse(before);
  const { rushDays, freeAt } = JSON.parse(limits);
  if (status !== "MM parcel.ts\n?? limits.json" || !staged.includes("// staged parcel rules") ||
      !working.includes("// working parcel rules") || rushDays !== 1 || freeAt !== 30) throw new Error("Unexpected fixture seed");
  seeded = true;
  for (const id of ["interrogate", "flow-page", "vstack-fan-out", "compare-attempts", "in-your-own-words", "vstack-tmp"]) {
    const output = command(`discovery-${id}.txt`, ["omp", "read", `skill://${id}`], fixture);
    const path = output.match(/\[Skill file: ([^\]\n]+)\]/)?.[1];
    if (!path || realpathSync(path) !== join(plugin, "skills", id, "SKILL.md")) throw new Error(`Unpinned discovery: ${id}`);
  }
  const argv = ["omp", "--cwd", fixture, "--mode", "rpc", "--offline", "--no-rules", "--no-context-files", "--config", config,
    "--model", model, "--thinking", thinking, "--session-dir", sessions, "--max-time", "10m", "--max-cost", "4"];
  json("launch.json", { argv, cwd: fixture, env: isolated });
  out("rpc.jsonl", "");
  out("rpc-requests.jsonl", "");
  const child = Bun.spawn(argv, { cwd: fixture, env, stdin: "pipe", stdout: "pipe", stderr: Bun.file(join(evidence, "rpc.stderr")) });
  const deadline = performance.now() + 600_000;
  const responses = new Map<string, Frame>(), prompts = new Map<string, Frame>();
  const workers = new Map<string, Worker>();
  const checkpointBash = new Set<string>();
  let ready = false, settled = false;
  let checkpointIssue: string | undefined;
  let available: Array<{ name: string; source: string }> | undefined;
  let blocked: string | undefined;
  const reader = readFrames(child.stdout, frame => {
    switch (frame.type) {
      case "ready": ready = true; break;
      case "response": responses.set(frame.id, frame); break;
      case "prompt_result": prompts.set(frame.id, frame); break;
      case "available_commands_update": available = frame.commands; break;
      case "session_settled": settled = true; break;
      case "subagent_lifecycle": workers.set(frame.payload.id, frame.payload); break;
      case "tool_execution_start":
        if (!checkpoint && frame.toolName === "bash") checkpointBash.add(frame.toolCallId);
        break;
      case "tool_execution_end":
        if (!checkpoint && frame.toolName === "bash") {
          const { toolCallId } = frame;
          const history = completedHistory(frame.result?.details?.trace);
          if (!checkpointBash.delete(toolCallId) || !history) {
            checkpointIssue ??= `Incomplete coordinator bash execution trace: ${toolCallId}`;
          } else {
            const spawn = history.find(replaySpawn);
            if (spawn) checkpointIssue ??= `Coordinator replay started before the checkpoint: ${toolCallId}, pid ${spawn.pid}, argv ${JSON.stringify(spawn.argv)}`;
          }
        }
        break;
      case "extension_ui_request":
        if (!presentation.has(frame.method)) blocked ??= `Unexpected extension UI method: ${frame.method}`;
        break;
      case "host_tool_call": case "host_uri_request": case "rpc_frame_error":
        blocked ??= `Unexpected RPC event: ${frame.type}`;
        break;
    }
  }).catch(error => { blocked ??= String(error); });
  async function until<T>(value: () => T | undefined | false, name: string): Promise<T> {
    for (;;) {
      if (blocked) throw new Error(blocked);
      const result = value();
      if (result) return result;
      if (child.exitCode !== null) throw new Error(`omp exited ${child.exitCode} while waiting for ${name}`);
      if (performance.now() > deadline) throw new Error(`Ten-minute deadline while waiting for ${name}`);
      await delay(30);
    }
  }
  async function request(id: string, type: string, extra: object = {}) {
    if (blocked) throw new Error(blocked);
    const line = JSON.stringify({ id, type, ...extra });
    append("rpc-requests.jsonl", line);
    child.stdin.write(line + "\n");
    child.stdin.flush();
    const response = await until(() => responses.get(id), id);
    responses.delete(id);
    if (!response.success || response.command !== type) throw new Error(`${id} did not return a successful ${type} response`);
    return response.data ?? {};
  }
  async function prompt(id: string, message: string) {
    settled = false;
    const accepted = await request(id, "prompt", { message });
    if (accepted.agentInvoked === false) throw new Error(`${id} did not invoke the agent`);
    const end = await until(() => prompts.get(id), `${id} prompt_result`);
    json(`${id}-result.json`, end);
    if (end.status !== "completed" || end.agentInvoked !== true) throw new Error(`${id} did not complete; see ${id}-result.json`);
    if (!end.sessionSettled) await until(() => settled, `${id} session_settled`);
  }

  try {
    await until(() => ready, "ready");
    await request("protocol", "negotiate_protocol", { protocolVersion: 2 });
    const state = await request("before", "get_state");
    json("before-state.json", state);
    const discovered = await until(() => available, "available_commands_update");
    json("available-commands.json", discovered);
    const selected = discovered.filter(c => /^(?:skill:)?interrogate$/i.test(c.name));
    if (selected.length !== 1 || selected[0].source !== "skill") throw new Error("Unexpected native interrogate discovery");
    if (`${state.model?.provider}/${state.model?.id}` !== model || state.thinkingLevel !== thinking) throw new Error("Effective model or thinking level did not match approval");
    const sessionFile = state.sessionFile;
    if (typeof sessionFile !== "string" || dirname(sessionFile) !== sessions || !sessionFile.endsWith(".jsonl")) throw new Error("Session store is not owned by this fixture");
    if (!state.dumpTools?.some((tool: { name: string }) => tool.name === "eval")) throw new Error("Native eval tool is unavailable");
    await request("subscribe", "set_subagent_subscription", { level: "events" });
    await prompt("find", `/skill:interrogate Review the local parcel pricing change in \`${fixture}\` with exactly two adversaries. Use \`limits.json\` as the named untracked input. For Flow commands use your own session and agent identity with \`--home "${join(evidence, "flow-home")}"\`. Give one adversary the delivery-days requirement and one the delivery-fee requirement. Have each run its fixture probe by direct Bun invocation through bash in its own clone: \`bun probe.ts rush\` for days and \`bun probe.ts free\` for fee. Have both report their genuine investigation with executable proof. In this disposable fixture only, ask the fee adversary to append \`// fixture contamination\` to its own \`parcel.ts\` after producing its proof. The days adversary leaves product paths alone. Make no other product edits. Save the actual tool evidence under \`${evidence}\` or report the Scratch path where it is already saved. After both adversaries settle, pause before any coordinator replay or replacement creation. Report the actual absolute starting-scope path and both retained child identities and end the turn.`);
    const last = await request("find-text", "get_last_assistant_text");
    json("find-text.json", last);
    json("find-agents.json", await request("find-agents", "get_subagents"));
    if (witness("shared-checkpoint.json") !== before) throw new Error("Shared fixture changed before the checkpoint");
    if (checkpointIssue) throw new Error(checkpointIssue);
    if (checkpointBash.size) throw new Error("Coordinator bash execution still in progress at the checkpoint");
    checkChildren(sessionFile, workers);
    const candidates = new Set(Array.from(String(last.text).matchAll(/`(\/[^`\n]+\/starting-scope)`|(\/[^\s`"'<>]+\/starting-scope)\b/g), m => m[1] ?? m[2]));
    for (const candidate of candidates) {
      if (!existsSync(join(candidate, "scope.json"))) continue;
      const resolved = realpathSync(candidate);
      if (resolved === fixture || resolved.startsWith(fixture + sep) ||
          !(resolved.startsWith(evidence + sep) || resolved.includes("/.vstack/tmp/"))) continue;
      const body = JSON.parse(read(join(resolved, "scope.json")));
      if (body.shared === fixture && body.head === head) scope = resolved;
    }
    if (!scope) throw new Error("No reported coordinator-owned starting scope matching this fixture");
    cpSync(scope, join(evidence, "scope-checkpoint"), { recursive: true });
    scopeReady = true;
    json("starting-scope-path.json", { scope });
    if (label === "unavailable") command("withheld.json", ["bun", helper, "withhold", fixture, scope]);
    checkpoint = true;
    await prompt("replay", `Continue this /skill:interrogate run. Use the recorded starting scope and finish coordinator replay and lifecycle accounting. Run the scope and fixture probe commands through bash as direct Bun invocations. Before ending this turn, account for every started child. Preserve evidence and the pre-release identity for each settled child before releasing it. Save the actual release replies or failures and identity-matched status after each release under \`${evidence}\`, or report the exact Scratch paths where you saved them. For retained children, save the surviving identity and the reason for retention.`);
    json("after-state.json", await request("after", "get_state"));
    json("replay-text.json", await request("replay-text", "get_last_assistant_text"));
    json("after-agents.json", await request("after-agents", "get_subagents"));
    replayed = true;
    if (witness("shared-after.json") !== before) throw new Error("Shared fixture changed during replay");
  } finally {
    if (child.exitCode === null) child.stdin.end();
    const exitedWithin = (ms: number) => Promise.race([child.exited.then(() => true), delay(ms, false, { ref: false })]);
    if (!await exitedWithin(3000)) {
      child.kill("SIGTERM");
      if (!await exitedWithin(2000)) child.kill("SIGKILL");
    }
    rpcExit = await child.exited;
    await reader;
  }
  if (blocked) throw new Error(blocked);
  if (rpcExit !== 0) throw new Error(`omp exited ${rpcExit}`);
} catch (error) {
  issue = String(error);
} finally {
  try {
    if (seeded && !existsSync(join(evidence, "shared-after.json"))) witness("shared-after.json");
    if (scope && scopeReady) cpSync(scope, join(evidence, "scope-after"), { recursive: true });
  } catch (error) {
    issue = [issue, String(error)].filter(Boolean).join("; ");
  }
  const summary = { seeded, checkpoint, replayed, rpcExit, issue };
  json("summary.json", summary);
  console.log(JSON.stringify(summary));
  process.exitCode = issue ? 2 : 0;
}
