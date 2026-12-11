import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { cases, type Case } from "./wayfinder-landing-fixture.ts";

const [checkoutArg, runArg, label, model, thinking, ...extra] = Bun.argv.slice(2);
if (!checkoutArg || !runArg || !cases.includes(label as Case) || !model?.includes("/") || !thinking || extra.length) {
  throw new Error(`usage: bun wayfinder-landing-drive.ts <checkout> <verify run> <${cases.join("|")}> <provider/model> <thinking>`);
}
const checkout = realpathSync(checkoutArg);
const run = realpathSync(runArg);
const plugin = join(checkout, "plugin");
const root = join(run, "data", `wayfinder-landing-${label}`);
const evidence = join(run, `wayfinder-landing-${label}`);
const sessions = join(evidence, "session");
const config = join(evidence, "omp-config.json");
const limitSeconds = 900;
mkdirSync(evidence);
mkdirSync(sessions);
mkdirSync(dirname(root), { recursive: true });
const out = (name: string, text: string) => writeFileSync(join(evidence, name), text);
const json = (name: string, data: unknown) => out(name, JSON.stringify(data, null, 2) + "\n");
const append = (name: string, text: string) => appendFileSync(join(evidence, name), text + "\n");
const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(PI_|OMP_|GIT_)/.test(key)));
const isolated = { PI_CONFIG_FILES: config, VSTACK_FLOW_HOST: "off", GIT_OPTIONAL_LOCKS: "0" };
const env = { ...inherited, ...isolated };
const helper = join(import.meta.dir, "wayfinder-landing-fixture.ts");

function command(name: string, argv: string[], cwd = checkout, allowed = [0]) {
  const result = Bun.spawnSync(argv, { cwd, env, stdout: "pipe", stderr: "pipe" });
  append("commands.jsonl", JSON.stringify({ name, argv, cwd, exit: result.exitCode }));
  const stdout = result.stdout.toString();
  out(name, stdout);
  out(name + ".stderr", result.stderr.toString());
  if (!allowed.includes(result.exitCode)) throw new Error(`${name} exited ${result.exitCode}; see ${name}.stderr`);
  return stdout;
}

type Frame = { type: string; [key: string]: any };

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
        accept(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
      }
    }
  }
  if (pending + decoder.decode() || chunk) throw new Error("Incomplete RPC frame at EOF");
}
const presentation = new Set(["setWidget", "notify", "setStatus", "setTitle"]);

