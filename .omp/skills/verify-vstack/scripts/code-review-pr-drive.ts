import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { audit, CASES } from "./code-review-pr-fixture.ts";

// Drives one native code-review PR route case in a fresh omp RPC process with the checkout's plugin pinned.
const [checkoutArg, runArg, label, model, thinking, ...extra] = Bun.argv.slice(2);
if (!checkoutArg || !runArg || !(CASES as readonly string[]).includes(label!) || !model?.includes("/") || !thinking || extra.length) {
  throw new Error(`usage: bun code-review-pr-drive.ts <checkout> <verify run> <${CASES.join("|")}> <provider/model> <thinking>`);
}
const DEADLINE_MS = 900_000;
const started = performance.now();
const checkout = realpathSync(checkoutArg);
const run = realpathSync(runArg);
const plugin = join(checkout, "plugin");
const evidence = join(run, `code-review-pr-${label}`);
const caseDir = join(run, "data", `code-review-pr-${label}`);
const sessions = join(evidence, "session");
const config = join(evidence, "omp-config.json");
mkdirSync(evidence);
mkdirSync(sessions);
const out = (name: string, text: string) => writeFileSync(join(evidence, name), text);
const json = (name: string, data: unknown) => out(name, JSON.stringify(data, null, 2) + "\n");
const append = (name: string, text: string) => appendFileSync(join(evidence, name), text + "\n");
const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(PI_|OMP_|GIT_)/.test(key)));
const isolated = { PI_CONFIG_FILES: config, VSTACK_FLOW_HOST: "off", GIT_OPTIONAL_LOCKS: "0" };
const env = { ...inherited, ...isolated };
const helper = join(import.meta.dir, "code-review-pr-fixture.ts");

function command(name: string, argv: string[], cwd = checkout, allowFailure = false) {
  const result = Bun.spawnSync(argv, { cwd, env, stdout: "pipe", stderr: "pipe" });
  append("commands.jsonl", JSON.stringify({ name, argv, cwd, exit: result.exitCode }));
  const stdout = result.stdout.toString();
  out(name, stdout);
  out(name + ".stderr", result.stderr.toString());
  if (result.exitCode !== 0 && !allowFailure) throw new Error(`${name} exited ${result.exitCode}; see ${name}.stderr`);
  return { stdout, exit: result.exitCode };
}

type Frame = { type: string; [key: string]: any };
async function readFrames(stdout: ReadableStream<Uint8Array>, accept: (frame: Frame) => void) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const whole = new TextDecoder("utf-8", { fatal: true });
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
        chunk = undefined;
        accept(JSON.parse(whole.decode(bytes)));
      }
    }
  }
}
const presentation = new Set(["setWidget", "notify", "setStatus", "setTitle"]);
const ROLES = ["default", "slow", "vision", "tiny", "task", "smol", "advisor", "commit", "judge", "plan", "web", "ALT", "FABLE"];
const AGENTS = ["vstack-explorer", "vstack-worker", "vstack-verifier", "vstack-comment-critic", "vstack-diagram-drawer", "vstack-merger",
  "vstack-scout", "vstack-wt-investigator", "architectural-modeler", "seance", "task", "explore", "plan", "reviewer"];

