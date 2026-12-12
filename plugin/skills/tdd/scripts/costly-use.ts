import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { chmodSync, linkSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

const TRIGGERS = ["service", "credential", "account", "paid-quota"] as const;
type Trigger = (typeof TRIGGERS)[number];
type Effect = {
  operation: string;
  service: string | null;
  route: string | null;
  resource: string | null;
  quota: string | null;
};
type Use = {
  crew: string;
  step: string;
  activity: string;
  command: string;
  effect: Effect;
  triggers: Trigger[];
  seconds: number | null;
};

class CostlyRefusal extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

function object(value: unknown, ...keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) {
    throw new Error(`Provide exactly these fields: ${keys.join(", ")}.`);
  }
  return value as Record<string, unknown>;
}

function has(value: unknown, key: string): boolean {
  return value !== null && typeof value === "object" && Object.hasOwn(value, key);
}

function authorize(db: Database, input: Record<string, unknown>, verifier = false) {
  const journal = db.query("SELECT 1 FROM sqlite_schema WHERE name = 'journal_owners' AND type = 'table'").get();
  if (!journal && !has(input, verifier ? "verifier" : "lease")) return;
  if (verifier) {
    if (journal && typeof input.verifier === "string" && db.query(
      "SELECT 1 FROM journal_attempts WHERE id = ? AND verifier = ? AND state = 'active'",
    ).get(text(input.attempt, "attempt"), input.verifier)) return;
    throw new CostlyRefusal("not-verifier", "Use the active Verifier's credential for this attempt.");
  }
  const owner = journal ? db.query<{ lease: string }, []>("SELECT lease FROM journal_owners ORDER BY generation DESC LIMIT 1").get() : null;
  if (owner && owner.lease === input.lease) return;
  throw new CostlyRefusal("not-coordinator", "Use the current delivery coordinator lease, which the coordinator passes to the workers it starts.");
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
  const { crew, step, activity, command, effect: rawEffect, triggers, seconds } =
    object(value, "crew", "step", "activity", "command", "effect", "triggers", "seconds");
  if (!Array.isArray(triggers) || new Set(triggers).size !== triggers.length || !triggers.every(t => TRIGGERS.includes(t))) {
    throw new Error(`Supply unique triggers from ${TRIGGERS.join(", ")}. Use [] for none.`);
  }
  const { operation, service, route, resource, quota } =
    object(rawEffect, "operation", "service", "route", "resource", "quota");
  const detail = (value: unknown, field: string) => value === null ? null : text(value, field);
  const effect = {
    operation: text(operation, "operation"), service: detail(service, "service"),
    route: detail(route, "route"), resource: detail(resource, "resource"), quota: detail(quota, "quota"),
  };
  if ((triggers.includes("service") && effect.service === null) ||
      ((triggers.includes("account") || triggers.includes("credential")) && effect.route === null) ||
      (triggers.includes("paid-quota") && effect.quota === null)) {
    throw new Error("Name the affected service, account or credential route, and paid quota for each applicable trigger.");
  }
  return {
    crew: text(crew, "crew"), step: text(step, "step"), activity: text(activity, "activity"),
    command: text(command, "command"), effect, triggers: TRIGGERS.filter(t => triggers.includes(t)),
    seconds: seconds === null ? null : elapsed(seconds),
  };
}

function parseUses(value: unknown): Use[] {
  if (!Array.isArray(value) || !value.length) throw new Error("Supply a nonempty array of proof uses.");
  const uses = value.map(use);
  if (new Set(uses.map(u => JSON.stringify([u.crew, u.step, u.activity]))).size !== uses.length) {
    throw new Error("Use a distinct activity for each action within a crew and step.");
  }
  return uses;
}