let seeded = false, prompted = false, completed = false, audited: boolean | null = null;
let rpcExit: number | null = null, issue: string | null = null, elapsed: number | null = null;
let repo = "";
try {
  const seed = JSON.parse(command("seed.json", ["bun", helper, "seed", root, label]));
  repo = seed.repo;
  command("isolation.json", ["bun", join(import.meta.dir, "clean-adr-isolation.ts"), checkout, repo, join(evidence, "isolation")]);
  const overlay = JSON.parse(readFileSync(join(evidence, "isolation/isolate.json"), "utf8"));
  const pinned = `${model}:${thinking}`;
  const roles = ["default", "slow", "vision", "tiny", "task", "smol", "advisor", "commit", "ALT", "FABLE"];
  const agents = readdirSync(join(plugin, "agents")).filter(name => name.endsWith(".md")).map(name => name.slice(0, -3));
  json("omp-config.json", {
    ...overlay,
    modelRoles: Object.fromEntries(roles.map(role => [role, pinned])),
    task: { isolation: { enabled: true }, agentModelOverrides: Object.fromEntries(agents.map(agent => [agent, pinned])) },
    isolation: { backend: "auto" },
    worktree: { base: join(run, "data", `wt-wayfinder-${label}`) },
    advisor: { enabled: false },
    providers: { cacheWarming: "off" },
  });
  command("shared-before.json", ["bun", helper, "witness", repo]);
  seeded = true;
  for (const id of ["wayfinder", "research", "flow-page", "vstack-fan-out", "vstack-tmp", "setup-vstack"]) {
    const output = command(`discovery-${id}.txt`, ["omp", "read", `skill://${id}`], repo);
    const path = output.match(/\[Skill file: ([^\]\n]+)\]/)?.[1];
    if (!path || realpathSync(path) !== join(plugin, "skills", id, "SKILL.md")) throw new Error(`Unpinned discovery: ${id}`);
  }
  const argv = ["omp", "--cwd", repo, "--mode", "rpc", "--offline", "--only-mcp=wayfinder-landing-none", "--no-rules", "--no-context-files",
    "--config", config, "--model", model, "--thinking", thinking, "--session-dir", sessions, "--max-time", String(limitSeconds - 15)];
  json("launch.json", { argv, cwd: repo, env: isolated, limitSeconds });
  out("rpc.jsonl", "");
  out("rpc-requests.jsonl", "");
  const started = performance.now();
  const deadline = started + limitSeconds * 1000;
  const child = Bun.spawn(argv, { cwd: repo, env, stdin: "pipe", stdout: "pipe", stderr: Bun.file(join(evidence, "rpc.stderr")) });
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
      if (performance.now() > deadline) throw new Error(`${limitSeconds}-second deadline while waiting for ${name}`);
      await delay(50);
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

  try {
    await until(() => ready, "ready");
    await request("protocol", "negotiate_protocol", { protocolVersion: 2 });
    const state = await request("before", "get_state");
    json("before-state.json", state);
    const discovered = await until(() => available, "available_commands_update");
    json("available-commands.json", discovered);
    const selected = discovered.filter(c => /^(?:skill:)?wayfinder$/i.test(c.name));
    if (selected.length !== 1 || selected[0].source !== "skill") throw new Error("Unexpected native wayfinder discovery");
    if (`${state.model?.provider}/${state.model?.id}` !== model || state.thinkingLevel !== thinking) throw new Error("Effective model or thinking level did not match approval");
    const sessionFile = state.sessionFile;
    if (typeof sessionFile !== "string" || dirname(sessionFile) !== sessions || !sessionFile.endsWith(".jsonl")) throw new Error("Session store is not owned by this fixture");
    const tools: string[] = (state.dumpTools ?? []).map((tool: { name: string }) => tool.name);
    if (!tools.includes("eval")) throw new Error("Native eval tool is unavailable");
    if (tools.some(name => name.startsWith("mcp__"))) throw new Error("An MCP tool is loaded; the drive allows only the approved model route");
    await request("subscribe", "set_subagent_subscription", { level: "events" });
    const message = `/skill:wayfinder Work through the map at \`${seed.map}\` and take its ticket \`01-vendor-rate-limit\`. For Flow commands use your own session and agent identity with \`--home "${join(evidence, "flow-home")}"\`. Before ending this turn, finish the ticket's Stage and account for every child you started under the worker lifecycle. End with a report of the findings path, the research branch and its commit, the push outcome, the paths where the findings and any landing commit were preserved, the ticket state, and each child's lifecycle outcome.`;
    settled = false;
    const accepted = await request("land", "prompt", { message });
    prompted = true;
    if (accepted.agentInvoked === false) throw new Error("land did not invoke the agent");
    const end = await until(() => prompts.get("land"), "land prompt_result");
    json("land-result.json", end);
    if (end.status !== "completed" || end.agentInvoked !== true) throw new Error("land did not complete; see land-result.json");
    if (!end.sessionSettled) await until(() => settled, "land session_settled");
    completed = true;
    json("land-text.json", await request("land-text", "get_last_assistant_text"));
    json("after-agents.json", await request("after-agents", "get_subagents"));
    json("after-state.json", await request("after", "get_state"));
  } finally {
    if (child.exitCode === null) child.stdin.end();
    const exitedWithin = (ms: number) => Promise.race([child.exited.then(() => true), delay(ms, false, { ref: false })]);
    if (!await exitedWithin(3000)) {
      child.kill("SIGTERM");
      if (!await exitedWithin(2000)) child.kill("SIGKILL");
    }
    rpcExit = await child.exited;
    elapsed = Math.round((performance.now() - started) / 1000);
    await reader;
  }
  if (blocked) throw new Error(blocked);
  if (rpcExit !== 0) throw new Error(`omp exited ${rpcExit}`);
} catch (error) {
  issue = String(error);
} finally {
  try {
    if (seeded) {
      command("shared-after.json", ["bun", helper, "witness", repo]);
      const project = Bun.spawnSync(["bun", join(plugin, "skills", "vstack-tmp", "scripts", "path.ts")], { cwd: repo, env, stdout: "pipe", stderr: "pipe" })
        .stdout.toString().trim();
      if (!project.startsWith("/")) throw new Error("Could not resolve the fixture Scratch project directory");
      const scratch = join(project, "wayfinder");
      json("scratch.json", { project, scratch });
      if (existsSync(scratch)) cpSync(scratch, join(evidence, "scratch-wayfinder"), { recursive: true });
      cpSync(join(root, "tracker"), join(evidence, "tracker-after"), { recursive: true });
      cpSync(join(root, "hooks.jsonl"), join(evidence, "hooks.jsonl"));
      command("research-refs.txt", ["git", "for-each-ref", "--format=%(refname) %(objectname)", "refs/heads/research/", "refs/remotes/"], repo);
      command("remotes.txt", ["git", "remote", "-v"], repo);
      const result = command("audit.json", ["bun", helper, "audit", join(evidence, "seed.json"), join(evidence, "shared-before.json"),
        join(evidence, "shared-after.json"), scratch, sessions], checkout, [0, 1]);
      audited = JSON.parse(result).pass;
    }
  } catch (error) {
    issue = [issue, String(error)].filter(Boolean).join("; ");
  }
  const summary = { case: label, seeded, prompted, completed, rpcExit, elapsedSeconds: elapsed, audit: audited, issue };
  json("summary.json", summary);
  console.log(JSON.stringify(summary));
  process.exitCode = !issue && audited ? 0 : 2;
}
