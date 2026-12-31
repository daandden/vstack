import { readdirSync } from "node:fs";
import { join } from "node:path";
import { archiveSessionId } from "./session-archives.ts";

type SessionLease =
  | { state: "held" }
  | { state: "free" }
  | { state: "unknown"; reason: string };

export interface LeaseObservations {
  sessions: Map<string, SessionLease>;
  /** Every id the snapshot saw held, including ids the caller did not name. */
  held: Set<string>;
  /** Why an id that omp does not report as held is not proven free. */
  gap?: string;
}

type LeaseSnapshot = {
  /** Whether the session may still write: held, or not proven free. */
  mayBeLive: (id: string) => boolean;
  read: (ids: Iterable<string>) => LeaseObservations;
};

/** Keeps the ids of one command well below the OS argument limit. */
const BATCH = 4_000;

/** Ids of the sessions whose archives sit directly under a project's archive folder. */
function archivedSessions(home: string): string[] {
  const root = join(home, ".omp", "agent", "sessions");
  try {
    return readdirSync(root, { withFileTypes: true }).filter(slug => slug.isDirectory())
      .flatMap(slug => readdirSync(join(root, slug.name)).flatMap(name => archiveSessionId(name) ?? []));
  } catch {
    // mayBeLive and read ask about each id this listing misses.
    return [];
  }
}

function askOmp(ids: string[], home: string): { held: Set<string>; unknown: Set<string> } {
  const r = Bun.spawnSync(["omp", "session", "lease", "--json", "--", ...ids], {
    env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe",
  });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString().trim() || `exit ${r.exitCode}`);
  const report = JSON.parse(r.stdout.toString()) as { held?: unknown; unknown?: unknown };
  if (!Array.isArray(report.held) || !Array.isArray(report.unknown)) throw new Error("its report has no held and unknown lists");
  return { held: new Set(report.held), unknown: new Set(report.unknown) };
}

/**
 * Asks omp which sessions a running omp owns. omp 19.5 moved its leases from lock files to its daemon, so only its own
 * command knows where they are. omp also reports nothing held when it finds no daemon, so an id counts as free only if
 * the same answer reports the witness as held.
 *
 * The snapshot covers `ids` and every archived session. An id outside them is asked about when it is first read.
 */
export function captureSessionLeases(witness: string | undefined, home: string, ids: Iterable<string> = []): LeaseSnapshot {
  const leases = new Map<string, SessionLease>();
  let gap = witness ? undefined : "no witness session id was supplied";

  function askBatch(batch: string[]) {
    let report = { held: new Set<string>(), unknown: new Set<string>() };
    let failure: string | undefined;
    try {
      if (process.platform === "win32") throw new Error("session leases are not checked on Windows");
      report = askOmp(witness ? [witness, ...batch] : batch, home);
      if (!witness) failure = gap;
      else if (!report.held.has(witness)) failure = `omp session lease does not report the running session (${witness}) as held`;
    } catch (error) {
      failure = `omp session lease failed: ${(error as Error).message}`;
    }
    for (const id of witness ? [witness, ...batch] : batch) {
      const reason = failure ?? (report.unknown.has(id) ? "omp session lease could not check this session" : undefined);
      leases.set(id, report.held.has(id) ? { state: "held" } : reason ? { state: "unknown", reason } : { state: "free" });
    }
    gap ??= failure ?? (report.unknown.size ? `omp session lease could not check ${report.unknown.size} sessions` : undefined);
  }
  function ask(wanted: Iterable<string>) {
    const missing = [...new Set(wanted)].filter(id => !leases.has(id));
    for (let at = 0; at < missing.length; at += BATCH) askBatch(missing.slice(at, at + BATCH));
  }

  ask([...(witness ? [witness] : []), ...archivedSessions(home), ...ids]);
  return {
    mayBeLive(id) {
      ask([id]);
      return leases.get(id)!.state !== "free";
    },
    read(wanted) {
      const requested = [...new Set(wanted)];
      ask(requested);
      return {
        sessions: new Map(requested.map(id => [id, leases.get(id)!])),
        held: new Set([...leases].flatMap(([id, lease]) => lease.state === "held" ? [id] : [])), gap,
      };
    },
  };
}
