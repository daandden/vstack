import { Database, SQLiteError } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Finding } from "./finding.ts";

/** Who confirmed a row for deletion: the user, or the run itself for a proven safe checkout. */
type By = "user" | "run";
const AUTOMATIC: Record<By, number> = { user: 0, run: 1 };

/** What a row stands for. Its cleaner owns the proof and every deletion rule. */
export type Kind = "old-file" | "checkout";

/** The conditions of the scan. A deletion repeats them, because it starts from Tern, whose environment can differ. */
export type Run = {
  id: string; session: string; age: string; home: string; ompHome: string; path: string;
  /** The variables that name the omp agent directory with its sessions, the checkout base, and the ovnfs state and mount. */
  scope: Record<string, string>;
  /** The checkout base that the scan used. */
  base: string | null;
};

/** Content that no comparison has read: one file, or the files below one folder. */
export type Uncompared = { path: string; files: number; bytes: number };
/** What the window shows about a checkout that was compared with its repo. `compared` is missing if no commit was read. */
export type Facts = { branch?: string; compared?: string; lost: { paths: string[]; count: number }; uncompared?: Uncompared[] };

/**
 * An `open` row takes a tick. A `safe` one is proven safe, so the run confirms it itself. An `unchecked` one is a leftover
 * checkout without a finding, so nothing can tick or confirm it. An agent looks at it if it has a `package`.
 */
export type Offer = {
  key: string; proof: string; name: string; project: string; ageSeconds: number | null; size: number;
  as?: "open" | "safe" | "unchecked"; remains?: string; evidence?: object; facts?: Facts; package?: number;
};
/** Rows that stay. A named one is a single checkout: `word` and `reason` say why it stays, and `detail` says it in full. */
export type Kept = {
  state: "kept" | "withheld" | "unique" | "in-use"; reason: string; count: number; size: number;
  name?: string; word?: string; detail?: string; path?: string;
};
export type Failure = { path: string; reason: string };
export type Result = { state: "deleted" | "skipped" | "partial" | "failed" | "unknown"; reason?: string; freed?: number; failures?: Failure[] };
export type Leftover = { id: number; key: string; age_seconds: number | null; evidence: string; package: number | null };
export type Package = { package: number; checkouts: string[]; repos: string[] };
export type Confirmed = { id: number; key: string; proof: string; evidence: string | null };

/**
 * `comparing` is the inspection of the leftover checkouts against their repos. The packages are then `ready`, and one
 * start hands them out, which makes it `open`.
 */
type Investigation = "none" | "comparing" | "ready" | "open" | "closed";
type ScanRow = { kind: Kind; state: "running" | "done" | "failed"; done: number | null; total: number | null; error: string | null; pid: number; born: string };
type ItemRow = {
  id: number; kind: Kind; state: "open" | "unchecked" | "confirmed" | "deleting" | "removed" | Result["state"]; ticked: number; automatic: number; name: string; project: string;
  age_seconds: number | null; size: number; batch: number | null; reason: string | null; freed: number | null; failures: string | null;
  remains: string | null; path: string | null; package: number | null; advice: "remove" | "keep" | null; advice_reason: string | null; facts: string | null;
};
type Packaged = { id: number; package: number; name: string; project: string; state: ItemRow["state"]; evidence: string; facts: string };
type Investigated = { id: number; key: string; state: ItemRow["state"]; proof: string; advice: string | null; age_seconds: number | null; evidence: string; package: number };
type RunRow = { id: string; session: string; age: string; home: string; omp_home: string; path: string; scope: string; base: string | null; started: number; finished: number | null; batch: number; problems: string; ended: number | null; deleter: number | null; deleter_born: string | null; investigation: Investigation };