let seeded = false, prompted = false, completed = false;
let rpcExit: number | null = null, issue: string | null = null, sessionFile: string | undefined;
let fixture: string | undefined;
try {
  const witnesses = join(evidence, "witnesses");
  const flowHome = join(evidence, "flow-home");
  const fx = JSON.parse(command("fixture.json", ["bun", helper, "seed", checkout, caseDir, label!, witnesses, flowHome]).stdout);
  fixture = fx.fixture as string;
  seeded = true;
  const overlay = JSON.parse(readFileSync(fx.overlay, "utf8"));
  const pinned = `${model}:${thinking}`;
  json("omp-config.json", {
    ...overlay,
    task: { isolation: { enabled: true }, agentModelOverrides: Object.fromEntries(AGENTS.map(a => [a, pinned])) },
    isolation: { backend: "auto" },
    worktree: { base: join(run, "data", `wt-${label}`) },
    advisor: { enabled: false },
    modelRoles: Object.fromEntries(ROLES.map(role => [role, pinned])),
    retry: { modelFallback: false, fallbackChains: Object.fromEntries(ROLES.map(role => [role, []])) },
    providers: { cacheWarming: "off", openaiExternalWebAccess: false },
  });
  command("shared-before.json", ["bun", helper, "snapshot", fixture]);
  command("ovnfs-before.json", ["ovnfs", "--json", "ls"], checkout, true);
  for (const id of ["code-review", "blast-radius", "vstack-fan-out", "flow-page", "vstack-tmp"]) {
    const output = command(`discovery-${id}.txt`, ["omp", "read", `skill://${id}`], fixture).stdout;
    const path = output.match(/\[Skill file: ([^\]\n]+)\]/)?.[1];
    if (!path || realpathSync(path) !== join(plugin, "skills", id, "SKILL.md")) throw new Error(`Unpinned discovery: ${id}`);
  }
  const wrong = command("discovery-wrong-target.txt", ["omp", "read", "skill://vstack-readiness-wrong-target"], fixture, true);
  if (wrong.exit === 0 && !/not found|unknown|no skill/i.test(wrong.stdout)) throw new Error("Wrong-target discovery did not refuse");

  const argv = ["omp", "--cwd", fixture, "--mode", "rpc", "--offline", "--no-judge", "--no-spotlight", "--no-title",
    "--only-mcp", "none-code-review-pr", "--tools", "read,bash,edit,eval,glob,grep,task,wait,todo,write,inject_addons,inject_principles",
    "--no-rules", "--no-context-files", "--config", config,
    "--model", model!, "--thinking", thinking!, "--session-dir", sessions, "--max-time", "14m"];
  json("launch.json", { argv, cwd: fixture, env: isolated, model, thinking, deadline_ms: DEADLINE_MS });
  out("rpc.jsonl", "");
  out("rpc-requests.jsonl", "");
  const child = Bun.spawn(argv, { cwd: fixture, env, stdin: "pipe", stdout: "pipe", stderr: Bun.file(join(evidence, "rpc.stderr")) });
  const deadline = started + DEADLINE_MS - 20_000;
  const responses = new Map<string, Frame>(), prompts = new Map<string, Frame>();
  let ready = false, settled = false;
  let available: Array<{ name: string; source: string }> | undefined;
  let blocked: string | undefined;
  const reader = readFrames(child.stdout, frame => {
    switch (frame.type) {
      case "ready": ready = true; break;
      case "response": responses.set(frame.id, frame); break;
      case "prompt_result": prompts.set(frame.id, frame); break;
      case "available_commands_update": available = frame.commands; break;
      case "session_settled": settled = true; break;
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
      if (performance.now() > deadline) throw new Error(`Case deadline while waiting for ${name}`);
      await delay(50);
    }
  }
  async function request(id: string, type: string, extraFields: object = {}) {
    if (blocked) throw new Error(blocked);
    const line = JSON.stringify({ id, type, ...extraFields });
    append("rpc-requests.jsonl", line);
    child.stdin.write(line + "\n");
    child.stdin.flush();
    const response = await until(() => responses.get(id), id);
    responses.delete(id);
    if (!response.success || response.command !== type) throw new Error(`${id} did not return a successful ${type} response`);
    return response.data ?? {};
  }
  try {
    await until(() => ready, "ready");
    await request("protocol", "negotiate_protocol", { protocolVersion: 2 });
    const state = await request("before", "get_state");
    json("before-state.json", state);
    const discovered = await until(() => available, "available_commands_update");
    json("available-commands.json", discovered);
    const skill = label === "standalone" ? "blast-radius" : "code-review";
    if (!discovered.some(c => c.name.replace(/^skill:/, "") === skill)) throw new Error(`Native ${skill} command not discovered`);
    if (`${state.model?.provider}/${state.model?.id}` !== model || state.thinkingLevel !== thinking) throw new Error("Effective model or thinking level did not match approval");
    sessionFile = state.sessionFile;
    if (typeof sessionFile !== "string" || dirname(sessionFile) !== sessions) throw new Error("Session store is not owned by this case");
    const tools = (state.dumpTools ?? []).map((tool: { name: string }) => tool.name);
    json("tools.json", tools);
    if (tools.includes("web_search") || JSON.stringify(state).includes("mcp__")) throw new Error("A web or MCP tool is loaded; the case allows neither");
    await request("subscribe", "set_subagent_subscription", { level: "events" });
    prompted = true;
    settled = false;
    const accepted = await request("review", "prompt", { message: fx.prompt });
    if (accepted.agentInvoked === false) throw new Error("review did not invoke the agent");
    const end = await until(() => prompts.get("review"), "review prompt_result");
    json("review-result.json", end);
    if (end.status !== "completed") throw new Error(`review did not complete; see review-result.json`);
    if (!end.sessionSettled) await until(() => settled, "session_settled");
    json("final-text.json", await request("final-text", "get_last_assistant_text"));
    json("after-agents.json", await request("after-agents", "get_subagents"));
    json("after-state.json", await request("after", "get_state"));
    completed = true;
  } finally {
    if (child.exitCode === null) child.stdin.end();
    const exitedWithin = (ms: number) => Promise.race([child.exited.then(() => true), delay(ms, false, { ref: false })]);
    if (!await exitedWithin(5000)) {
      child.kill("SIGTERM");
      if (!await exitedWithin(3000)) child.kill("SIGKILL");
    }
    rpcExit = await child.exited;
    await reader;
  }
  if (blocked) throw new Error(blocked);
} catch (error) {
  issue = String(error);
} finally {
  const seconds = Math.round((performance.now() - started) / 1000);
  try {
    if (fixture) {
      command("shared-after.json", ["bun", helper, "snapshot", fixture]);
      command("ovnfs-after.json", ["ovnfs", "--json", "ls"], checkout, true);
      cpSync(join(caseDir, "fixture.json"), join(evidence, "fixture.json"));
      const commonDir = realpathSync(Bun.spawnSync(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: fixture }).stdout.toString().trim());
      const key = `${basename(dirname(commonDir))}-${createHash("sha256").update(commonDir).digest("hex").slice(0, 6)}`;
      const sessionId = sessionFile ? basename(sessionFile).replace(/\.jsonl$/, "").split("_").pop() : undefined;
      const scratch = join(process.env.HOME ?? "", ".vstack", "tmp", key);
      if (sessionId && existsSync(scratch)) {
        for (const kind of readdirSync(scratch)) {
          const folder = join(scratch, kind, sessionId);
          if (existsSync(folder)) cpSync(folder, join(evidence, "scratch", kind), { recursive: true });
        }
      }
      json("scratch-source.json", { scratch, sessionId });
    }
  } catch (error) {
    issue = [issue, String(error)].filter(Boolean).join("; ");
  }
  let pass: boolean | null = null;
  try { if (seeded && existsSync(join(evidence, "shared-after.json"))) pass = audit(evidence).pass; } catch (error) { issue = [issue, `audit: ${error}`].filter(Boolean).join("; "); }
  const summary = { label, seeded, prompted, completed, rpcExit, seconds, audit_pass: pass, issue };
  json("summary.json", summary);
  console.log(JSON.stringify(summary));
  process.exitCode = issue || pass !== true ? 2 : 0;
}
