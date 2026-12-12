import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { processIdentity } from "../../vstack-fan-out/scripts/worker-processes.ts";
import { SCHEMA_VERSION } from "../../tdd/scripts/costly-use.ts";

const START_GRACE_MS = 360_000;
const STALE_MS = 180_000;
const STEPS = new Set(["step-start", "step-exit"]);

const schema = `
  CREATE TABLE IF NOT EXISTS journal_owners(
    generation INTEGER PRIMARY KEY, owner TEXT NOT NULL UNIQUE, lease TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS journal_attempts(
    id TEXT PRIMARY KEY, lane TEXT NOT NULL, verifier TEXT NOT NULL UNIQUE,
    evidence TEXT NOT NULL UNIQUE, proof TEXT NOT NULL, state TEXT NOT NULL,
    heartbeat INTEGER NOT NULL, kernel_pid INTEGER, kernel_start TEXT,
    kernel_reused INTEGER NOT NULL DEFAULT 0,
    dispatched INTEGER NOT NULL DEFAULT 0,
    replaces TEXT UNIQUE REFERENCES journal_attempts(id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS journal_active_lane ON journal_attempts(lane) WHERE state = 'active';
  CREATE TABLE IF NOT EXISTS journal_events(
    cursor INTEGER PRIMARY KEY, attempt TEXT NOT NULL REFERENCES journal_attempts(id),
    time INTEGER NOT NULL, type TEXT NOT NULL, detail TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS journal_events_attempt ON journal_events(attempt, cursor);
  CREATE TABLE IF NOT EXISTS journal_forms(
    attempt TEXT NOT NULL REFERENCES journal_attempts(id), id TEXT NOT NULL,
    question TEXT NOT NULL, deadline INTEGER NOT NULL, published INTEGER NOT NULL DEFAULT 0,
    answer TEXT, closed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(attempt, id)
  );
`;

class Refusal extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
function requireState(condition: unknown, code: string, message: string): asserts condition {
  if (!condition) throw new Refusal(code, message);
}
function text(value: unknown, field: string): string {
  requireState(typeof value === "string" && value.trim() !== "", "input", `Supply ${field}.`);
  return value;
}
function integer(value: unknown, field: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  requireState(typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max,
    "input", `Supply ${field} in ${min}..${max}.`);
  return value;
}
function object(value: unknown, field: string): Record<string, unknown> {
  requireState(value !== null && typeof value === "object" && !Array.isArray(value), "input", `Supply ${field} as an object.`);
  return value as Record<string, unknown>;
}
const encode = (value: unknown) => JSON.stringify(value);
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([key, child]) => [key, stable(child)]));
  }
  return value;
}
const decode = (value: string) => JSON.parse(value);
function now() {
  const clock = process.env.VSTACK_JOURNAL_CLOCK;
  return clock ? integer(Number(readFileSync(clock, "utf8").trim()), "clock milliseconds") : Date.now();
}

type Owner = { generation: number; owner: string; lease: string };
type Attempt = {
  id: string; lane: string; verifier: string; evidence: string; proof: string; state: string; heartbeat: number;
  kernel_pid: number | null; kernel_start: string | null; kernel_reused: number; replaces: string | null;
};
type Form = { question: string; deadline: number; published: number; answer: string | null; closed: number };
type Event = { cursor: number; attempt: string; time: number; type: string; detail: string };

const currentOwner = (db: Database) => db.query<Owner, []>("SELECT * FROM journal_owners ORDER BY generation DESC LIMIT 1").get();
function coordinator(db: Database, lease: unknown) {
  const current = currentOwner(db);
  requireState(current && current.lease === lease, "not-coordinator", "Use the current delivery coordinator lease.");
  return current;
}
function getAttempt(db: Database, id: unknown) {
  const attempt = db.query<Attempt, [string]>("SELECT * FROM journal_attempts WHERE id = ?").get(text(id, "attempt"));
  requireState(attempt, "unknown-attempt", "Use the recorded attempt ID.");
  return attempt;
}
function activeVerifier(db: Database, input: Record<string, unknown>) {
  const attempt = getAttempt(db, input.attempt);
  requireState(attempt.state === "active" && attempt.verifier === input.verifier,
    "not-verifier", "Use the active Verifier's credential for this attempt.");
  requireState(input.attempt_evidence === undefined || (typeof input.attempt_evidence === "string" &&
    resolve(input.attempt_evidence) === attempt.evidence), "evidence-mismatch", "Use the original attempt evidence directory.");
  return attempt;
}
function event(db: Database, attempt: string, type: string, detail: object = {}, time = now()) {
  return Number(db.run("INSERT INTO journal_events(attempt, time, type, detail) VALUES (?, ?, ?, ?)",
    [attempt, time, type, encode(detail)]).lastInsertRowid);
}