const SCHEMA = `
CREATE TABLE IF NOT EXISTS run (
  id TEXT PRIMARY KEY, session TEXT NOT NULL, age TEXT NOT NULL, home TEXT NOT NULL, omp_home TEXT NOT NULL, path TEXT NOT NULL,
  scope TEXT NOT NULL, base TEXT, started INTEGER NOT NULL, finished INTEGER, batch INTEGER NOT NULL DEFAULT 0, problems TEXT NOT NULL DEFAULT '[]',
  ended INTEGER, deleter INTEGER, deleter_born TEXT, investigation TEXT NOT NULL DEFAULT 'none'
) STRICT;
CREATE TABLE IF NOT EXISTS scan (
  run TEXT NOT NULL REFERENCES run ON DELETE CASCADE, kind TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'running', done INTEGER, total INTEGER, error TEXT, pid INTEGER NOT NULL, born TEXT NOT NULL, PRIMARY KEY (run, kind)
) STRICT;
CREATE TABLE IF NOT EXISTS item (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run TEXT NOT NULL REFERENCES run ON DELETE CASCADE, kind TEXT NOT NULL,
  key TEXT NOT NULL, proof TEXT NOT NULL, name TEXT NOT NULL, project TEXT NOT NULL, age_seconds INTEGER, size INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'open', ticked INTEGER NOT NULL DEFAULT 0,
  batch INTEGER, reason TEXT, freed INTEGER, failures TEXT,
  automatic INTEGER NOT NULL DEFAULT 0, remains TEXT, evidence TEXT, facts TEXT,
  package INTEGER, advice TEXT, finding TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS kept (
  run TEXT NOT NULL REFERENCES run ON DELETE CASCADE, kind TEXT NOT NULL,
  state TEXT NOT NULL, reason TEXT NOT NULL, count INTEGER NOT NULL, size INTEGER NOT NULL,
  name TEXT, word TEXT, detail TEXT, path TEXT
) STRICT;`;

