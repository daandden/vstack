import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { chmodSync, linkSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

const LOCAL_SECONDS = 300;
const NON_TIME_TRIGGERS = ["service", "credential", "account", "paid-quota"] as const;
type Trigger = (typeof NON_TIME_TRIGGERS)[number];
type Use = {
  crew: string;
  step: string;
  activity: string;
  identity: string;
  triggers: Trigger[];
  seconds: number | null;
};

export function costlyOnDuration(seconds: number): boolean {
  return seconds > LOCAL_SECONDS;
}

export class CostlyRefusal extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

function object(value: unknown, ...keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) {
    throw new Error(`Provide exactly these fields: ${keys.join(", ")}.`);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) throw new Error(`Provide a nonempty ${field}.`);
  return value;
}

function elapsed(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error("Supply finite, nonnegative seconds.");
  return value;
}

function use(value: unknown): Use {
  const { crew, step, activity, identity, triggers, seconds } = object(value, "crew", "step", "activity", "identity", "triggers", "seconds");
  if (!Array.isArray(triggers) || new Set(triggers).size !== triggers.length || !triggers.every(t => NON_TIME_TRIGGERS.includes(t))) {
    throw new Error(`Supply unique triggers from ${NON_TIME_TRIGGERS.join(", ")}. Use [] for none.`);
  }
  return {
    crew: text(crew, "crew"), step: text(step, "step"), activity: text(activity, "activity"),
    identity: text(identity, "identity"), triggers: NON_TIME_TRIGGERS.filter(t => triggers.includes(t)),
    seconds: seconds === null ? null : elapsed(seconds),
  };
}

export function parseUses(value: unknown): Use[] {
  if (!Array.isArray(value) || !value.length) throw new Error("Supply a nonempty array of proof uses.");
  const uses = value.map(use);
  if (new Set(uses.map(u => JSON.stringify([u.crew, u.step, u.activity]))).size !== uses.length) {
    throw new Error("Use a distinct activity for each action within a crew and step.");
  }
  return uses;
}

const scope = (u: Use) => JSON.stringify([u.crew, u.step, u.activity, u.identity, u.triggers]);
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

const schema = `
  CREATE TABLE approvals(source TEXT PRIMARY KEY, body TEXT NOT NULL);
  CREATE TABLE allowances(
    source TEXT NOT NULL, scope TEXT NOT NULL, attempts INTEGER NOT NULL,
    covers_duration INTEGER NOT NULL, max_seconds REAL,
    PRIMARY KEY (scope, source)
  );
  CREATE TABLE claims(
    id TEXT PRIMARY KEY, scope TEXT NOT NULL, source TEXT, needs_measurement INTEGER NOT NULL,
    measured REAL, recovery_step TEXT UNIQUE
  );
  CREATE INDEX claims_scope ON claims(scope, source);
  CREATE TABLE dispatches(id TEXT PRIMARY KEY, uses TEXT NOT NULL);
`;

function requireAbsolute(path: string) {
  if (!isAbsolute(path)) throw new Error("Use the absolute ledger path from the parent run record.");
}

