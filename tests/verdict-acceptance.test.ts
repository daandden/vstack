import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve(import.meta.dir, "../plugin/skills/ship/scripts/check-verdict.ts");
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const expected = {
  head_sha: "a".repeat(40), base_sha: "b".repeat(40), patch_id: "c".repeat(40),
  required_steps: ["tests", "branch-race-negative", "native-journey"],
  human_needed_steps: [],
};
function passing(verdict = "PASS") {
  return {
    verdict, head_sha: expected.head_sha, base_sha: expected.base_sha, patch_id: expected.patch_id,
    evidence: ["Tests and required journeys passed; logs in verify/run."], notes: [] as string[],
    proof_steps: expected.required_steps.map(id => ({ id, outcome: "passed", evidence: [`verify/run/${id}.log`] })),
  };
}
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "verdict-acceptance-")); dirs.push(dir);
  const recordPath = join(dir, "record.json"), expectedPath = join(dir, "expected.json");
  function check(record: unknown, requirements: unknown = expected) {
    writeFileSync(recordPath, JSON.stringify(record)); writeFileSync(expectedPath, JSON.stringify(requirements));
    const before = readFileSync(recordPath, "utf8");
    const p = Bun.spawnSync([process.execPath, script, expectedPath, recordPath], { stdout: "pipe", stderr: "pipe" });
    expect(readFileSync(recordPath, "utf8")).toBe(before);
    return { code: p.exitCode, result: JSON.parse(p.stdout.toString()) };
  }
  return { check };
}

test("contrary branch-race proof cannot pass in notes or be replaced by a corrective follow-up", () => {
  const { check } = fixture();
  for (const verdict of ["PASS", "PASS+NOTES"]) {
    const record = passing(verdict);
    record.proof_steps[1]!.outcome = "failed";
    record.proof_steps[1]!.evidence = ["verify/run/branch-race.log: a raced branch was committed"];
    record.notes = ["A later guarded run passed; treat the failed negative probe as a note."];
    record.proof_steps.push({ id: "corrective-follow-up", outcome: "passed", evidence: ["verify/follow-up/branch-race.log"] });
    const rejected = check(record);
    expect(rejected.code).toBe(2);
    expect(rejected.result.problems).toContain("Required proof branch-race-negative failed");
    expect(rejected.result.record).toEqual(record);
    const corrected = passing(verdict);
    expect(check(corrected).code).toBe(0);
    expect(check(record).code).toBe(2);
  }
});

test("missing or unavailable native proof blocks both passing headlines despite optional notes", () => {
  const { check } = fixture();
  for (const verdict of ["PASS", "PASS+NOTES"]) {
    const omitted = passing(verdict); omitted.proof_steps.pop();
    omitted.notes = ["Native journey unavailable; local launch succeeded."];
    expect(check(omitted).result.problems).toContain("Missing required proof native-journey");
    const unavailable = passing(verdict);
    unavailable.proof_steps[2]!.outcome = "unavailable";
    unavailable.proof_steps[2]!.evidence = ["verify/run/native.log: required native runtime unavailable"];
    unavailable.notes = omitted.notes;
    expect(check(unavailable).result.problems).toContain("Required proof native-journey unavailable");
  }
});

test("complete proof remains subject to identity, evidence, refusal, and cleanup guards", () => {
  const { check } = fixture();
  expect(check(passing()).code).toBe(0);
  expect(check(passing("PASS+NOTES")).code).toBe(0);
  for (const change of [
    { head_sha: "d".repeat(40) }, { base_sha: "d".repeat(40) }, { patch_id: "d".repeat(40) },
    { evidence: [] }, { notes: "not an array" }, { open_questions: [3] },
    { cleanup_error: "Removal failed; record preserved at verify/run/checkout.json" },
    { cleanup_error: " " }, { cleanup_error: false },
    { verdict: "FAIL" }, { verdict: "DRIFT" }, { verdict: "UNKNOWN" },
  ]) expect(check({ ...passing(), ...change }).code).toBe(2);
  const questions = check({ ...passing(), open_questions: ["Approve the unavailable native substitute?"] });
  expect(questions.result.open_questions).toEqual(["Approve the unavailable native substitute?"]);
  expect(questions.result.requires_review).toBe(true);
  const refused = { verdict: "REFUSED", head_sha: null, base_sha: null, patch_id: null,
    evidence: [], notes: ["Isolation unavailable; enable worktree.clone through setup-vstack."], proof_steps: [] };
  const refusal = check(refused);
  expect(refusal.code).toBe(2);
  expect(refusal.result.valid).toBe(true);
  expect(refusal.result.record).toEqual(refused);
  expect(check({ ...refused, notes: [] }).result.valid).toBe(false);
  expect(check({ ...refused, cleanup_error: "Could not remove the head checkout" }).result.record.verdict).toBe("REFUSED");
});