// The cleaner reported a `removed` checkout gone, and the read-only pass after the batch has not confirmed it yet.
const STARTED = "state IN ('deleting', 'removed')";
const DELETING = "state IN ('confirmed', 'deleting', 'removed')";
/** Only an open run takes ticks and confirms, and only its rows can be deleted. */
const OPEN = "finished IS NULL AND ended IS NULL";
/** Rows whose deletion never started go back to the list, still ticked. A row that the user never ticked stays instead. */
const REOPEN = `UPDATE item SET batch = NULL, state = iif(automatic, 'skipped', 'open'),
  reason = iif(automatic, 'The cleanup stopped before it reached this one', NULL) WHERE state = 'confirmed'`;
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
    return row ? {
      id: row.id, session: row.session, age: row.age, home: row.home, ompHome: row.omp_home, path: row.path,
      scope: JSON.parse(row.scope), base: row.base,
    } : undefined;
  };
  /** Whether rows that `by` confirmed still wait for a result. The user's batch and the run's own can go on at the same time. */
  const deletes = (id: string, by: By) => db.query(`SELECT 1 FROM item WHERE run = ? AND automatic = ? AND ${DELETING} LIMIT 1`).get(id, AUTOMATIC[by]) !== null;
  /** Settles the rows of a deletion whose process is gone. */
  const abandon = (id: string, by: By) => {
    db.query(`UPDATE item SET state = 'unknown', ticked = 0, reason = ? WHERE run = ? AND automatic = ? AND ${STARTED}`)
      .run("The deletion was stopped before it could save a result.", id, AUTOMATIC[by]);
    db.query(`${REOPEN} AND run = ? AND automatic = ?`).run(id, AUTOMATIC[by]);
  };
  const addRows = (id: string, kind: Kind, offers: Offer[], kept: Kept[]) => {
    const item = db.query(`INSERT INTO item (run, kind, key, proof, name, project, age_seconds, size, state, automatic, remains, evidence, facts, package)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const { as = "open", ...row } of offers) {
      item.run(id, kind, row.key, row.proof, row.name, row.project, row.ageSeconds, row.size,
        as === "safe" ? "confirmed" : as, as === "safe" ? 1 : 0, row.remains ?? null, row.evidence ? JSON.stringify(row.evidence) : null,
        row.facts ? JSON.stringify(row.facts) : null, row.package ?? null);
    }
    const counted = db.query("UPDATE kept SET count = count + ? WHERE run = ? AND kind = ? AND state = ? AND reason = ? AND name IS NULL");
    const group = db.query("INSERT INTO kept (run, kind, state, reason, count, size, name, word, detail, path) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    for (const row of kept) {
      if (row.name === undefined && counted.run(row.count, id, kind, row.state, row.reason).changes) continue;
      group.run(id, kind, row.state, row.reason, row.count, row.size, row.name ?? null, row.word ?? null, row.detail ?? null, row.path ?? null);
    }
  };
  const investigate = (id: string, from: Investigation, to: Investigation) =>
    db.query("UPDATE run SET investigation = ? WHERE id = ? AND investigation = ?").run(to, id, from).changes > 0;
  /** Ends the investigation. A partly deleted copy without a finding says how far its agent came. */
  const closeInvestigation = (id: string): boolean => db.transaction(() => {
    if (!investigate(id, "open", "closed")) return false;
    db.query(`UPDATE item SET reason = iif(proof = '', 'No agent found the repo that this copy came from.', 'Its agent compared it with ' || project || ' and gave no advice.')
      WHERE run = ? AND state = 'unchecked' AND package IS NOT NULL AND evidence ->> 'outcome' = 'partly deleted'`).run(id);
    return true;
  }).immediate();
  /** The rows of the packages, in the order in which they were split. */
  const packaged = (id: string) => db.query<Packaged, [string]>(
    "SELECT id, package, name, project, state, evidence, facts FROM item WHERE run = ? AND package IS NOT NULL ORDER BY package, id").all(id);
  /** A row of a package while its investigation is open, or why no investigator can work on it. */
  const investigated = (id: string, row: number): Investigated | string => {
    const at = runRow(id);
    if (!at || at.finished !== null || at.ended !== null || at.investigation !== "open") return "the investigation is closed";
    return db.query<Investigated, [number, string]>(
      "SELECT id, key, state, proof, advice, age_seconds, evidence, package FROM item WHERE id = ? AND run = ? AND package IS NOT NULL").get(row, id)
      ?? `row ${row} is in no package of this cleanup`;
  };
  const comparable = (id: string, row: number): Investigated | string => {
    const item = investigated(id, row);
    if (typeof item === "string") return item;
    if (JSON.parse(item.evidence).outcome !== "partly deleted") return `row ${row} is not partly deleted, so the run compared it with its repo already`;
    return item.state === "unchecked" || item.state === "open" ? item : `the user already confirmed the deletion of row ${row}`;
  };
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
        db.query("INSERT INTO run (id, session, age, home, omp_home, path, scope, base, started) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(run.id, run.session, run.age, run.home, run.ompHome, run.path, JSON.stringify(run.scope), run.base, Date.now());
        // The start holds each scan until the scan's own process takes over.
        for (const kind of kinds) db.query("INSERT INTO scan (run, kind, pid, born) VALUES (?, ?, ?, ?)").run(run.id, kind, process.pid, since);
        return run.id;
      }).immediate();
    },
    discard: (id: string) => { db.query("DELETE FROM run WHERE id = ?").run(id); },
    run,
    /** Closes the list while its omp session is not open. A session that omp resumes under its id opens the list again. Returns whether the run is open. */
    ownerOpen: (id: string, open: boolean): boolean => {
      if (open) db.query("UPDATE run SET ended = NULL WHERE id = ? AND ended IS NOT NULL").run(id);
      else if (db.query("UPDATE run SET ended = ? WHERE id = ? AND ended IS NULL").run(Date.now(), id).changes) {
        // The agents end with their session, also if omp resumes it later.
        closeInvestigation(id);
      }
      return openId() === id;
    },

    scanStarted: (id: string, kind: Kind, pid: number) => { db.query("UPDATE scan SET pid = ?, born = ? WHERE run = ? AND kind = ?").run(pid, born(pid), id, kind); },
    scanProgress: (id: string, kind: Kind, done: number, total: number) => {
      db.query("UPDATE scan SET done = ?, total = ? WHERE run = ? AND kind = ?").run(done, total, id, kind);
    },
    /** Saves the whole list at once. The safe rows are confirmed in the same step, so Finish waits for them. `leftovers` are compared next. */
    scanDone(id: string, kind: Kind, offers: Offer[], kept: Kept[], { base = null, leftovers = false }: { base?: string | null; leftovers?: boolean } = {}) {
      db.transaction(() => {
        addRows(id, kind, offers, kept);
        if (leftovers && investigate(id, "none", "comparing")) db.query("UPDATE scan SET done = NULL, total = NULL WHERE run = ? AND kind = ?").run(id, kind);
        if (base !== null) db.query("UPDATE run SET base = ? WHERE id = ?").run(base, id);
        db.query("UPDATE scan SET state = 'done' WHERE run = ? AND kind = ?").run(id, kind);
      }).immediate();
    },
    scanFailed: (id: string, kind: Kind, error: string) => {
      db.query("UPDATE scan SET state = 'failed', error = ? WHERE run = ? AND kind = ? AND state = 'running'").run(error, id, kind);
    },
    /** The leftover checkouts of the scan. */
    leftovers: (id: string) => db.query<Leftover, [string]>("SELECT id, key, age_seconds, evidence, package FROM item WHERE run = ? AND state = 'unchecked' ORDER BY id").all(id),
    /** The comparison replaces `rows` of the scan with new ones, because their evidence changed. `copies` have none yet and only get their package. */
    compared(id: string, rows: number[], offers: Offer[], kept: Kept[], copies: Leftover[]) {
      const remove = db.query("DELETE FROM item WHERE id = ?");
      const pack = db.query("UPDATE item SET package = ? WHERE id = ?");
      db.transaction(() => {
        for (const row of rows) remove.run(row);
        addRows(id, "checkout", offers, kept);
        for (const copy of copies) pack.run(copy.package, copy.id);
        investigate(id, "comparing", packaged(id).length ? "ready" : "closed");
      }).immediate();
    },
    /** A partly deleted copy that an investigator can compare with a repo, or why it cannot. */
    comparable,
    /** Replaces the row of a partly deleted copy after a comparison, unless the row was used in the meantime. `row` is missing if the copy is no longer offered. */
    recompared(id: string, row: number, offers: Offer[], kept: Kept[]): { refused: string } | { row?: number } {
      return db.transaction(() => {
        const item = comparable(id, row);
        if (typeof item === "string") return { refused: item };
        db.query("DELETE FROM item WHERE id = ?").run(row);
        addRows(id, "checkout", offers.map(offer => ({ ...offer, package: item.package })), kept);
        return { row: db.query<{ id: number }, [string, string]>("SELECT id FROM item WHERE run = ? AND kind = 'checkout' AND key = ?").get(id, item.key)?.id };
      }).immediate();
    },
    /** The leftover checkouts stay without a package and say why. */
    comparisonStopped(id: string, reason: string) {
      db.transaction(() => {
        if (!investigate(id, "comparing", "closed")) return;
        db.query("UPDATE item SET reason = ? WHERE run = ? AND state = 'unchecked'").run(reason, id);
      }).immediate();
    },
    /** Hands the packages out once. They count as used from then on. */
    takePackages(id: string): Package[] {
      return db.transaction(() => {
        if (openId() !== id || !investigate(id, "ready", "open")) return [];
        return [...Map.groupBy(packaged(id), row => row.package)].map(([number, rows]) =>
          ({ package: number, checkouts: rows.map(({ name }) => name), repos: [...new Set(rows.map(({ project }) => project))].filter(Boolean) }));
      }).immediate();
    },
    /** One package for its investigator. */
    packageRows: (id: string, number: number) => packaged(id).filter(row => row.package === number),
    /** Accepts one finding per row and gives the row its tick box. Returns why not, if it does not. */
    accept(id: string, row: number, finding: Finding): string | undefined {
      return db.transaction(() => {
        const item = investigated(id, row);
        if (typeof item === "string") return item;
        if (item.advice !== null) return `row ${row} already has a finding`;
        if (!item.proof) return `row ${row} was not compared with a repo yet`;
        const { action } = finding.recommendation;
        db.query("UPDATE item SET state = 'open', ticked = ?, advice = ?, finding = ? WHERE id = ?")
          .run(action === "remove" ? 1 : 0, action, JSON.stringify(finding), row);
        return undefined;
      }).immediate();
    },
    /** Returns false if the packages were never handed out. A second close changes nothing. */
    closeInvestigation: (id: string) => closeInvestigation(id) || runRow(id)?.investigation === "closed",
    /** Settles the work of processes that are gone. The row in progress gets an unknown result, and the rows after it go back to the list. */
    settle(id: string) {
      for (const { kind, state, pid, born } of db.query<ScanRow, [string]>("SELECT * FROM scan WHERE run = ?").all(id)) {
        // The process of the checkout scan also deletes the safe checkouts and compares the leftover ones.
        const working = state === "running" || kind === "checkout" && (deletes(id, "run") || runRow(id)?.investigation === "comparing");
        if (!working || alive(pid, born)) continue;
        if (state === "running") { this.scanFailed(id, kind, "The scan stopped before it finished."); continue; }
        db.transaction(() => abandon(id, "run")).immediate();
        this.comparisonStopped(id, "The cleanup stopped before it compared this checkout with its repo.");
      }
      const at = runRow(id);
      if (!at || at.deleter === null || !deletes(id, "user") || alive(at.deleter, at.deleter_born)) return;
      // Another process can have settled this batch, and the user can have confirmed the next one.
      db.transaction(() => { if (runRow(id)?.batch === at.batch) abandon(id, "user"); }).immediate();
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
        if (!run || run.finished !== null || run.ended !== null || deletes(id, "user") || !rows.length || !rows.every(row => ticked.get(row, id))) return false;
        db.query("UPDATE run SET batch = ?, deleter = ?, deleter_born = ? WHERE id = ?").run(run.batch + 1, process.pid, since, id);
        const take = db.query("UPDATE item SET state = 'confirmed', batch = ? WHERE id = ?");
        for (const row of rows) take.run(run.batch + 1, row);
        return true;
      }).immediate();
    },
    /** The rows that wait for deletion: those of the user's batch, or those that the run confirmed itself. */
    confirmed: (id: string, kind: Kind, by: By = "user") =>
      db.query<Confirmed, [string, string, number]>(`SELECT id, key, proof, evidence FROM item
        WHERE run = ? AND kind = ? AND automatic = ? AND state = 'confirmed' ORDER BY size DESC, id`).all(id, kind, AUTOMATIC[by]),
    rowStarted: (row: number) => { db.query("UPDATE item SET state = 'deleting' WHERE id = ?").run(row); },
    rowRemoved: (row: number) => { db.query("UPDATE item SET state = 'removed' WHERE id = ?").run(row); },
    rowSettled: (row: number, result: Result) => {
      db.query("UPDATE item SET state = ?, ticked = 0, reason = ?, freed = ?, failures = ? WHERE id = ?")
        .run(result.state, result.reason ?? null, result.freed ?? null, result.failures ? JSON.stringify(result.failures) : null, row);
    },
    /** Gives back rows whose deletion never started. */
    reopen: (rows: number[]) => {
      const update = db.query(`${REOPEN} AND id = ?`);
      db.transaction(() => { for (const row of rows) update.run(row); }).immediate();
    },
    addProblems: (id: string, problems: Failure[]) => {
      if (problems.length) db.query("UPDATE run SET problems = ? WHERE id = ?").run(JSON.stringify([...JSON.parse(runRow(id)!.problems), ...problems]), id);
    },

    /** Returns false while a deletion still runs, or a scan of an open run. */
    finish(id: string): boolean {
      return db.transaction(() => {
        const run = runRow(id);
        if (deletes(id, "user") || deletes(id, "run") || run?.ended === null && (scanning(id) || run.investigation === "comparing")) return false;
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
        const items = db.query<ItemRow, [string]>(`SELECT id, kind, state, ticked, automatic, name, project, age_seconds, size, batch, reason, freed, failures,
          remains, iif(kind = 'checkout', key, NULL) AS path, package, advice, finding ->> '$.recommendation.reason' AS advice_reason, facts
          FROM item WHERE run = ? ORDER BY batch DESC, kind, size DESC, CASE advice WHEN 'remove' THEN 0 WHEN 'keep' THEN 1 ELSE 2 END, package IS NULL, id`).all(id);
        const agents = [...Map.groupBy(items.filter(item => item.package !== null), item => item.package!).values()];
        const kept = db.query<Kept & { kind: Kind }, [string]>(`SELECT kind, state, reason, count, size, name, word, detail, path FROM kept
          WHERE run = ? ORDER BY count DESC, iif(name IS NULL, reason, NULL), rowid`).all(id).map(present);
        return {
          run: run.id, age: run.age, started: Math.floor(run.started / 1000), finished: run.finished !== null, ended: run.ended !== null, batch: run.batch,
          deleting: deletes(id, "user"),
          /** `unfinished` counts the agents with a checkout that has no finding yet. A copy that no agent could judge has a reason when they end. */
          investigation: { state: run.investigation, agents: agents.length, unfinished: agents.filter(rows => rows.some(({ state, reason }) => state === "unchecked" && reason === null)).length },
          scans: Object.fromEntries(scans.map(({ kind, state, done, total, error }) => [kind, present({ state, done, total, error })])),
          rows: items.map(({ ticked, automatic, failures, facts, ...item }) => ({
            ...present(item), package: item.package ?? undefined, reason: item.reason ?? undefined, kind: item.kind, state: item.state, ticked: ticked === 1, automatic: automatic === 1, ...(failures ? { failures: JSON.parse(failures) as Failure[] } : {}),
            ...(facts ? JSON.parse(facts) as Facts : {}),
          })),
          kept, problems: JSON.parse(run.problems) as Failure[],
        };
      })();
    },
  };
}
