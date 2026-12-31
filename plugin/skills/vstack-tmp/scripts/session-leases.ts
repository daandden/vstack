import { existsSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
import { archiveSessionId } from "./session-archives.ts";

type SessionLease =
  | { state: "held" }
  | { state: "free" }
  | { state: "unknown"; reason: string };

export interface LeaseObservations {
  sessions: Map<string, SessionLease>;
  held: Set<string>;
  gap?: string;
}

type LeaseSnapshot = {
  mayBeLive: (id: string) => boolean;
  read: (ids: Iterable<string>) => LeaseObservations;
};

/** Keeps the ids of one command well below the OS argument limit. */
const BATCH = 4_000;

function archivedSessions(home: string): string[] {
  const root = join(home, ".omp", "agent", "sessions");
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true }).filter(slug => slug.isDirectory())
    .flatMap(slug => readdirSync(join(root, slug.name)).flatMap(name => archiveSessionId(name) ?? []));
}

function askOmp(ids: string[], home: string): { held: Set<string>; unknown: Set<string> } {
  const r = Bun.spawnSync(["omp", "session", "lease", "--json", "--", ...ids], {
    env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe",
  });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString().trim() || `exit ${r.exitCode}`);
  const report = JSON.parse(r.stdout.toString()) as { held?: unknown; unknown?: unknown };
  const idSet = (list: unknown) => {
    if (!Array.isArray(list) || !list.every(id => typeof id === "string")) throw new Error("its report has no held and unknown id lists");
    return new Set<string>(list);
  };
  return { held: idSet(report.held), unknown: idSet(report.unknown) };
}

/** Reads `lsof -Fpn` output into file paths, each with a process that has the file open. */
export function parseOpenFiles(out: string): Map<string, number> {
  const files = new Map<string, number>();
  let pid = 0;
  for (const line of out.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("n/")) files.set(line.slice(1), pid);
  }
  return files;
}

export function listOpenFiles(): Map<string, number> {
  if (process.platform === "linux") {
    const files = new Map<string, number>();
    for (const pid of readdirSync("/proc").filter(name => /^\d+$/.test(name))) {
      try {
        for (const fd of readdirSync(`/proc/${pid}/fd`)) {
          const file = readlinkSync(`/proc/${pid}/fd/${fd}`);
          if (file.startsWith("/")) files.set(file, Number(pid));
        }
      } catch {
        // The process exited, or belongs to another user.
      }
    }
    return files;
  }
  const r = Bun.spawnSync(["lsof", "-n", "-P", "-u", String(process.getuid!()), "-Fpn"], { stdout: "pipe", stderr: "pipe" });
  const out = r.stdout.toString();
  if (!out) throw new Error(r.stderr.toString().trim() || `lsof exit ${r.exitCode}`);
  return parseOpenFiles(out);
}

/** omp before 19.5 holds a lock file that a newer `omp session lease` does not see. Every omp keeps its session archive open. */
function sessionsWithOpenFiles(files: Iterable<string>, home: string): Set<string> {
  const ids = new Set<string>();
  const omp = join(home, ".omp");
  if (!existsSync(omp)) return ids;
  const root = realpathSync(omp);
  const locks = join(root, "run", "session-owners"), archives = join(root, "agent", "sessions") + sep;
  for (const file of files) {
    const id = file.startsWith(archives) ? archiveSessionId(basename(file))
      : dirname(file) === locks && file.endsWith(".lock") ? basename(file, ".lock") : undefined;
    if (id) ids.add(id);
  }
  return ids;
}

/** omp reports nothing held when it finds no daemon, so an id counts as free only if the same answer reports the witness as held. */
export function captureSessionLeases(witness: string | undefined, home: string, ids: Iterable<string> = [], open?: Map<string, number>): LeaseSnapshot {
  const leases = new Map<string, SessionLease>();
  let gap = witness ? undefined : "no witness session id was supplied";

  function askBatch(batch: string[]) {
    let report = { held: new Set<string>(), unknown: new Set<string>() };
    let failure: string | undefined = scanFailure;
    try {
      if (process.platform === "win32") throw new Error("session leases are not checked on Windows");
      report = askOmp(witness ? [witness, ...batch] : batch, home);
      if (!witness) failure ??= gap;
      else if (!report.held.has(witness)) failure ??= `omp session lease does not report the running session (${witness}) as held`;
    } catch (error) {
      failure = `omp session lease failed: ${(error as Error).message}`;
    }
    for (const id of witness ? [witness, ...batch] : batch) {
      const reason = failure ?? (report.unknown.has(id) ? "omp session lease could not check this session" : undefined);
      leases.set(id, report.held.has(id) || withOpenFiles.has(id) ? { state: "held" } : reason ? { state: "unknown", reason } : { state: "free" });
    }
    gap ??= failure ?? (report.unknown.size ? `omp session lease could not check ${report.unknown.size} sessions` : undefined);
  }
  function ask(wanted: Iterable<string>) {
    const missing = [...new Set(wanted)].filter(id => !leases.has(id));
    for (let at = 0; at < missing.length; at += BATCH) askBatch(missing.slice(at, at + BATCH));
  }

  let scanFailure: string | undefined;
  let withOpenFiles = new Set<string>();
  try {
    if (process.platform !== "win32") withOpenFiles = sessionsWithOpenFiles((open ?? listOpenFiles()).keys(), home);
  } catch (error) {
    scanFailure = `cannot list open session files: ${(error as Error).message}`;
  }
  let archived: string[] = [];
  try {
    archived = archivedSessions(home);
  } catch (error) {
    gap ??= `cannot list session archives: ${(error as Error).message}`;
  }
  // The named ids go last, so their answer is the most recent one.
  const named = new Set(ids);
  ask([...(witness ? [witness] : []), ...archived.filter(id => !named.has(id)), ...named]);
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
        held: new Set([...withOpenFiles, ...[...leases].flatMap(([id, lease]) => lease.state === "held" ? [id] : [])]), gap,
      };
    },
  };
}