test("proof coverage comes from the parent, not producer requirements, legacy records, or duplicate outcomes", () => {
  const { check } = fixture();
  const missing = passing(); missing.proof_steps.pop();
  expect(check({ ...missing, required_steps: ["tests", "branch-race-negative"] }).code).toBe(2);
  const { proof_steps: _steps, ...legacy } = passing();
  expect(check(legacy).result.valid).toBe(false);
  const duplicate = passing(); duplicate.proof_steps.push({ ...duplicate.proof_steps[1]!, outcome: "failed" });
  expect(check(duplicate).result.valid).toBe(false);
  for (const proof_steps of [null, {}, [{ id: "tests", outcome: "skipped", evidence: ["log"] }],
    [{ id: "tests", outcome: "passed", evidence: [] }], [{ id: "", outcome: "passed", evidence: ["log"] }]]) {
    expect(check({ ...passing(), proof_steps }).result.valid).toBe(false);
  }
  for (const required_steps of [[], ["tests", "tests"], [""], undefined]) {
    expect(check(passing(), { ...expected, required_steps }).code).toBe(2);
  }
  expect(check(passing(), { ...expected, required_steps: [...expected.required_steps, "new-required-journey"] }).code).toBe(2);
});

function recovered() {
  const record = passing();
  const step = {
    ...record.proof_steps[0]!,
    recovery: {
      earlier_runs: [{ outcome: "stopped", stop_kind: "tool_deadline", evidence: ["verify/run/tests-first.log"] }],
      run: { outcome: "passed", evidence: ["verify/run/tests-recovery.log"] },
      cause: "The tool stopped the suite before it exited.",
      repair: "Removed the outer tool deadline.",
    },
  };
  return { record: { ...record, proof_steps: [step, ...record.proof_steps.slice(1)] }, recovery: step.recovery };
}

test("a passing recovery counts only after a recognized infrastructure stop", () => {
  const { check } = fixture();
  const { record, recovery } = recovered();
  for (const kind of ["tool_deadline", "control_timeout", "host_failure"]) {
    recovery.earlier_runs[0]!.stop_kind = kind;
    const accepted = check(record);
    expect(accepted.code).toBe(0);
    expect(accepted.result.record).toEqual(record);
    expect(accepted.result.requires_review).toBe(true);
  }
  recovery.earlier_runs[0]!.stop_kind = "test_timeout";
  const rejected = check(record);
  expect(rejected.code).toBe(2);
  expect(rejected.result.valid).toBe(false);
  expect(rejected.result.problems).toContain("Proof step tests recovery has an unknown stop kind");
});

test("a proof step cannot claim recovery after two earlier runs", () => {
  const { record, recovery } = recovered();
  recovery.earlier_runs.push({ outcome: "stopped", stop_kind: "host_failure", evidence: ["verify/run/tests-second.log"] });
  const rejected = fixture().check(record);
  expect(rejected.code).toBe(2);
  expect(rejected.result.valid).toBe(false);
  expect(rejected.result.problems).toContain("Proof step tests recovery needs exactly one earlier run");
});

test("a behavioral failure cannot be relabeled as an infrastructure stop", () => {
  const { record, recovery } = recovered();
  recovery.earlier_runs[0]!.outcome = "failed";
  const rejected = fixture().check(record);
  expect(rejected.code).toBe(2);
  expect(rejected.result.valid).toBe(false);
  expect(rejected.result.problems).toContain("Proof step tests recovery needs a stopped earlier run");
});

test("a failed recovery is valid nonpassing proof when the required step and Verdict report failure", () => {
  const { check } = fixture();
  const { record, recovery } = recovered();
  const step = record.proof_steps[0]!;
  recovery.run.outcome = "failed";
  step.outcome = "failed";
  record.verdict = "FAIL";

  const failed = check(record);
  expect(failed.code).toBe(2);
  expect(failed.result.ok).toBe(false);
  expect(failed.result.valid).toBe(true);
  expect(failed.result.problems).toContain("Required proof tests failed");
  expect(failed.result.record).toEqual(record);

  record.verdict = "DRIFT";
  const drift = check(record);
  expect(drift.code).toBe(2);
  expect(drift.result.valid).toBe(false);
  expect(drift.result.problems).toContain("Required proof tests recovery failed; use a FAIL Verdict");
  expect(check(record, { ...expected, required_steps: expected.required_steps.slice(1) }).result.valid).toBe(true);

  const otherStep = record.proof_steps[1]!;
  otherStep.outcome = "unavailable";
  const mixed = check(record);
  expect(mixed.result.valid).toBe(false);
  expect(mixed.result.problems).toContain("Required proof branch-race-negative unavailable; use an UNAVAILABLE Verdict");
  expect(mixed.result.problems).not.toContain("Required proof tests recovery failed; use a FAIL Verdict");
  expect(check({ ...record, verdict: "UNAVAILABLE" }).result.valid).toBe(true);
  otherStep.outcome = "passed";

  step.outcome = "unavailable";
  record.verdict = "UNAVAILABLE";
  const mismatched = check(record);
  expect(mismatched.code).toBe(2);
  expect(mismatched.result.valid).toBe(false);

  for (const verdict of ["PASS", "PASS+NOTES"]) {
    record.verdict = verdict;
    step.outcome = "failed";
    const nonpassing = check(record);
    expect(nonpassing.code).toBe(2);
    expect(nonpassing.result.ok).toBe(false);
    expect(nonpassing.result.valid).toBe(true);

    step.outcome = "passed";
    const contradictory = check(record);
    expect(contradictory.code).toBe(2);
    expect(contradictory.result.valid).toBe(false);
  }
});

