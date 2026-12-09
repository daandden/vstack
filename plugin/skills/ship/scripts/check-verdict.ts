import { readFileSync } from "node:fs";
import { parseExpectedRecord } from "./expected-record.ts";

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const hasEvidence = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.every(text);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");
const verdicts = new Set(["PASS", "PASS+NOTES", "FAIL", "DRIFT", "REFUSED", "UNAVAILABLE"]);
const runOutcomes = new Set(["passed", "failed", "unavailable"]);
const outcomes = new Set([...runOutcomes, "not-run"]);
const stopKinds = new Set(["tool_deadline", "control_timeout", "host_failure"]);

function recoveryProblem(recovery: unknown, stepOutcome: string): string | undefined {
  if (!object(recovery) || !text(recovery.cause) || !text(recovery.repair)) {
    return "needs a cause and a repair";
  }
  if (!Array.isArray(recovery.earlier_runs) || recovery.earlier_runs.length !== 1) return "needs exactly one earlier run";
  const [earlier] = recovery.earlier_runs;
  if (!object(earlier) || !hasEvidence(earlier.evidence)) return "needs evidence for the earlier run";
  if (earlier.outcome !== "stopped") return "needs a stopped earlier run";
  if (typeof earlier.stop_kind !== "string" || !stopKinds.has(earlier.stop_kind)) return "has an unknown stop kind";
  const run = recovery.run;
  if (!object(run) || typeof run.outcome !== "string" || !runOutcomes.has(run.outcome) || !hasEvidence(run.evidence)) {
    return "needs a passed/failed/unavailable recovery run with evidence";
  }
  if (stepOutcome !== run.outcome) return `run outcome ${run.outcome} does not match step outcome ${stepOutcome}`;
}

try {
  const [expectedPath, recordPath, ...extra] = process.argv.slice(2);
  if (!expectedPath || !recordPath || extra.length) throw new Error("Usage: bun check-verdict.ts <expected.json> <record.json>");
  const expected = parseExpectedRecord(readFileSync(expectedPath, "utf8"));
  const record: unknown = JSON.parse(readFileSync(recordPath, "utf8"));
  if (!object(record)) throw new Error("Verdict record must be a JSON object");
  const problems: string[] = [];
  if (typeof record.verdict !== "string" || !verdicts.has(record.verdict)) problems.push("Unknown verdict");
  if (!strings(record.evidence)) problems.push("evidence must be an array of strings");
  for (const field of ["notes", "open_questions"]) {
    if (record[field] !== undefined && !strings(record[field])) problems.push(`${field} must be an array of strings`);
  }
  const refused = record.verdict === "REFUSED";
  for (const field of ["head_sha", "base_sha", "patch_id"] as const) {
    if (refused && record[field] === null) continue;
    if (typeof record[field] !== "string" || record[field] !== expected[field]) problems.push(`${field} does not match the requested identity`);
  }
  if (refused) {
    if (!strings(record.notes) || !record.notes.some(text)) problems.push("REFUSED needs nonempty reason notes naming the refusal and needed setup");
  } else if (strings(record.evidence) && !record.evidence.some(text)) problems.push("A completed Verdict needs concrete evidence");
  if (Object.hasOwn(record, "cleanup_error") && !text(record.cleanup_error)) problems.push("cleanup_error must be a nonempty string when supplied");
  const steps = new Map<string, { outcome: string; recovered: boolean; blockedBy?: string }>();
  if (!Array.isArray(record.proof_steps)) problems.push("proof_steps must be an array of per-step outcomes");
  else for (const step of record.proof_steps) {
    if (!object(step) || !text(step.id) || typeof step.outcome !== "string" || !outcomes.has(step.outcome) ||
        !hasEvidence(step.evidence)) {
      problems.push("Each proof step needs an ID, passed/failed/unavailable/not-run outcome, and nonempty evidence strings");
      continue;
    }
    const hasRecovery = Object.hasOwn(step, "recovery");
    const notRun = step.outcome === "not-run";
    if (notRun && hasRecovery) problems.push(`Proof step ${step.id} did not run and cannot claim a recovery run`);
    if (notRun && !text(step.blocked_by)) problems.push(`Proof step ${step.id} is not-run and needs blocked_by naming the step it depends on`);
    if (!notRun && Object.hasOwn(step, "blocked_by")) problems.push(`Proof step ${step.id} ran; blocked_by belongs only to a not-run step`);
    const problem = hasRecovery && !notRun ? recoveryProblem(step.recovery, step.outcome) : undefined;
    if (problem) problems.push(`Proof step ${step.id} recovery ${problem}`);
    if (steps.has(step.id)) problems.push(`Duplicate proof step ${step.id}`);
    steps.set(step.id, { outcome: step.outcome, recovered: hasRecovery && !problem && !notRun, blockedBy: notRun && text(step.blocked_by) ? step.blocked_by : undefined });
  }
  for (const [id, step] of steps) {
    if (step.outcome !== "not-run" || step.blockedBy === undefined) continue;
    const seen = new Set([id]);
    let blocker = steps.get(step.blockedBy);
    let next = step.blockedBy;
    while (blocker?.outcome === "not-run" && blocker.blockedBy !== undefined && !seen.has(next)) {
      seen.add(next);
      next = blocker.blockedBy;
      blocker = steps.get(next);
    }
    if (seen.has(next) || (blocker?.outcome !== "failed" && blocker?.outcome !== "unavailable")) {
      problems.push(`Proof step ${id} is not-run, but ${step.blockedBy} does not lead to a failed or unavailable step it depends on`);
    }
  }
  const unavailable = expected.required_steps.find(id => steps.get(id)?.outcome === "unavailable");
  if (unavailable && (record.verdict === "FAIL" || record.verdict === "DRIFT")) {
    problems.push(`Required proof ${unavailable} unavailable; use an UNAVAILABLE Verdict`);
  } else if (!unavailable && record.verdict === "UNAVAILABLE") {
    problems.push("UNAVAILABLE needs an unavailable required proof step");
  } else if (record.verdict === "DRIFT") {
    const failedRecovery = expected.required_steps.find(id => {
      const step = steps.get(id);
      return step?.outcome === "failed" && step.recovered;
    });
    if (failedRecovery) problems.push(`Required proof ${failedRecovery} recovery failed; use a FAIL Verdict`);
  }
  const valid = problems.length === 0;
  for (const id of expected.required_steps) {
    const step = steps.get(id);
    if (!step) problems.push(`Missing required proof ${id}`);
    else if (step.outcome !== "passed") problems.push(`Required proof ${id} ${step.outcome}`);
  }
  if (text(record.cleanup_error)) problems.push(`Cleanup failed: ${record.cleanup_error}`);
  if (record.verdict !== "PASS" && record.verdict !== "PASS+NOTES") problems.push(`Verdict ${String(record.verdict)} does not pass`);
  const ok = valid && problems.length === 0;
  const proof = !valid ? "malformed" : text(record.cleanup_error) ? "unavailable" : ok ? "passed"
    : record.verdict === "FAIL" || record.verdict === "DRIFT" ? "failed" : "unavailable";
  console.log(JSON.stringify({ ok, valid, proof, requires_review: true, open_questions: record.open_questions ?? [], problems,
    author_suite: expected.author_suite, record }));
  if (!ok) process.exitCode = 2;
} catch (error) {
  console.log(JSON.stringify({ ok: false, valid: false, proof: "malformed", requires_review: true, problems: [error instanceof Error ? error.message : String(error)] }));
  process.exitCode = 2;
}
