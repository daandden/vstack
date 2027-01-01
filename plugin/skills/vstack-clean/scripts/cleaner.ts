import { runIsOpen } from "./owner.ts";
import type { Confirmed, Result, Run, RunRecord } from "./record.ts";
import { conditions } from "./scope.ts";

type Report<Item> = { phase: "scan"; done: number; total: number } | { phase: "checkout"; stage: string } | { phase: "result"; outcome: string; item: Item };

/** Both cleaners exit with 2 when they refuse a request, before they touch anything. */
class Refused extends Error {}

export async function runCleaner<Output, Item = never>(
  run: Run, script: string, args: string[], onReport: (report: Report<Item>) => void | Promise<boolean> = () => {},
): Promise<Output> {
  const child = Bun.spawn([process.execPath, script, ...args], {
    cwd: run.home, env: conditions(run), stdin: "pipe", stdout: "pipe", stderr: "pipe",
  });
  const said: string[] = [];
  const reports = (async () => {
    let rest = "";
    const decoder = new TextDecoder();
    for await (const chunk of child.stderr) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('{"phase":')) { said.push(line); continue; }
        const report = JSON.parse(line) as Report<Item>;
        const goOn = await onReport(report);
        if (report.phase !== "result") continue;
        if (goOn === false) { child.stdin.end(); continue; }
        child.stdin.write("\n");
        child.stdin.flush();
      }
    }
    if (rest) said.push(rest);
  })();
  const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited, reports]);
  if (code !== 0) throw new (code === 2 ? Refused : Error)(said.join("\n").trim() || `the cleaner stopped (${child.signalCode ?? `exit ${code}`})`);
  return JSON.parse(stdout) as Output;
}

export async function deleteRows<Output, Item>(
  record: RunRecord, run: Run, rows: Confirmed[], script: string, args: string[],
  read: (outcome: string, item: Item) => { key: string; result: Result | "removed" },
): Promise<Output | undefined> {
  if (!rows.length) return;
  const waiting = new Map(rows.map(row => [row.key, row.id]));
  let stopped = false;
  const settle = (key: string, result: Result | "removed") => {
    const id = waiting.get(key);
    if (id === undefined) return;
    waiting.delete(key);
    if (result === "removed") record.rowRemoved(id);
    else record.rowSettled(id, result);
  };
  const startNext = async () => {
    const [next] = waiting;
    if (!next) return true;
    try {
      stopped = !await runIsOpen(record, run);
    } catch (error) {
      stopped = true;
      settle(next[0], { state: "failed", reason: (error as Error).message });
    }
    if (!stopped) record.rowStarted(next[1]);
    return !stopped;
  };
  let output: Output | undefined;
  try {
    if (await startNext()) {
      output = await runCleaner<Output, Item>(run, script, args, async report => {
        if (report.phase !== "result") return true;
        const { key, result } = read(report.outcome, report.item);
        settle(key, result);
        return startNext();
      });
      for (const key of [...waiting.keys()]) settle(key, { state: "unknown", reason: "The cleaner reported no result for it." });
    }
  } catch (error) {
    const [current] = waiting.keys();
    if (current !== undefined && !stopped) settle(current, { state: error instanceof Refused ? "failed" : "unknown", reason: (error as Error).message });
  }
  record.reopen([...waiting.values()]);
  return output;
}
