type Outcome = "removed" | "skipped" | "failed" | "deleted" | "partial";

// Wait for the pipe to take the whole line before starting the next item.
function report(event: object) {
  return new Promise<void>((done, fail) => {
    process.stderr.write(`${JSON.stringify(event)}\n`, error => error ? fail(error) : done());
  });
}

export function reportScan(unit: "checkouts" | "projects" | "archive folders", done: number, total: number) {
  return report({ phase: "scan", unit, done, total });
}

export function recordResult<T>(progress: boolean | undefined, outcome: Outcome, results: T[], item: NoInfer<T>) {
  results.push(item);
  if (progress) return report({ phase: "result", outcome, item });
}