function open(db: Database, input: Record<string, unknown>) {
  db.exec(schema);
  const owner = text(input.owner, "coordinator session ID");
  const previous = currentOwner(db);
  requireState((previous?.generation ?? null) === (input.replace ?? null), "lease-changed",
    "Resume with the recorded lease, or reconcile the old coordinator and name its current generation to take over.");
  requireState(!db.query("SELECT 1 FROM journal_owners WHERE owner = ?").get(owner), "owner-used",
    "A previous coordinator cannot reacquire this delivery lease.");
  const generation = (previous?.generation ?? 0) + 1;
  const lease = randomUUID();
  db.run("INSERT INTO journal_owners VALUES (?, ?, ?)", [generation, owner, lease]);
  return { generation, lease };
}

function start(db: Database, ledger: string, input: Record<string, unknown>, recovery: boolean) {
  coordinator(db, input.lease);
  const id = text(input.attempt, "fresh attempt ID");
  const lane = text(input.lane, "proof lane");
  const evidence = text(input.evidence, "attempt evidence directory");
  const path = relative(dirname(ledger), resolve(evidence));
  requireState(isAbsolute(evidence) && path && path !== ".." && !path.startsWith(`..${sep}`),
    "input", "Keep attempt evidence in the delivery's Scratch entry.");
  requireState(!db.query("SELECT 1 FROM journal_attempts WHERE id = ? OR evidence = ? OR (lane = ? AND state = 'active')").get(id, resolve(evidence), lane),
    "attempt-exists", "Keep previous evidence and use a fresh attempt ID and directory after reconciling the active attempt.");
  const verifier = randomUUID();
  const contract = object(input.proof, "proof contract");
  const proof = encode(stable(contract));
  const previous = db.query<Attempt, [string]>("SELECT * FROM journal_attempts WHERE lane = ? ORDER BY rowid DESC LIMIT 1").get(lane);
  let replaces: string | null = null;
  let repair: string | undefined;
  let reconciliation: string | undefined;
  if (recovery) {
    requireState(previous?.id === input.replaces && previous?.state === "lost", "not-lost",
      "Recover only the latest lost attempt in this proof lane.");
    requireState(previous.replaces === null, "recovery-used", "The lost attempt was itself the one infrastructure retry.");
    requireState(previous.proof === proof, "proof-changed", "Recover with the same SHAs, inputs, and required proof.");
    repair = text(input.repair, "safe own-run repair");
    reconciliation = text(input.reconciliation, "recorded worker lifecycle reconciliation");
    replaces = previous.id;
  } else {
    requireState(previous?.state !== "lost", "recovery-required", "Use the single own-run recovery for a lost attempt.");
    requireState(!db.query(`SELECT 1 FROM journal_attempts l WHERE l.proof = ? AND l.state = 'lost'
      AND NOT EXISTS (SELECT 1 FROM journal_attempts r WHERE r.replaces = l.id AND r.state = 'complete')`).get(proof), "recovery-required",
      "An attempt with this proof was lost and no completed recovery replaces it. Recover it once in its own lane; another lane or attempt ID grants no extra retry.");
  }
  const time = now();
  db.run(`INSERT INTO journal_attempts(id, lane, verifier, evidence, proof, state, heartbeat, replaces)
    VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`, [id, lane, verifier, resolve(evidence), proof, time, replaces]);
  return { verifier, cursor: event(db, id, "authorized", { lane, evidence: resolve(evidence), replaces, repair, reconciliation }, time) };
}

