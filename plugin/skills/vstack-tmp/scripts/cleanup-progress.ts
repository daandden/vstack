import { createInterface } from "node:readline";

type Outcome = "removed" | "skipped" | "failed" | "deleted" | "partial";
export type Reporting = boolean | "await-save" | undefined;

function report(event: object) {
  return new Promise<void>((done, fail) => {
    process.stderr.write(`${JSON.stringify(event)}\n`, error => error ? fail(error) : done());
  });
}

export function reportScan(unit: "checkouts" | "projects" | "archive folders", done: number, total: number) {
  return report({ phase: "scan", unit, done, total });
}

let saves: AsyncIterator<string> | undefined;

export async function recordResult<T>(reporting: Reporting, outcome: Outcome, results: T[], item: NoInfer<T>) {
  results.push(item);
  if (!reporting) return;
  await report({ phase: "result", outcome, item });
  if (reporting !== "await-save") return;
  saves ??= createInterface({ input: process.stdin })[Symbol.asyncIterator]();
  if ((await saves.next()).done) throw new Error("the caller stopped before it saved a result");
}
