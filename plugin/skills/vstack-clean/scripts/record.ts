import { Database, SQLiteError } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

/** What a row stands for. Its cleaner owns the proof and every deletion rule. */
export type Kind = "old-file";

/** The conditions of the scan. A deletion repeats them, because it starts from Tern, whose environment can differ. */
export type Run = { id: string; session: string; age: string; home: string; ompHome: string; path: string };

export type Offer = { key: string; proof: string; name: string; project: string; ageSeconds: number; size: number };
export type Kept = { state: "kept" | "withheld"; reason: string; count: number; size: number };
export type Failure = { path: string; reason: string };
export type Result = { state: "deleted" | "skipped" | "partial" | "failed" | "unknown"; reason?: string; freed?: number; failures?: Failure[] };
export type Confirmed = { id: number; key: string; proof: string };

type ScanRow = { kind: Kind; state: "running" | "done" | "failed"; done: number | null; total: number | null; error: string | null; pid: number | null; born: string | null };
type ItemRow = {
  id: number; kind: Kind; state: "open" | "confirmed" | "deleting" | Result["state"]; ticked: number; name: string; project: string;
  age_seconds: number; size: number; batch: number | null; reason: string | null; freed: number | null; failures: string | null;
};
type RunRow = { id: string; session: string; age: string; home: string; omp_home: string; path: string; started: number; finished: number | null; batch: number; problems: string; ended: number | null; deleter: number | null; deleter_born: string | null };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS run (
  id TEXT PRIMARY KEY, session TEXT NOT NULL, age TEXT NOT NULL, home TEXT NOT NULL, omp_home TEXT NOT NULL, path TEXT NOT NULL,
  started INTEGER NOT NULL, finished INTEGER, batch INTEGER NOT NULL DEFAULT 0, problems TEXT NOT NULL DEFAULT '[]',
  ended INTEGER, deleter INTEGER, deleter_born TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS scan (
  run TEXT NOT NULL REFERENCES run ON DELETE CASCADE, kind TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'running', done INTEGER, total INTEGER, error TEXT, pid INTEGER, born TEXT, PRIMARY KEY (run, kind)
) STRICT;
CREATE TABLE IF NOT EXISTS item (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run TEXT NOT NULL REFERENCES run ON DELETE CASCADE, kind TEXT NOT NULL,
  key TEXT NOT NULL, proof TEXT NOT NULL, name TEXT NOT NULL, project TEXT NOT NULL, age_seconds INTEGER NOT NULL, size INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'open', ticked INTEGER NOT NULL DEFAULT 0,
  batch INTEGER, reason TEXT, freed INTEGER, failures TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS kept (
  run TEXT NOT NULL REFERENCES run ON DELETE CASCADE, kind TEXT NOT NULL,
  state TEXT NOT NULL, reason TEXT NOT NULL, count INTEGER NOT NULL, size INTEGER NOT NULL
) STRICT;`;

const DELETING = "state IN ('confirmed', 'deleting')";
/** Only an open run takes ticks and confirms. */
const OPEN = "finished IS NULL AND ended IS NULL";
const present = <T extends object>(row: T) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null));

/** When the process started, or "" if it is gone. A pid alone can name another process after a restart of the machine. */
function born(pid: number): string {
  try {
    process.kill(pid, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EPERM") return "";
  }
  if (process.platform === "win32") return "running";
  return Bun.spawnSync(["ps", "-o", "lstart=", "-p", String(pid)], { env: { ...process.env, LC_ALL: "C", TZ: "UTC" } }).stdout.toString().trim();
}
const alive = (pid: number, since: string | null) => since !== "" && born(pid) === since;

/** SQLite does not wait for the switch to WAL, so the second of two first starts has to ask again. */
function useWal(db: Database) {
  for (const deadline = Date.now() + 10_000; ;) {
    try {
      db.run("PRAGMA journal_mode = WAL");
      return;
    } catch (error) {
      if (!(error instanceof SQLiteError) || error.code !== "SQLITE_BUSY" || Date.now() > deadline) throw error;
      Bun.sleepSync(10);
    }
  }
}

export type RunRecord = ReturnType<typeof openRecord>;

/** The user's one run record. It sits outside `~/.vstack/tmp`, so no cleanup listing offers it. */
export function openRecord(home: string) {
  const dir = join(home, ".vstack", "clean");
  // The record holds delete proofs.
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new Database(join(dir, "run.db"), { create: true, strict: true });
  db.run("PRAGMA busy_timeout = 10000");
  useWal(db);
  db.run("PRAGMA foreign_keys = ON");
  db.run(SCHEMA);

  const runRow = (id: string) => db.query<RunRow, [string]>("SELECT * FROM run WHERE id = ?").get(id);
  const openId = () => db.query<{ id: string }, []>(`SELECT id FROM run WHERE ${OPEN}`).get()?.id;
  const run = (id: string): Run | undefined => {
    const row = runRow(id);
    return row ? { id: row.id, session: row.session, age: row.age, home: row.home, ompHome: row.omp_home, path: row.path } : undefined;
  };
  const deleting = (id: string) => db.query(`SELECT 1 FROM item WHERE run = ? AND ${DELETING} LIMIT 1`).get(id) !== null;
  const scanning = (id: string) => db.query("SELECT 1 FROM scan WHERE run = ? AND state = 'running' LIMIT 1").get(id) !== null;

  return {
    close: () => db.close(),
    /** Changes when another connection commits. */
    version: () => db.query<{ data_version: number }, []>("PRAGMA data_version").get()!.data_version,

    /** The run that is not finished, if there is one. Its omp session can have ended. */
    unfinished: () => { const row = db.query<{ id: string }, []>("SELECT id FROM run WHERE finished IS NULL").get(); return row ? run(row.id) : undefined; },
    /** Returns the open run, or replaces a closed one with `run`. Returns undefined while a closed run still deletes a row. */
    begin(run: Run, kinds: Kind[]): string | undefined {
      const since = born(process.pid);
      return db.transaction(() => {
        const open = openId();
        if (open !== undefined) return open;
        if (db.query(`SELECT 1 FROM item WHERE ${DELETING} LIMIT 1`).get()) return undefined;
        db.run("DELETE FROM run");
        db.query("INSERT INTO run (id, session, age, home, omp_home, path, started) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .run(run.id, run.session, run.age, run.home, run.ompHome, run.path, Date.now());
        // The start holds each scan until the scan's own process takes over.
        for (const kind of kinds) db.query("INSERT INTO scan (run, kind, pid, born) VALUES (?, ?, ?, ?)").run(run.id, kind, process.pid, since);
        return run.id;
      }).immediate();
    },
    discard: (id: string) => { db.query("DELETE FROM run WHERE id = ?").run(id); },
    run,
    /** Closes the list while its omp session is not open. A session that omp resumes under its id opens the list again. */
    ownerOpen: (id: string, open: boolean) => {
      if (open) db.query("UPDATE run SET ended = NULL WHERE id = ? AND ended IS NOT NULL").run(id);
      else db.query("UPDATE run SET ended = ? WHERE id = ? AND ended IS NULL").run(Date.now(), id);
    },

    scanStarted: (id: string, kind: Kind, pid: number) => { db.query("UPDATE scan SET pid = ?, born = ? WHERE run = ? AND kind = ?").run(pid, born(pid), id, kind); },
    scanProgress: (id: string, kind: Kind, done: number, total: number) => {
      db.query("UPDATE scan SET done = ?, total = ? WHERE run = ? AND kind = ?").run(done, total, id, kind);
    },
    scanDone(id: string, kind: Kind, offers: Offer[], kept: Kept[]) {
      db.transaction(() => {
        const item = db.query("INSERT INTO item (run, kind, key, proof, name, project, age_seconds, size) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        for (const row of offers) item.run(id, kind, row.key, row.proof, row.name, row.project, row.ageSeconds, row.size);
        const group = db.query("INSERT INTO kept (run, kind, state, reason, count, size) VALUES (?, ?, ?, ?, ?, ?)");
        for (const row of kept) group.run(id, kind, row.state, row.reason, row.count, row.size);
        db.query("UPDATE scan SET state = 'done' WHERE run = ? AND kind = ?").run(id, kind);
      }).immediate();
    },
    scanFailed: (id: string, kind: Kind, error: string) => {
      db.query("UPDATE scan SET state = 'failed', error = ? WHERE run = ? AND kind = ? AND state = 'running'").run(error, id, kind);
    },
    /** Settles the work of processes that are gone. The row in progress gets an unknown result, and the rows after it go back to the list. */
    settle(id: string) {
      for (const { kind, pid, born } of db.query<ScanRow, [string]>("SELECT * FROM scan WHERE run = ? AND state = 'running' AND pid IS NOT NULL").all(id)) {
        if (!alive(pid!, born)) this.scanFailed(id, kind, "The scan stopped before it finished.");
      }
      const at = runRow(id);
      if (!at || at.deleter === null || !deleting(id) || alive(at.deleter, at.deleter_born)) return;
      db.transaction(() => {
        // Another process can have settled this batch, and the user can have confirmed the next one.
        if (runRow(id)?.batch !== at.batch) return;
        db.query("UPDATE item SET state = 'unknown', ticked = 0, reason = ? WHERE run = ? AND state = 'deleting'")
          .run("The deletion was stopped before it could save a result.", id);
        db.query("UPDATE item SET state = 'open', batch = NULL WHERE run = ? AND state = 'confirmed'").run(id);
      }).immediate();
    },

    tick(id: string, rows: number[], on: boolean) {
      const update = db.query(`UPDATE item SET ticked = ? WHERE id = ? AND run = (SELECT id FROM run WHERE id = ? AND ${OPEN}) AND state = 'open'`);
      db.transaction(() => { for (const row of rows) update.run(on ? 1 : 0, row, id); }).immediate();
    },
    /** Takes the rows of one confirm step for the process that calls it. It takes all of them or none. */
    confirm(id: string, rows: number[]): boolean {
      const since = born(process.pid);
      return db.transaction(() => {
        const run = runRow(id);
        const ticked = db.query("SELECT 1 FROM item WHERE id = ? AND run = ? AND state = 'open' AND ticked = 1");
        if (!run || run.finished !== null || run.ended !== null || deleting(id) || !rows.length || !rows.every(row => ticked.get(row, id))) return false;
        db.query("UPDATE run SET batch = ?, deleter = ?, deleter_born = ? WHERE id = ?").run(run.batch + 1, process.pid, since, id);
        const take = db.query("UPDATE item SET state = 'confirmed', batch = ? WHERE id = ?");
        for (const row of rows) take.run(run.batch + 1, row);
        return true;
      }).immediate();
    },
    confirmed: (id: string, kind: Kind) =>
      db.query<Confirmed, [string, string]>("SELECT id, key, proof FROM item WHERE run = ? AND kind = ? AND state = 'confirmed' ORDER BY size DESC, id").all(id, kind),
    rowStarted: (row: number) => { db.query("UPDATE item SET state = 'deleting' WHERE id = ?").run(row); },
    rowSettled: (row: number, result: Result) => {
      db.query("UPDATE item SET state = ?, ticked = 0, reason = ?, freed = ?, failures = ? WHERE id = ?")
        .run(result.state, result.reason ?? null, result.freed ?? null, result.failures ? JSON.stringify(result.failures) : null, row);
    },
    /** Gives rows whose deletion never started back to the list, still ticked. */
    reopen: (rows: number[]) => {
      const update = db.query("UPDATE item SET state = 'open', batch = NULL WHERE id = ? AND state = 'confirmed'");
      db.transaction(() => { for (const row of rows) update.run(row); }).immediate();
    },
    addProblems: (id: string, problems: Failure[]) => {
      if (problems.length) db.query("UPDATE run SET problems = ? WHERE id = ?").run(JSON.stringify([...JSON.parse(runRow(id)!.problems), ...problems]), id);
    },

    /** Returns false while a deletion still runs, or a scan of an open run. */
    finish(id: string): boolean {
      return db.transaction(() => {
        if (deleting(id) || runRow(id)?.ended === null && scanning(id)) return false;
        db.query("UPDATE run SET finished = ? WHERE id = ? AND finished IS NULL").run(Date.now(), id);
        return true;
      }).immediate();
    },

    /** What the window and the skill may see. Proofs, keys, and the scan's conditions stay in the record. */
    view(id: string) {
      return db.transaction(() => {
        const run = runRow(id);
        if (!run) return undefined;
        const scans = db.query<ScanRow, [string]>("SELECT * FROM scan WHERE run = ?").all(id);
        const items = db.query<ItemRow, [string]>(`SELECT id, kind, state, ticked, name, project, age_seconds, size, batch, reason, freed, failures
          FROM item WHERE run = ? ORDER BY batch DESC, size DESC, id`).all(id);
        const kept = db.query<Kept & { kind: Kind }, [string]>("SELECT kind, state, reason, count, size FROM kept WHERE run = ? ORDER BY count DESC, reason").all(id);
        return {
          run: run.id, age: run.age, started: Math.floor(run.started / 1000), finished: run.finished !== null, ended: run.ended !== null, batch: run.batch,
          deleting: items.some(({ state }) => state === "confirmed" || state === "deleting"),
          scans: Object.fromEntries(scans.map(({ kind, state, done, total, error }) => [kind, present({ state, done, total, error })])),
          rows: items.map(({ ticked, failures, ...item }) => ({
            ...present(item), kind: item.kind, state: item.state, ticked: ticked === 1, ...(failures ? { failures: JSON.parse(failures) as Failure[] } : {}),
          })),
          kept, problems: JSON.parse(run.problems) as Failure[],
        };
      })();
    },
  };
}
