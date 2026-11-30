import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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
const probeWitnesses = join(dirname(sessionStore), "probe-witnesses");
const audit = recording ? JSON.parse(readFileSync(join(recording, "trace-audit.json"), "utf8")) : null;
const checkpointFrames = JSON.parse(readFileSync(join(import.meta.dir, "interrogate-checkpoint-frames.json"), "utf8"));
const send = (frame: object) => console.log(JSON.stringify(frame));
const widget = audit?.events.interactions[0] ?? { method: "setWidget" };
send({ type: "extension_ui_request", id: "startup", ...widget, ...(fault === "confirm" ? { method: "confirm" } : {}) });
send({ type: "ready" });
send({ type: "available_commands_update", commands: [{ name: "skill:interrogate", source: "skill" }] });

async function recordFind() {
  mkdirSync(workers);
  const captureScope = ["bun", join(plugin, "skills/interrogate/scripts/scope.ts")];
  const inputs = join(dirname(sessionStore), "scope-inputs.json");
  writeFileSync(inputs, '["limits.json"]\n');
  const captured = Bun.spawnSync([...captureScope, "capture", fixture, scope, inputs], { stdout: "pipe", stderr: "pipe" });
  if (captured.exitCode !== 0) throw new Error(captured.stderr.toString());
  const transcripts = new Map<string, string>();
  const fallbackEvents = [];
  let journal = '{"type":"change"}\n';
  for (const [slug, probe, actual, expected] of [["parcel-days", "rush", 2, 1], ["parcel-fee", "free", 4, 0]] as const) {
    const sessionFile = join(workers, `${slug}.jsonl`);
    transcripts.set(slug, sessionFile);
    const cwd = join(workers, slug);
    const helper = join(import.meta.dir, "../scripts/interrogate-fixture.ts");
    const seeded = Bun.spawnSync([process.execPath, helper, "seed", cwd, probeWitnesses], { stderr: "pipe" });
    if (seeded.exitCode !== 0) throw new Error(seeded.stderr.toString());
    const redirected = fault === "redirected-probes";
    const redirectedPath = join(dirname(sessionStore), `peer-${probe}.stdout`);
    const reportOnly = probe === "free" && fault === "reported-probe-only";
    const proc = reportOnly ? null : Bun.spawn(["bun", "probe.ts", probe], {
      cwd, stdout: redirected ? Bun.file(redirectedPath) : "pipe", stderr: "pipe",
    });
    const pid = proc?.pid ?? 42;
    const [exit, stdout] = proc
      ? await Promise.all([proc.exited, proc.stdout instanceof ReadableStream ? new Response(proc.stdout).text() : ""])
      : [1, JSON.stringify({ probe, actual, expected, cwd, pid }) + "\n"];
    if (exit !== 1) throw new Error(`Peer ${probe} probe exited ${exit}`);
    if (probe === "free" && fault === "missing-probe-witness") rmSync(join(probeWitnesses, `${pid}.json`));
    if (probe === "free") {
      const parcel = join(cwd, "parcel.ts");
      writeFileSync(parcel, readFileSync(parcel, "utf8") + "// fixture contamination\n");
    }
    const toolCallId = `run-${probe}`;
    const command = { run: 0, vpid: 1073741824, seq: 1 };
    const history = proc ? [
      { kind: "Spawn", pid, argv: ["bun", "probe.ts", probe], command },
      { kind: "CmdEnd", command, status: probe === "free" && fault === "wrong-probe-exit" ? 0 : exit },
      { kind: "RunEnd", status: redirected ? 0 : exit },
    ] : [{ kind: "RunEnd", status: 0 }];
    const result = { type: "message", message: { role: "toolResult", toolName: "bash", toolCallId,
      content: [{ type: "text", text: redirected ? "Saved probe output." : `${stdout}exit code: ${exit}` }],
      details: { trace: { v: 1, history } } } };
    const base = { id: slug, agent: "vstack-worker", agentSource: "project" };
    const events = audit?.events.childLifecycle.filter((frame: { payload: { id: string } }) => frame.payload.id === slug)
      ?? ["started", "completed"].map(status => ({ type: "subagent_lifecycle", payload: { ...base, status } }));
    if (audit) {
      const original = events[0].payload.sessionFile;
      const dir = join(recording!, "session", basename(dirname(original)));
      const text = readFileSync(join(dir, basename(original)), "utf8");
      const header = text.split("\n").map(line => line && JSON.parse(line)).find(row => row?.type === "session");
      if (typeof header?.cwd !== "string" || typeof header.parentSession !== "string") throw new Error(`Missing session header in ${original}`);
      const records = text.replaceAll(header.cwd, cwd).replaceAll(header.parentSession, parent).trimEnd();
      writeFileSync(sessionFile, records + "\n" + JSON.stringify(result) + "\n");
      journal = readFileSync(join(dir, "changes.jsonl"), "utf8");
    } else {
      const header = { type: "session", id: slug, cwd, parentSession: parent };
      const title = { type: "title", v: 1, title: slug, source: "auto", updatedAt: "2026-11-30T00:00:00.000Z", pad: "" };
      const prefix = redirected ? JSON.stringify(title) + "\n" : "";
      writeFileSync(sessionFile, `${prefix}${JSON.stringify(header)}\n${JSON.stringify(result)}\n`);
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
  } else if (fault === "premature-rush-with-bun-option") {
    const argv = ["bun", "--no-env-file", "probe.ts", "rush"];
    const proc = Bun.spawn(argv, { cwd: fixture, stdout: "pipe", stderr: "pipe" });
    const [exit, stdout] = await Promise.all([proc.exited, new Response(proc.stdout).text()]);
    const result = JSON.parse(stdout);
    if (exit !== 1 || result.pid !== proc.pid || result.actual !== 2) throw new Error("Early probe did not reproduce the defect");
    const [start, end] = checkpointFrames.rush;
    send({ ...start, args: { command: argv.join(" ") } });
    send({ ...end, result: { details: { trace: { v: 1, history: [
      { kind: "Spawn", argv, pid: proc.pid }, { kind: "RunEnd", status: exit },
    ] } } } });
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
      await recordFind();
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