function append(db: Database, input: Record<string, unknown>) {
  const attempt = activeVerifier(db, input);
  const type = text(input.type, "event type");
  const time = now();
  if (type === "start") {
    const pid = integer(input.kernel_pid, "eval kernel PID", 1);
    requireState(attempt.kernel_pid === null, "already-started", "Keep the original eval kernel identity.");
    let started: string | null = null;
    let identityError: string | undefined;
    try {
      const identity = processIdentity(pid);
      if (identity && !identity.zombie) started = identity.started;
    } catch (error) {
      identityError = (error as Error).message;
    }
    db.run("UPDATE journal_attempts SET kernel_pid = ?, kernel_start = ?, heartbeat = ? WHERE id = ?",
      [pid, started, time, attempt.id]);
    const kernel = { pid, started };
    return { kernel, cursor: event(db, attempt.id, type, { kernel, identity_error: identityError }, time) };
  }
  if (type === "heartbeat") {
    requireState(attempt.kernel_pid !== null && input.kernel_pid === attempt.kernel_pid, "not-kernel",
      "Send heartbeats from the recorded eval kernel.");
    db.run("UPDATE journal_attempts SET heartbeat = ? WHERE id = ?", [time, attempt.id]);
    return { cursor: event(db, attempt.id, type, {}, time) };
  }
  if (STEPS.has(type)) {
    const step = text(input.step, "proof step ID");
    const outcome = type === "step-exit" ? text(input.outcome, "step outcome") : undefined;
    return { cursor: event(db, attempt.id, type, { step, outcome, evidence: input.evidence }, time) };
  }
  if (type === "stop") {
    const reason = text(input.reason, "stop reason");
    return { cursor: event(db, attempt.id, type, { reason, step: input.step, evidence: input.evidence }, time) };
  }
  if (type === "complete") {
    db.run("UPDATE journal_attempts SET state = 'complete' WHERE id = ?", [attempt.id]);
    return { cursor: event(db, attempt.id, type, {}, time) };
  }
  requireState(type === "pending-form", "input", "Unknown Verifier event.");
  const id = text(input.form, "unique form ID");
  const question = object(input.question, "form question");
  const deadline = time + (input.ttl_ms === undefined ? 120_000 : integer(input.ttl_ms, "form lifetime", 1, 86_400_000));
  requireState(!db.query("SELECT 1 FROM journal_forms WHERE attempt = ? AND id = ?").get(attempt.id, id),
    "form-exists", "Use a new form ID for every pending form.");
  db.run("INSERT INTO journal_forms(attempt, id, question, deadline) VALUES (?, ?, ?, ?)",
    [attempt.id, id, encode(question), deadline]);
  return { cursor: event(db, attempt.id, "pending-form", { form: id, question, deadline }, time) };
}

function submittedValue(value: unknown, question: Record<string, unknown>): boolean {
  const nonempty = (text: unknown): text is string => typeof text === "string" && text.trim() !== "";
  if (question.method === "confirm") return typeof value === "boolean";
  if (question.method === "select") return nonempty(value) && Array.isArray(question.options) && question.options.includes(value);
  if (question.method !== "form") return nonempty(value);
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const fields = Object.values(value);
  return fields.every(field => typeof field === "string" || Number.isFinite(field) ||
    (Array.isArray(field) && field.every(nonempty))) && fields.some(field =>
    nonempty(field) || Number.isFinite(field) || (Array.isArray(field) && field.length > 0));
}

