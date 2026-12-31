import { join } from "node:path";
import { deleteRows, runCleaner } from "./cleaner.ts";
import type { Confirmed, Failure, Kept, Offer, Run, RunRecord } from "./record.ts";

const CLEAN = join(import.meta.dir, "..", "..", "vstack-tmp", "scripts", "clean.ts");
const KIND = "old-file";

type Key = { repo_key: string; kind: string; name: string };
type Listing = {
  rows: (Key & { label: string; age_seconds: number; size: number; snapshot: string })[];
  kept_by_reason: { reason: string; count: number; size: number }[];
  withheld: { reason: string; count: number }[];
};
type Item = Key & { reason?: string; freed?: number; failed_entries?: Failure[] };

const keyOf = ({ repo_key, kind, name }: Key) => JSON.stringify([repo_key, kind, name]);
/** The cleaner labels a session without a title with the start of its id. */
const nameOf = (row: Listing["rows"][number]) => row.kind === "session" && row.name.startsWith(row.label) ? `Session ${row.label}` : row.label;

const command = (run: Run, ...args: string[]) =>
  ["--home", run.home, "--omp-home", run.ompHome, "--witness", run.session, "--older-than", run.age, ...args];

export async function scanOldFiles(record: RunRecord, run: Run) {
  try {
    const listing = await runCleaner<Listing>(run, CLEAN, command(run, "--progress"), report => {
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

export async function deleteOldFiles(record: RunRecord, run: Run, rows: Confirmed[]) {
  const args = command(run, "--await-save", "--delete", ...rows.map(row => row.proof));
  const output = await deleteRows<{ maintenance_errors: Failure[] }, Item>(record, run, rows, CLEAN, args, (outcome, item) => ({
    key: keyOf(item),
    result: { state: outcome as "deleted" | "skipped" | "partial", reason: item.reason, freed: item.freed, failures: item.failed_entries },
  }));
  if (output) record.addProblems(run.id, output.maintenance_errors);
}