const scope = (u: Use) => JSON.stringify([u.effect, u.triggers]);
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export const SCHEMA_VERSION = 1;
const uncountedApprovalsTable = `
  CREATE TABLE IF NOT EXISTS uncounted_approvals(source TEXT NOT NULL, scope TEXT NOT NULL, PRIMARY KEY (scope, source));
`;
const schema = `
  PRAGMA user_version = ${SCHEMA_VERSION};
  CREATE TABLE approvals(source TEXT PRIMARY KEY, body TEXT NOT NULL);
  CREATE TABLE allowances(
    source TEXT NOT NULL, scope TEXT NOT NULL, starts INTEGER NOT NULL,
    PRIMARY KEY (scope, source)
  );
  CREATE TABLE claims(
    id TEXT PRIMARY KEY, scope TEXT NOT NULL, source TEXT,
    measured REAL, attempt_activity TEXT UNIQUE, recovery_step TEXT UNIQUE
  );
  CREATE INDEX claims_scope ON claims(scope, source);
  ${uncountedApprovalsTable}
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
    if (db.query<{ user_version: number }, []>("PRAGMA user_version").get()?.user_version !== SCHEMA_VERSION) {
      throw new CostlyRefusal("ledger-version", "Use the Costly use CLI version that initialized this ledger. Do not reinitialize a running delivery.");
    }
    const transaction = db.transaction(() => run(db));
    return write ? transaction.immediate() : transaction();
  } finally {
    db.close();
  }
}

function decision(db: Database, u: Use, key: string, reserved = 0) {
  const measured = db.query<{ measured: number | null }, [string]>(
    "SELECT MAX(measured) AS measured FROM claims WHERE scope = ?",
  ).get(key)?.measured ?? null;
  let approval = null;
  if (u.triggers.length) {
    type Grant = { source: string; channel: string; answer: string; starts: number | null; remaining: number | null };
    const hasUncounted = db.query("SELECT 1 FROM sqlite_schema WHERE name = 'uncounted_approvals' AND type = 'table'").get();
    const grants = db.query<Grant & { position: number }, [string]>(`
      SELECT a.source,
        json_extract(p.body, '$.channel') AS channel, json_extract(p.body, '$.answer') AS answer,
        a.starts, a.starts - (SELECT COUNT(*) FROM claims c WHERE c.source = a.source AND c.scope = a.scope) AS remaining,
        p.rowid AS position
      FROM allowances a JOIN approvals p USING (source)
      WHERE a.scope = ?1
      ${hasUncounted ? `UNION ALL
      SELECT u.source, json_extract(p.body, '$.channel'), json_extract(p.body, '$.answer'), NULL, NULL, p.rowid
      FROM uncounted_approvals u JOIN approvals p USING (source)
      WHERE u.scope = ?1` : ""}
      ORDER BY position
    `);
    for (const { position: _position, ...grant } of grants.iterate(key)) {
      if (grant.remaining === null) {
        approval = grant;
        break;
      }
      if (grant.remaining > reserved) {
        approval = { ...grant, remaining: grant.remaining - reserved };
        break;
      }
      reserved -= grant.remaining;
    }
  }
  const status = !u.triggers.length ? "ordinary" : approval ? "covered" : "approval-needed";
  return { use: u, status, reasons: u.triggers, elapsed_seconds: measured, approval };
}

function review(db: Database, uses: Use[]) {
  const reservations = new Map<string, number>();
  const decisions = uses.map(u => {
    const key = scope(u);
    const reserved = reservations.get(key) ?? 0;
    const result = decision(db, u, key, reserved);
    if (result.approval) reservations.set(key, reserved + 1);
    return result;
  });
  const uncovered = decisions.filter(d => d.status === "approval-needed");
  return { ready: uncovered.length === 0, uncovered, decisions };
}

function approve(path: string, value: unknown) {
  const fields = ["decision", "channel", "answer", "allowances"];
  const input = object(value, ...fields, ...(has(value, "lease") ? ["lease"] : []));
  const { decision, channel, answer, allowances } = input;
  if (decision !== "approved" || (channel !== "flow" && channel !== "chat")) {
    throw new CostlyRefusal("no-consent", "Record only explicit interactive approval from the caller's Flow or chat.");
  }
  const source = text(answer, "immutable answer reference");
  if (!Array.isArray(allowances) || !allowances.length) throw new Error("Name each approved effective use.");
  const grants = allowances.map(value => {
    const grant = object(value, "use", ...(has(value, "starts") ? ["starts"] : []));
    if (grant.starts !== undefined &&
        (typeof grant.starts !== "number" || !Number.isSafeInteger(grant.starts) || grant.starts < 1)) {
      throw new Error("Record a start limit only when the answer sets one, as a positive whole number.");
    }
    const approved = use(grant.use);
    if (!approved.triggers.length) throw new Error("Ordinary uses do not need approval.");
    return { scope: scope(approved), starts: grant.starts === undefined ? null : grant.starts as number };
  });
  if (new Set(grants.map(g => g.scope)).size !== grants.length) throw new Error("List each approved effective use once in the answer.");
  grants.sort((a, b) => a.scope < b.scope ? -1 : a.scope > b.scope ? 1 : 0);
  const body = JSON.stringify({ channel, answer: source, grants });
  return withLedger(path, true, db => {
    authorize(db, input);
    const prior = db.query<{ body: string }, [string]>("SELECT body FROM approvals WHERE source = ?").get(source);
    if (prior) {
      if (prior.body !== body) throw new CostlyRefusal("answer-changed", "This answer already records different scope or limits. Keep the original and obtain a new answer for new use.");
      return { ok: true, source, recorded: false };
    }
    db.run("INSERT INTO approvals VALUES (?, ?)", [source, body]);
    db.exec(uncountedApprovalsTable);
    for (const g of grants) {
      if (g.starts === null) db.run("INSERT INTO uncounted_approvals VALUES (?, ?)", [source, g.scope]);
      else db.run("INSERT INTO allowances VALUES (?, ?, ?)", [source, g.scope, g.starts]);
    }
    return { ok: true, source, recorded: true };
  });
}

function claim(path: string, value: unknown) {
  const verifier = has(value, "attempt");
  const fields = verifier ? ["execution", "attempt", "phase", "use"] : ["execution", "use"];
  const credential = verifier ? "verifier" : "lease";
  const input = object(value, ...fields, ...(has(value, credential) ? [credential] : []));
  const u = use(input.use);
  const key = scope(u);
  const id = hash(text(input.execution, "run-unique execution ID"));
  let activity: string | null = null;
  let initial: string | null = null;
  let recoveryStep: string | null = null;
  if (verifier) {
    const attempt = text(input.attempt, "stable Verifier attempt ID");
    const step = [attempt, u.step];
    const phase = input.phase;
    if (phase !== "initial" && phase !== "recovery") throw new Error("Use phase initial or recovery.");
    activity = hash([...step, u.activity, phase]);
    if (phase === "recovery") {
      initial = hash([...step, u.activity, "initial"]);
      recoveryStep = hash(step);
    }
  }
  return withLedger(path, true, db => {
    authorize(db, input, verifier);
    if (db.query("SELECT 1 FROM claims WHERE id = ? OR attempt_activity = ?").get(id, activity)) {
      throw new CostlyRefusal("already-claimed", "This execution was already claimed. Do not execute it again.");
    }
    if (recoveryStep && db.query("SELECT 1 FROM claims WHERE recovery_step = ?").get(recoveryStep)) {
      throw new CostlyRefusal("recovery-used", "This attempt already claimed recovery for this proof step.");
    }
    if (initial && !db.query("SELECT 1 FROM claims WHERE attempt_activity = ? AND scope = ?").get(initial, key)) {
      throw new CostlyRefusal("no-initial-use", "Claim the corresponding initial use before recovery.");
    }
    const d = decision(db, u, key);
    if (d.status === "approval-needed") return { ok: false, code: d.status, ...d };
    db.run("INSERT INTO claims VALUES (?, ?, ?, NULL, ?, ?)", [id, key, d.approval?.source ?? null, activity, recoveryStep]);
    return { ok: true, claim: id, ...d, remaining: d.approval?.remaining == null ? null : d.approval.remaining - 1 };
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
    return { ok: true, seconds };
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