test("an unavailable recovery leaves its required step and the Verdict unavailable", () => {
  const { check } = fixture();
  const { record, recovery } = recovered();
  const step = record.proof_steps[0]!;
  recovery.run.outcome = "unavailable";
  step.outcome = "unavailable";
  record.verdict = "UNAVAILABLE";

  const unavailable = check(record);
  expect(unavailable.code).toBe(2);
  expect(unavailable.result.ok).toBe(false);
  expect(unavailable.result.valid).toBe(true);
  expect(unavailable.result.problems).toContain("Required proof tests unavailable");
  expect(unavailable.result.record).toEqual(record);

  step.outcome = "failed";
  record.verdict = "FAIL";
  const mismatched = check(record);
  expect(mismatched.code).toBe(2);
  expect(mismatched.result.valid).toBe(false);

  for (const verdict of ["PASS", "PASS+NOTES"]) {
    record.verdict = verdict;
    step.outcome = "unavailable";
    const nonpassing = check(record);
    expect(nonpassing.code).toBe(2);
    expect(nonpassing.result.ok).toBe(false);

    step.outcome = "passed";
    const contradictory = check(record);
    expect(contradictory.code).toBe(2);
    expect(contradictory.result.valid).toBe(false);
  }

  step.outcome = "unavailable";
  for (const verdict of ["FAIL", "DRIFT"]) {
    record.verdict = verdict;
    const rejected = check(record);
    expect(rejected.code).toBe(2);
    expect(rejected.result.valid).toBe(false);
    expect(rejected.result.problems).toContain("Required proof tests unavailable; use an UNAVAILABLE Verdict");
  }
});

test("an unavailable required step without a rerun is not a product failure", () => {
  const { check } = fixture();
  const record = passing("FAIL");
  record.proof_steps[0]!.outcome = "failed";
  expect(check(record).result.valid).toBe(true);
  expect(check({ ...record, verdict: "DRIFT" }).result.valid).toBe(true);

  record.proof_steps[0]!.outcome = "unavailable";
  record.proof_steps[0]!.evidence = ["Tool deadline stopped the suite; there was no safe run-owned repair."];
  const mislabeled = check(record);
  expect(mislabeled.result.valid).toBe(false);
  expect(mislabeled.result.problems).toContain("Required proof tests unavailable; use an UNAVAILABLE Verdict");

  record.verdict = "UNAVAILABLE";
  const unavailable = check(record);
  expect(unavailable.code).toBe(2);
  expect(unavailable.result.valid).toBe(true);
  expect(unavailable.result.record).toEqual(record);
  expect(check(passing("UNAVAILABLE")).result.valid).toBe(false);
});

test("caller expectations must declare which required proof steps need a human", () => {
  const { check } = fixture();
  const { human_needed_steps: _declaration, ...undeclared } = expected;
  const missing = check(passing(), undeclared);
  expect(missing.code).toBe(2);
  expect(missing.result.valid).toBe(false);
  expect(missing.result.problems[0]).toMatch(/human_needed_steps.*\[\]/);

  for (const human_needed_steps of [null, "tests", [1], ["tests", "tests"]]) {
    const malformed = check(passing(), { ...expected, human_needed_steps });
    expect(malformed.code).toBe(2);
    expect(malformed.result.valid).toBe(false);
    expect(malformed.result.problems[0]).toMatch(/human_needed_steps/);
  }

  const unknown = check(passing(), { ...expected, human_needed_steps: ["approval"] });
  expect(unknown.code).toBe(2);
  expect(unknown.result.valid).toBe(false);
  expect(unknown.result.problems[0]).toMatch(/human_needed_steps.*approval.*required_steps/);

  expect(check(passing(), { ...expected, human_needed_steps: ["native-journey"] }).result.valid).toBe(true);
});

test("an empty patch identity remains valid and optional nonpassing proof does not replace required coverage", () => {
  const { check } = fixture();
  const record = passing();
  record.proof_steps.push({ id: "optional-experiment", outcome: "unavailable", evidence: ["No optional fixture was installed"] });
  expect(check({ ...record, patch_id: "" }, { ...expected, patch_id: "" }).code).toBe(0);
});

test("the real preparation producer returns a migrated refusal, never a passing substitute", () => {
  const prepare = resolve(import.meta.dir, "../plugin/skills/ship/scripts/prepare-verifier.ts");
  const p = Bun.spawnSync([process.execPath, prepare, "preflight"], { stdout: "pipe", stderr: "pipe" });
  expect(p.exitCode).toBe(2);
  const record = JSON.parse(p.stdout.toString());
  expect(record.verdict).toBe("REFUSED");
  expect(record.proof_steps).toEqual([]);
  const refusal = fixture().check(record);
  expect(refusal.code).toBe(2);
  expect(refusal.result.valid).toBe(true);
  expect(refusal.result.record).toEqual(record);
});
