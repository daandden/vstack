import { join } from "node:path";
import { ownerIsOpen } from "./owner.ts";
import type { Confirmed, Failure, Kept, Offer, Result, Run, RunRecord } from "./record.ts";

const CLEAN = join(import.meta.dir, "..", "..", "vstack-tmp", "scripts", "clean.ts");
const KIND = "old-file";

type Key = { repo_key: string; kind: string; name: string };
type Listing = {
  rows: (Key & { label: string; age_seconds: number; size: number; snapshot: string })[];
  kept_by_reason: { reason: string; count: number; size: number }[];
  withheld: { reason: string; count: number }[];
};
type Item = Key & { reason?: string; freed?: number; failed_entries?: Failure[] };
type Report = { phase: "scan"; done: number; total: number } | { phase: "result"; outcome: "deleted" | "skipped" | "partial"; item: Item };

const keyOf = ({ repo_key, kind, name }: Key) => JSON.stringify([repo_key, kind, name]);
/** The cleaner labels a session without a title with the start of its id. */
const nameOf = (row: Listing["rows"][number]) => row.kind === "session" && row.name.startsWith(row.label) ? `Session ${row.label}` : row.label;

/**
 * Runs the old-file cleaner under the scan's conditions. `onReport` finishes before the cleaner continues past a
 * result. If it returns false, the cleaner stops there.
 */
async function clean<T>(run: Run, args: string[], onReport: (report: Report) => void | Promise<boolean>): Promise<T> {
  const child = Bun.spawn([
    process.execPath, CLEAN, "--home", run.home, "--omp-home", run.ompHome, "--witness", run.session, "--older-than", run.age, ...args,
  ], { cwd: run.home, env: { ...process.env, HOME: run.home, PATH: run.path }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const said: string[] = [];
  const reports = (async () => {
    let rest = "";
    const decoder = new TextDecoder();
    for await (const chunk of child.stderr) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('{"phase":')) { said.push(line); continue; }
        const report = JSON.parse(line) as Report;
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
  if (code !== 0) throw new Error(said.join("\n").trim() || `the old-file cleaner stopped (${child.signalCode ?? `exit ${code}`})`);
  return JSON.parse(stdout) as T;
}

export async function scanOldFiles(record: RunRecord, run: Run) {
  try {
    const listing = await clean<Listing>(run, ["--progress"], report => {
      if (report.phase === "scan") record.scanProgress(run.id, KIND, report.done, report.total);
    });
    const offers = listing.rows.map((row): Offer => ({
      key: keyOf(row), proof: row.snapshot, name: nameOf(row), project: row.repo_key, ageSeconds: row.age_seconds, size: row.size,
    }));
    const kept = [
      ...listing.kept_by_reason.map((group): Kept => ({ state: "kept", ...group })),
      ...listing.withheld.map((group): Kept => ({ state: "withheld", size: 0, ...group })),
    ];
    record.scanDone(run.id, KIND, offers, kept);
  } catch (error) {
    record.scanFailed(run.id, KIND, (error as Error).message);
  }
}

/**
 * Deletes the rows in order. The cleaner rechecks each one, and it starts a row only after the result before it is
 * saved. Each row also needs the omp session that started the run. Rows that never started go back to the list.
 */
export async function deleteOldFiles(record: RunRecord, run: Run, rows: Confirmed[]) {
  if (!rows.length) return;
  const waiting = new Map(rows.map(row => [row.key, row.id]));
  let stopped = false;
  const startNext = async () => {
    const [next] = waiting;
    if (!next) return true;
    try {
      stopped = !await ownerIsOpen(record, run);
    } catch (error) {
      stopped = true;
      settle(next[0], { state: "failed", reason: (error as Error).message });
    }
    if (!stopped) record.rowStarted(next[1]);
    return !stopped;
  };
  const settle = (key: string, result: Result) => {
    const id = waiting.get(key);
    if (id === undefined) return;
    waiting.delete(key);
    record.rowSettled(id, result);
  };
  if (!await startNext()) return record.reopen([...waiting.values()]);
  try {
    const { maintenance_errors } = await clean<{ maintenance_errors: Failure[] }>(run, ["--await-save", "--delete", ...rows.map(row => row.proof)], async report => {
      if (report.phase !== "result") return true;
      const { reason, freed, failed_entries } = report.item;
      settle(keyOf(report.item), { state: report.outcome, reason, freed, failures: failed_entries });
      return startNext();
    });
    for (const key of [...waiting.keys()]) settle(key, { state: "failed", reason: "The cleaner reported no result for it." });
    record.addProblems(run.id, maintenance_errors);
  } catch (error) {
    // A cleaner that stops without a result can have removed part of the row.
    const [current] = waiting.keys();
    if (current !== undefined && !stopped) settle(current, { state: "unknown", reason: (error as Error).message });
    record.reopen([...waiting.values()]);
  }
}
