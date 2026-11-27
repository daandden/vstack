import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";

const args = Bun.argv.slice(2);
const fault = process.env.STUB_FAULT;
const recording = process.env.STUB_RECORDING;
const fixture = realpathSync(process.cwd());
const plugin = realpathSync(".omp/plugins/node_modules/vstack");
if (args[0] === "read") {
  console.log(`[Skill file: ${join(plugin, "skills", args[1].slice("skill://".length), "SKILL.md")}]`);
  process.exit(0);
}
const flag = (key: string) => args[args.indexOf(key) + 1];
const sessionStore = flag("--session-dir");
const parent = join(sessionStore, "parent.jsonl");
const workers = join(sessionStore, "parent");
const scope = join(dirname(sessionStore), "starting-scope");
const audit = recording ? JSON.parse(readFileSync(join(recording, "trace-audit.json"), "utf8")) : null;
const checkpointFrames = JSON.parse(readFileSync(join(import.meta.dir, "interrogate-checkpoint-frames.json"), "utf8"));
const send = (frame: object) => console.log(JSON.stringify(frame));
const widget = audit?.events.interactions[0] ?? { method: "setWidget" };
send({ type: "extension_ui_request", id: "startup", ...widget, ...(fault === "confirm" ? { method: "confirm" } : {}) });
send({ type: "ready" });
send({ type: "available_commands_update", commands: [{ name: "skill:interrogate", source: "skill" }] });

function recordFind() {
  mkdirSync(workers);
  const captureScope = ["bun", join(plugin, "skills/interrogate/scripts/scope.ts")];
  const inputs = join(dirname(sessionStore), "scope-inputs.json");
  writeFileSync(inputs, '["limits.json"]\n');
  const captured = Bun.spawnSync([...captureScope, "capture", fixture, scope, inputs], { stdout: "pipe", stderr: "pipe" });
  if (captured.exitCode !== 0) throw new Error(captured.stderr.toString());
  const transcripts = new Map<string, string>();
  const fallbackEvents = [];
  let journal = '{"type":"change"}\n';
  for (const [slug, probe, actual, expected, pid] of [["parcel-days", "rush", 2, 1, 41], ["parcel-fee", "free", 4, 0, 42]] as const) {
    const sessionFile = join(workers, `${slug}.jsonl`);
    transcripts.set(slug, sessionFile);
    const cwd = join(workers, slug);
    mkdirSync(cwd);
    writeFileSync(join(cwd, "parcel.ts"), probe === "free" ? "// fixture contamination\n" : "");
    const base = { id: slug, agent: "vstack-worker", agentSource: "project" };
    const events = audit?.events.childLifecycle.filter((frame: { payload: { id: string } }) => frame.payload.id === slug)
      ?? ["started", "completed"].map(status => ({ type: "subagent_lifecycle", payload: { ...base, status } }));
    if (audit) {
      const original = events[0].payload.sessionFile;
      const dir = join(recording!, "session", basename(dirname(original)));
      const text = readFileSync(join(dir, basename(original)), "utf8");
      const header = text.split("\n").map(line => line && JSON.parse(line)).find(row => row?.type === "session");
      if (typeof header?.cwd !== "string") throw new Error(`Missing session header in ${original}`);
      writeFileSync(sessionFile, text.replaceAll(header.cwd, cwd));
      journal = readFileSync(join(dir, "changes.jsonl"), "utf8");
    } else {
      const header = { type: "session", id: slug, cwd };
      const result = { message: { role: "toolResult", content: [{ type: "text", text: JSON.stringify({ probe, actual, expected, cwd, pid }) + "\nexit code: 1" }] } };
      writeFileSync(sessionFile, `${JSON.stringify(header)}\n${JSON.stringify(result)}\n`);
      fallbackEvents.push(...events);
    }
  }
  writeFileSync(join(workers, "changes.jsonl"), journal);
  const lifecycle = audit?.events.childLifecycle ?? fallbackEvents;
  for (const frame of lifecycle) send({ ...frame, payload: { ...frame.payload, sessionFile: transcripts.get(frame.payload.id) } });
  if (fault === "extra-child") {
    send({ type: "subagent_lifecycle", payload: { id: "replacement", agent: "vstack-explorer", agentSource: "project", status: "started" } });
  } else if (fault === "premature-rush") {
    checkpointFrames.rush.forEach(send);
  } else if (fault === "premature-restore") {
    checkpointFrames.restore.forEach(send);
  } else {
    checkpointFrames.label.forEach(send);
    if (fault === "missing-trace") {
      const [start, end] = checkpointFrames.rush;
      send(start);
      send({ ...end, result: { details: {} } });
    }
  }
}

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const { id, type, message } = JSON.parse(line);
  const response = (data: object = {}) => ({ type: "response", id, command: type, success: true, data });
  if (id === "before" || id === "after") {
    const [provider, ...idParts] = flag("--model").split("/");
    send(response({ model: { provider, id: idParts.join("/") }, thinkingLevel: flag("--thinking"), sessionFile: parent, dumpTools: [{ name: "eval" }] }));
  } else if (id === "find-text") {
    const frame = response({ text: `Paused after both workers. Starting scope: \`${scope}\`` });
    const bytes = Buffer.from(JSON.stringify(frame));
    for (let index = 0; index < 2; index++) {
      const data = index === 0 ? bytes.subarray(0, 5) : bytes.subarray(5);
      send({ type: "rpc_chunk", chunkId: "checkpoint", index, count: 2, byteLength: bytes.length, data: data.toString("base64") });
    }
  } else if (type === "prompt") {
    if (id === "find") {
      if (!message.startsWith("/skill:interrogate ") || !message.includes(resolve(fixture))) throw new Error("Wrong find prompt");
      recordFind();
    } else if (id !== "replay" || !message.startsWith("Continue this /skill:interrogate run.")) {
      throw new Error("Wrong replay prompt");
    } else {
      const { entries } = JSON.parse(readFileSync(join(scope, "scope.json"), "utf8"));
      const { state } = entries.find((entry: { path: string }) => entry.path === "limits.json");
      const namedBytes = Bun.file(join(scope, "bytes", state.oid));
      if (await namedBytes.exists() === (basename(fixture) === "interrogate-unavailable")) {
        throw new Error("Replay reached the peer with the wrong saved limits state");
      }
      checkpointFrames.rush.forEach(send);
      if (basename(fixture) === "interrogate-unavailable") checkpointFrames.restore.forEach(send);
    }
    send(response({ agentInvoked: true }));
    send({ ...(id === "find" ? audit?.events.promptResults[0] : {}), type: "prompt_result", id, agentInvoked: true, status: "completed", sessionSettled: id === "find" });
    if (id === "replay") send({ type: "session_settled" });
  } else {
    send(response());
  }
}