function initLedger(path: string) {
  requireAbsolute(path);
  const staging = mkdtempSync(join(dirname(path), ".costly-uses-"));
  const staged = join(staging, "ledger");
  try {
    const db = new Database(staged, { create: true, strict: true });
    try { db.transaction(() => db.exec(schema)).immediate(); } finally { db.close(); }
    chmodSync(staged, 0o600);
    try { linkSync(staged, path); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      throw new CostlyRefusal("ledger-exists", "The ledger already exists. Keep it and use the recorded path.");
    }
    return { ok: true };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

function openLedger(path: string, write: boolean) {
  requireAbsolute(path);
  const missing = () => new CostlyRefusal("ledger-missing", "The run ledger is missing. Restore the original; init is for a fresh run only.");
  const checkFile = () => {
    const file = statSync(path, { throwIfNoEntry: false });
    if (!file) throw missing();
    if (!file.isFile()) throw new Error("The ledger path must name a file.");
  };
  checkFile();
  try {
    return new Database(path, { ...(write ? { readwrite: true } : { readonly: true }), create: false, strict: true });
  } catch (error) {
    checkFile();
    throw error;
  }
}

function withLedger<T>(path: string, write: boolean, run: (db: Database) => T): T {
  const db = openLedger(path, write);
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    const transaction = db.transaction(() => run(db));
    return write ? transaction.immediate() : transaction();
  } finally {
    db.close();
  }
}

function decision(db: Database, u: Use) {
  const key = scope(u);
  const known = db.query<{ measured: number | null; pending: number }, [string]>(`
    SELECT MAX(measured) AS measured,
      COUNT(CASE WHEN needs_measurement = 1 AND measured IS NULL THEN 1 END) AS pending
    FROM claims WHERE scope = ?
  `).get(key);
  const measured = known?.measured ?? null;
  const seconds = u.seconds === null || measured === null ? u.seconds ?? measured : Math.max(u.seconds, measured);
  const long = seconds !== null && costlyOnDuration(seconds);
  const reasons = long ? [...u.triggers, "duration" as const] : u.triggers;
  const approval = reasons.length ? db.query<{
    source: string; channel: string; answer: string; attempts: number; covers_duration: number; max_seconds: number | null; remaining: number;
  }, [string, number, number | null]>(`
    SELECT a.source,
      json_extract(p.body, '$.channel') AS channel, json_extract(p.body, '$.answer') AS answer,
      a.attempts, a.covers_duration, a.max_seconds,
      a.attempts - (SELECT COUNT(*) FROM claims c WHERE c.source = a.source AND c.scope = a.scope) AS remaining
    FROM allowances a JOIN approvals p USING (source)
    WHERE a.scope = ? AND (? = 0 OR a.covers_duration = 1) AND (a.max_seconds IS NULL OR a.max_seconds >= ?)
    ORDER BY p.rowid
  `).all(key, Number(long), seconds).find(row => row.remaining > 0) ?? null : null;
  const status = known?.pending ? "measurement-pending" : !reasons.length ? "ordinary" : approval ? "covered" : "approval-needed";
  return { use: u, status, reasons, elapsed_seconds: measured,
    approval: approval && { ...approval, covers_duration: approval.covers_duration === 1 } };
}

function review(db: Database, uses: Use[]) {
  const decisions = uses.map(u => decision(db, u));
  const uncovered = decisions.filter(d => d.status === "approval-needed");
  return { ready: !uncovered.length && !decisions.some(d => d.status === "measurement-pending"), uncovered, decisions };
}

type DispatchUses = { required: Use[]; optional: Array<{ use: Use; eligible: boolean }> };

export function dispatchPlan(path: string, id: string, plan: unknown, required: Use[], optional: Use[], claimToken?: string) {
  return withLedger(path, claimToken !== undefined, db => {
    const token = hash([realpathSync(path), id, plan, required, optional]);
    if (claimToken !== undefined && claimToken !== token) {
      throw new CostlyRefusal("plan-changed", "The proof plan changed after preview. Review the current plan before dispatch.");
    }
    if (claimToken !== undefined && db.query("SELECT 1 FROM dispatches WHERE id = ?").get(id)) {
      throw new CostlyRefusal("already-dispatched", "This attempt was already claimed. Keep its record; do not start it again.");
    }
    const { uncovered, decisions } = review(db, optional);
    const result = { ...review(db, required), optional: { uncovered, decisions } };
    if (claimToken === undefined) return { ok: true, token, ...result };
    if (!result.ready) return { ok: false, code: "uses-held", ...result };
    const uses: DispatchUses = { required, optional: decisions.map(d => ({ use: d.use, eligible: d.status === "ordinary" || d.status === "covered" })) };
    db.run("INSERT INTO dispatches VALUES (?, ?)", [id, JSON.stringify(uses)]);
    return { ok: true, dispatch: id, ...result };
  });
}

function approve(path: string, value: unknown) {
  const { decision, channel, answer, allowances } = object(value, "decision", "channel", "answer", "allowances");
  if (decision !== "approved" || (channel !== "flow" && channel !== "chat")) {
    throw new CostlyRefusal("no-consent", "Record only explicit interactive approval from the caller's Flow or chat.");
  }
  const source = text(answer, "immutable answer reference");
  if (!Array.isArray(allowances) || !allowances.length) throw new Error("Name each approved use and its limits.");
  const grants = allowances.map(value => {
    const grant = object(value, "use", "attempts", "covers_duration", "max_seconds");
    if (typeof grant.attempts !== "number" || !Number.isSafeInteger(grant.attempts) || grant.attempts < 1) {
      throw new Error("Name the positive number of approved attempts for each use.");
    }
    if (typeof grant.covers_duration !== "boolean") throw new Error("Set covers_duration to whether the answer explicitly covers a Costly duration.");
    return { use: use(grant.use), attempts: grant.attempts, covers_duration: grant.covers_duration,
      max_seconds: grant.max_seconds === null ? null : elapsed(grant.max_seconds) };
  });
  if (new Set(grants.map(g => scope(g.use))).size !== grants.length) throw new Error("List each approved use once in the answer.");
  const body = JSON.stringify({ channel, answer: source, grants });
  return withLedger(path, true, db => {
    const prior = db.query<{ body: string }, [string]>("SELECT body FROM approvals WHERE source = ?").get(source);
    if (prior) {
      if (prior.body !== body) throw new CostlyRefusal("answer-changed", "This answer already records different scope or limits. Keep the original and obtain a new answer for new use.");
      return { ok: true, source, recorded: false };
    }
    db.run("INSERT INTO approvals VALUES (?, ?)", [source, body]);
    for (const g of grants) {
      db.run("INSERT INTO allowances VALUES (?, ?, ?, ?, ?)", [source, scope(g.use), g.attempts, Number(g.covers_duration), g.max_seconds]);
    }
    return { ok: true, source, recorded: true };
  });
}

function claim(path: string, value: unknown) {
  const forDispatch = !!value && typeof value === "object" && Object.hasOwn(value, "dispatch");
  const input = forDispatch ? object(value, "dispatch", "phase", "use") : object(value, "attempt", "use");
  const u = use(input.use);
  const key = scope(u);
  return withLedger(path, true, db => {
    let id: string;
    let recoveryStep: string | null = null;
    if (forDispatch) {
      const dispatch = text(input.dispatch, "dispatch receipt");
      const row = db.query<{ uses: string }, [string]>("SELECT uses FROM dispatches WHERE id = ?").get(dispatch);
      const planned: DispatchUses | undefined = row ? JSON.parse(row.uses) : undefined;
      const exact = JSON.stringify(u);
      const optional = planned?.optional.find(p => JSON.stringify(p.use) === exact);
      if (!optional && !planned?.required.some(p => JSON.stringify(p) === exact)) {
        throw new CostlyRefusal("plan-changed", "The actual use is not in the claimed dispatch plan. Leave it unrun and report the proof gap.");
      }
      if (optional && !optional.eligible) {
        throw new CostlyRefusal("optional-held", "This optional use was not eligible at dispatch. Leave it unrun.");
      }
      if (input.phase !== "initial" && input.phase !== "recovery") throw new Error("Use phase initial or recovery.");
      if (input.phase === "recovery") {
        if (!db.query("SELECT 1 FROM claims WHERE id = ?").get(hash([dispatch, key, "initial"]))) {
          throw new CostlyRefusal("no-initial-use", "Recovery cannot run before the initial use was claimed.");
        }
        recoveryStep = hash([dispatch, u.step]);
      }
      id = hash([dispatch, key, input.phase]);
    } else {
      id = hash([text(input.attempt, "run-unique attempt"), key]);
    }
    if (db.query("SELECT 1 FROM claims WHERE id = ?").get(id)) {
      throw new CostlyRefusal("already-claimed", "This execution was already claimed. Do not execute it again.");
    }
    if (recoveryStep && db.query("SELECT 1 FROM claims WHERE recovery_step = ?").get(recoveryStep)) {
      throw new CostlyRefusal("recovery-used", "This dispatch already claimed recovery for this proof step.");
    }
    const d = decision(db, u);
    if (d.status !== "ordinary" && d.status !== "covered") return { ok: false, code: d.status, ...d };
    const measure = u.seconds === null && d.elapsed_seconds === null;
    db.run("INSERT INTO claims VALUES (?, ?, ?, ?, NULL, ?)", [id, key, d.approval?.source ?? null, Number(measure), recoveryStep]);
    return { ok: true, claim: id, measure, ...d, remaining: d.approval ? d.approval.remaining - 1 : null };
  });
}

function measure(path: string, value: unknown) {
  const input = object(value, "claim", "seconds");
  const id = text(input.claim, "claim receipt");
  const seconds = elapsed(input.seconds);
  return withLedger(path, true, db => {
    const row = db.query<{ measured: number | null }, [string]>("SELECT measured FROM claims WHERE id = ?").get(id);
    if (!row || (row.measured !== null && row.measured !== seconds)) throw new Error("Keep the claim's original elapsed measurement.");
    if (row.measured === null) db.run("UPDATE claims SET measured = ? WHERE id = ?", [seconds, id]);
    return { ok: true, seconds, costly_on_duration: costlyOnDuration(seconds) };
  });
}

if (import.meta.main) {
  try {
    const [command, ledger, request, ...rest] = process.argv.slice(2);
    if (!ledger || rest.length || (command === "init" ? request !== undefined : !request)) {
      throw new Error("Use costly-use.ts init <fresh absolute ledger path>, or costly-use.ts <preview|approve|claim|measure> <existing absolute ledger path> <request.json>.");
    }
    const value: unknown = request === undefined ? undefined : JSON.parse(readFileSync(request, "utf8"));
    const result = command === "init" ? initLedger(ledger)
      : command === "preview" ? withLedger(ledger, false, db => ({ ok: true, ...review(db, parseUses(value)) }))
      : command === "approve" ? approve(ledger, value)
      : command === "claim" ? claim(ledger, value)
      : command === "measure" ? measure(ledger, value)
      : (() => { throw new Error(`Unknown Costly seam action: ${command}`); })();
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 2;
  } catch (error) {
    console.log(JSON.stringify({ ok: false, code: error instanceof CostlyRefusal ? error.code : "input", error: (error as Error).message }));
    process.exitCode = 2;
  }
}
