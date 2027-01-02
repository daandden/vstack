import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

type Session = { id: string; cwd?: string; parentSession?: string };
type Call = { path: string; name: string; arguments: string };

function transcript(path: string) {
  let session: Session | undefined;
  const models = new Set<string>();
  const calls: Call[] = [];
  for (const [index, line] of readFileSync(path, "utf8").split("\n").entries()) {
    if (!line) continue;
    let record;
    try { record = JSON.parse(line); }
    catch { throw new Error(`${path}:${index + 1}: malformed JSON record`); }
    if (typeof record?.type !== "string") throw new Error(`${path}:${index + 1}: malformed record`);
    if (record.type === "session") session = record;
    const message = record.message;
    if (message?.role !== "assistant") continue;
    if (message.model) models.add(`${message.provider}/${message.model}`);
    if (!Array.isArray(message.content)) continue;
    for (const item of message.content) {
      if (item?.type === "toolCall") calls.push({ path, name: item.name, arguments: JSON.stringify(item.arguments ?? {}) });
    }
  }
  return { path, session, models: [...models], calls };
}

export function transcripts(dir: string) {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(".jsonl")).map(entry => join(entry.parentPath, entry.name)).sort();
  const sessions = files.map(transcript);
  if (!sessions.some(file => file.session)) throw new Error(`no transcripts in ${dir}`);
  return sessions;
}

function processCheck(call: Call) {
  if (/worker-clone\.ts\W+processes\b/.test(call.arguments)) return true;
  if (call.name !== "bash" || !call.arguments.includes("worker-clone.ts")) return false;
  const { command } = JSON.parse(call.arguments);
  return /\b(\w+)=[^;\n]*worker-clone\.ts[^;\n]*[;\n][\s\S]*?\bbun\s+"?\$\{?\1\}?"?\s+processes\b/.test(command);
}

export function removedStepCalls(sessions: ReturnType<typeof transcripts>, expected: string[] = []) {
  // omp names each child transcript after its agent id.
  const workers = new Set(sessions.flatMap(({ path, session }) => session ? [basename(path, ".jsonl")] : []));
  for (const id of expected) if (!workers.has(id)) throw new Error(`missing worker transcript: ${id}`);
  const removed: Call[] = [], unresolved: Call[] = [];
  for (const { calls } of sessions) {
    for (const call of calls) {
      if (!call.arguments.includes("proc://") && !call.arguments.includes("worker-clone.ts")) continue;
      const named = [...call.arguments.matchAll(/proc:\/\/([^"'`\\\s/]+)\/kill/g)].some(([, id]) => workers.has(id!));
      if (named || processCheck(call)) removed.push(call);
      if (call.name === "eval" && /proc:\/\/(?:\\?["'`]|\$\{)/.test(call.arguments) && call.arguments.includes("/kill")) unresolved.push(call);
    }
  }
  return { removed, unresolved };
}

if (import.meta.main) {
  try {
    const [dir, ...expected] = Bun.argv.slice(2);
    if (!dir) throw new Error("usage: bun release-calls.ts <session directory> [worker-id ...]");
    const report = removedStepCalls(transcripts(dir), expected);
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.removed.length ? 1 : report.unresolved.length ? 3 : 0;
  } catch (error) {
    console.error(String(error));
    process.exitCode = 2;
  }
}