function formAction(db: Database, input: Record<string, unknown>, action: string) {
  const byVerifier = action === "take" || action === "close";
  const attempt = byVerifier ? activeVerifier(db, input) : (coordinator(db, input.lease), getAttempt(db, input.attempt));
  const id = text(input.form, "form ID");
  const keys: [string, string] = [attempt.id, id];
  const form = db.query<Form, [string, string]>("SELECT * FROM journal_forms WHERE attempt = ? AND id = ?").get(...keys);
  requireState(attempt.state === "active" && form && !form.closed && form.deadline > now(),
    "form-closed", "The matching form is no longer waiting.");
  switch (action) {
    case "publish":
      if (!form.published) {
        db.run("UPDATE journal_forms SET published = 1 WHERE attempt = ? AND id = ?", keys);
        event(db, attempt.id, "form-publication", { form: id });
      }
      return { question: decode(form.question), publication_started: !!form.published };
    case "answer": {
      requireState(form.published, "form-unpublished", "Publish the form before relaying an answer.");
      requireState(form.answer === null, "answer-exists", "Keep the form's original recorded answer.");
      const answer = object(input.answer, "recorded answer");
      text(answer.source, "recorded answer reference");
      requireState(answer.status === "answered" && submittedValue(answer.value, decode(form.question)), "no-answer",
        "Relay only an actual recorded, nonempty answer. Close the form without an answer otherwise.");
      db.run("UPDATE journal_forms SET answer = ? WHERE attempt = ? AND id = ?", [encode(answer), ...keys]);
      return { cursor: event(db, attempt.id, "form-answer", { form: id, source: answer.source }) };
    }
    case "take":
      if (form.answer === null) return { answer: null };
      db.run("UPDATE journal_forms SET closed = 1 WHERE attempt = ? AND id = ?", keys);
      return { answer: decode(form.answer), cursor: event(db, attempt.id, "form-delivery", { form: id }) };
    case "dismiss":
    case "close":
      db.run("UPDATE journal_forms SET closed = 1 WHERE attempt = ? AND id = ?", keys);
      return { cursor: event(db, attempt.id, "form-closed", { form: id }) };
    default: throw new Error(`Unknown form action: ${action}`);
  }
}


function kernelObservation(attempt: Attempt) {
  const { kernel_pid: pid, kernel_start: started } = attempt;
  if (pid === null || started === null) return { state: "unobserved" as const };
  const kernel = { pid, started };
  if (attempt.kernel_reused) return { state: "reused" as const, kernel };
  try {
    const native = processIdentity(pid);
    const state = native && native.started !== started ? "reused" : !native || native.zombie ? "exited" : "live";
    return { state, kernel };
  } catch {
    return { state: "unreadable" as const, kernel };
  }
}

function markLost(db: Database, attempt: Attempt, detail: object) {
  db.run("UPDATE journal_attempts SET state = 'lost' WHERE id = ?", [attempt.id]);
  return { cursor: event(db, attempt.id, "stop", detail) };
}

function loss(db: Database, input: Record<string, unknown>) {
  coordinator(db, input.lease);
  const attempt = getAttempt(db, input.attempt);
  requireState(attempt.state !== "lost", "already-lost", "Keep the original stop report.");
  return markLost(db, attempt, { reason: text(input.reason, "observed loss"), evidence: text(input.evidence, "loss evidence") });
}

function checkLiveness(attempt: Attempt) {
  if (attempt.state !== "active") return;
  const observation = kernelObservation(attempt);
  const reused = !attempt.kernel_reused && observation.state === "reused" ? observation.kernel : undefined;
  if (observation.state === "exited") return { stop: { reason: "dead-kernel", kernel: observation.kernel } };
  const grace = attempt.kernel_pid === null ? START_GRACE_MS : STALE_MS;
  const stop = now() - attempt.heartbeat >= grace
    ? { reason: "stale-heartbeat", heartbeat: attempt.heartbeat, kernel_observation: observation.state }
    : undefined;
  return reused || stop ? { reused, stop } : undefined;
}
function readEvents(db: Database, input: Record<string, unknown>) {
  coordinator(db, input.lease);
  const attempt = getAttempt(db, input.attempt);
  const after = integer(input.after ?? 0, "event cursor");
  const events = db.query<Event, [string, number]>(`SELECT * FROM journal_events WHERE attempt = ? AND cursor > ?
    ORDER BY cursor`).all(attempt.id, after).map(({ detail, ...row }) => ({ ...decode(detail), ...row }));
  return { events, cursor: events.at(-1)?.cursor ?? after };
}

