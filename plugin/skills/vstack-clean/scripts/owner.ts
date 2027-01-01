import type { Run, RunRecord } from "./record.ts";
import { conditions } from "./scope.ts";

const RECHECK_MS = 1_000;

async function heldSessions(run: Run, ids: string[]): Promise<Set<unknown>> {
  const env = { ...conditions(run), HOME: run.ompHome };
  const omp = Bun.which("omp", { PATH: run.path });
  if (!omp) throw new Error("omp is not on the PATH of the cleanup");
  const child = Bun.spawn([omp, "session", "lease", "--json", "--", ...ids], { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error(stderr.trim() || `omp session lease exited ${code}`);
  const { held, unknown } = JSON.parse(stdout) as { held?: unknown; unknown?: unknown };
  if (!Array.isArray(held) || !Array.isArray(unknown)) throw new Error("its report has no held and unknown id lists");
  if (unknown.includes(run.session)) throw new Error("omp could not check the session");
  return new Set(held);
}

/**
 * A crash of Tern ends the omp session, and Tern resumes it under the same id, so the answer can change back.
 * omp also reports nothing held while its own daemon restarts.
 */
export async function runIsOpen(record: RunRecord, run: Run, witness?: string): Promise<boolean> {
  const ids = witness ? [run.session, witness] : [run.session];
  for (let recheck = false; ; recheck = true) {
    const held = await heldSessions(run, ids).catch((error: Error) => {
      throw new Error(`Cannot check the omp session that started this cleanup: ${error.message}`);
    });
    const open = held.has(run.session);
    if (open || recheck || witness && held.has(witness)) {
      return record.ownerOpen(run.id, open);
    }
    await Bun.sleep(RECHECK_MS);
  }
}