async function watch(db: Database, input: Record<string, unknown>) {
  const wait = integer(input.wait_ms ?? 25_000, "watch milliseconds", 0, 55_000);
  const end = performance.now() + wait;
  for (;;) {
    const snapshot = db.transaction(() => {
      const result = readEvents(db, input);
      return { result, candidate: checkLiveness(getAttempt(db, input.attempt)) };
    })();
    let { result } = snapshot;
    if (snapshot.candidate) {
      result = db.transaction(() => {
        coordinator(db, input.lease);
        const attempt = getAttempt(db, input.attempt);
        if (attempt.state === "active" && !attempt.kernel_reused && snapshot.candidate?.reused) {
          db.run("UPDATE journal_attempts SET kernel_reused = 1 WHERE id = ?", [attempt.id]);
          attempt.kernel_reused = 1;
          event(db, attempt.id, "kernel-reused", { kernel: snapshot.candidate.reused });
        }
        const detail = checkLiveness(attempt)?.stop;
        if (detail) markLost(db, attempt, detail);
        return readEvents(db, input);
      }).immediate();
    }
    const wake = result.events.find(e => e.type === "pending-form" || e.type === "stop" || e.type === "complete");
    if (wake) return { ...result, wake: wake.type };
    if (performance.now() >= end) return { ...result, wake: "timeout" };
    await Bun.sleep(Math.min(250, end - performance.now()));
  }
}

function status(db: Database) {
  const current = currentOwner(db);
  const attempts = db.query(`SELECT id, lane, state, evidence, dispatched, heartbeat, replaces
    FROM journal_attempts ORDER BY rowid`).all();
  return { coordinator: current && { owner: current.owner, generation: current.generation }, attempts };
}

function connect(ledger: string) {
  requireState(isAbsolute(ledger), "input", "Use the absolute delivery ledger path.");
  const db = new Database(ledger, { readwrite: true, create: false, strict: true });
  try {
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
    requireState(db.query<{ user_version: number }, []>("PRAGMA user_version").get()?.user_version === SCHEMA_VERSION,
      "ledger-version", "Use the Costly use CLI version that initialized this ledger. Do not reinitialize a running delivery.");
  } catch (error) { db.close(); throw error; }
  return db;
}

export function coordinatorEffect<T>(
  ledger: string, action: "dispatch" | "publish", input: Record<string, unknown>, begin: () => T,
): T {
  const db = connect(ledger);
  try {
    let result!: T;
    db.transaction(() => {
      coordinator(db, input.lease);
      const attempt = getAttempt(db, input.attempt);
      requireState(attempt.state === "active", "attempt-closed", "Start effects only for an active attempt.");
      if (action === "dispatch") {
        const { changes } = db.run("UPDATE journal_attempts SET dispatched = 1 WHERE id = ? AND dispatched = 0", [attempt.id]);
        requireState(changes === 1, "already-dispatched", "Retain this attempt; never start it again.");
        event(db, attempt.id, action);
      } else {
        const form = db.query<Form, [string, string]>("SELECT * FROM journal_forms WHERE attempt = ? AND id = ?")
          .get(attempt.id, text(input.form, "form ID"));
        requireState(form && form.published && !form.closed && form.answer === null && form.deadline > now(),
          "form-closed", "Publish only the matching pending form.");
      }
      result = begin();
    }).immediate();
    return result;
  } finally { db.close(); }
}

if (import.meta.main) {
  try {
    const [action, ledger, request, ...rest] = Bun.argv.slice(2);
    requireState(action && ledger && isAbsolute(ledger) && request && !rest.length, "input",
      "Use verifier-journal.ts <action> <absolute delivery ledger> '<request JSON>'.");
    const input = object(decode(request), "request");
    const db = connect(ledger);
    try {
      const result = action === "watch" ? await watch(db, input) : db.transaction(() => {
        switch (action) {
          case "open": return open(db, input);
          case "status": return status(db);
          case "start": case "recover": return start(db, ledger, input, action === "recover");
          case "loss": return loss(db, input);
          case "append": return append(db, input);
          case "publish": case "answer": case "take": case "close": case "dismiss": return formAction(db, input, action);
          default: throw new Refusal("input", `Unknown journal action: ${action}`);
        }
      }).immediate();
      console.log(encode({ ok: true, ...result }));
    } finally { db.close(); }
  } catch (error) {
    console.log(encode({ ok: false, code: error instanceof Refusal ? error.code : "input", error: (error as Error).message }));
    process.exitCode = 2;
  }
}
