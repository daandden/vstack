import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { writeExecutable } from "./support/executable.ts";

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

test("a complete suite-free Verdict cites caller-owned suite evidence without counting it as proof", () => {
  const { check } = fixture();
  const author_suite = { receipt: "/scratch/suite.json", tested_tree: "d".repeat(40) };
  const requirements = { ...expected, required_steps: ["branch-race-negative", "native-journey"], author_suite };
  const record = passing();
  record.proof_steps.shift();
  const accepted = check(record, requirements);
  expect(accepted.code).toBe(0);
  expect(accepted.result.author_suite).toEqual(author_suite);
  expect(accepted.result.record).toEqual(record);
  expect(check({ ...record, author_suite: { receipt: "producer-claim" } }, requirements).result.author_suite).toEqual(author_suite);

  record.proof_steps.pop();
  const missing = check(record, requirements);
  expect(missing.code).toBe(2);
  expect(missing.result.problems).toContain("Missing required proof native-journey");
  expect(check(passing(), { ...expected, author_suite: { ...author_suite, tested_tree: "not-a-tree" } }).result.valid).toBe(false);
});

const receiptScript = resolve(import.meta.dir, "../plugin/skills/ship/scripts/suite-receipt.ts");
function suiteFixture() {
  const dir = mkdtempSync(join(tmpdir(), "suite-receipt-")); dirs.push(dir);
  const repo = join(dir, "repo"), index = join(dir, "index"), receipt = join(dir, "suite.json");
  mkdirSync(repo);
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  function git(...args: string[]) {
    const p = Bun.spawnSync(["git", ...args], { cwd: repo, env, stdout: "pipe", stderr: "pipe" });
    if (p.exitCode !== 0) throw new Error(p.stderr.toString());
    return p.stdout.toString().trim();
  }
  function commit(name: string, contents: string) {
    writeFileSync(join(repo, name), contents);
    git("add", "--", name); git("commit", "-qm", name);
    return git("rev-parse", "HEAD");
  }
  function run(op: string, data: object, cwd = repo, extraEnv = {}) {
    const request = join(dir, "request.json");
    writeFileSync(request, JSON.stringify({ repo: cwd, index, receipt, ...data }));
    const p = Bun.spawnSync([process.execPath, receiptScript, op, request], { cwd, env: { ...env, ...extraEnv } });
    return { code: p.exitCode, result: p.stdout.length ? JSON.parse(p.stdout.toString()) : p.stderr.toString() };
  }
  function suite(fail = false, scope = "full") {
    return run("run", { branch: "delivery", ...selection([[process.execPath, "-e", fail ? "process.exit(5)" : "console.log(await Bun.file('app').text())"]], scope) });
  }
  let logs = 0;
  function delta(from: string, to: string, scope = "scoped") {
    const checks = [`${scope} check`].map(name => {
      const stdout = join(dir, `delta-${++logs}.stdout`), stderr = join(dir, `delta-${logs}.stderr`);
      writeFileSync(stdout, `${name} passed\n`); writeFileSync(stderr, "");
      return { command: ["bun", "run", scope === "static" ? "typecheck" : "test"], exit_code: 0, stdout, stderr };
    });
    return { from_tree: tree(from), to_tree: tree(to), scope, rationale: `The ${scope} check covers this change.`, checks };
  }
  const tree = (commit: string) => git("rev-parse", `${commit}^{tree}`);
  git("init", "-b", "delivery"); git("config", "user.name", "Fixture"); git("config", "user.email", "fixture@example.test");
  const base = commit("app", "base\n"); git("branch", "target");
  return { base, repo, dir, git, commit, receipt, run, suite, delta, tree, index };
}
const selection = (commands: string[][], scope = "scoped") =>
  ({ commands, scope, rationale: `The ${scope} selection covers the changed app file and its only caller.` });
const pr = "https://code.example/example/project/pull/716";
const stackedPr = "https://code.example/example/project/pull/717";

test("an integrated tree with uncommitted Verify setup binds only the eventual commit plus checked review fixes", () => {
  const f = suiteFixture();
  const integrated = f.commit("app", "feature\n");
  const exact = { receipt: join(f.dir, "integrated-suite.json"), branch: "delivery" };
  expect(f.run("run", { ...exact, ...selection([[process.execPath, "-e", "if ((await Bun.file('app').text()).trim() !== 'feature') process.exit(1)"]]) }).code).toBe(0);
  expect(f.run("bind", { ...exact, commit: integrated }).result.record.bound_commit).toBe(integrated);
  writeFileSync(join(f.repo, "verify.md"), "committed by step 6, not the integration commit\n");
  const gate = f.suite();
  expect(gate.code).toBe(0);
  const tested_tree = gate.result.record.tested_tree;
  expect(tested_tree).not.toBe(f.git("rev-parse", `${integrated}^{tree}`));
  expect(f.run("bind", { commit: integrated }).result.error).toContain("tested tree");
  f.commit("verify.md", "committed by step 6, not the integration commit\n");
  const final = f.commit("review", "review fix\n");
  expect(f.run("bind", { commit: final }).code).toBe(2);
  const reviewed = { ...f.delta(integrated, final, "static"), from_tree: tested_tree };
  expect(f.run("bind", { commit: final, reviewed }).result.record.bound_commit).toBe(final);
  expect(f.run("publish", { branch: "delivery", pr, head: final }).result.record.lineage.pr).toBe(pr);
  const fresh = join(f.dir, "fresh");
  f.git("worktree", "add", "--detach", fresh, final);
  expect(f.run("check", { receipt: undefined, branch: "delivery", pr, head: final }, fresh).result.author_suite).toEqual({ receipt: f.receipt, tested_tree, scope: "full" });
});

test("ship accepts checked repair and clean Code host base updates, not unrelated lineage or commits", () => {
  const f = suiteFixture();
  const bound = f.commit("app", "feature\n");
  expect(f.suite().code).toBe(0);
  expect(f.run("bind", { commit: bound }).code).toBe(0);
  expect(f.run("publish", { branch: "delivery", pr, head: bound }).code).toBe(0);
  const other = f.run("check", { branch: "delivery", pr: stackedPr, head: bound });
  expect(other.code).toBe(2);
  expect(other.result.error).toContain("another PR");
  const rewritten = f.run("check", { branch: "delivery", pr, head: f.base });
  expect(rewritten.code).toBe(2);
  expect(rewritten.result.error).toContain("not an ancestor");
  const failedReceipt = join(f.dir, "failed.json");
  expect(f.run("run", { receipt: failedReceipt, branch: "delivery", ...selection([[process.execPath, "-e", "process.exit(5)"]]) }).result.record.result).toBe("failed");
  expect(f.run("check", { receipt: failedReceipt, branch: "delivery", pr, head: bound }).result.error).toContain("did not pass");

  const repair = f.commit("app", "repaired feature\n");
  expect(f.run("check", { branch: "delivery", pr, head: repair }).result.error).toContain("Unrecorded commit");
  expect(f.run("advance", { branch: "delivery", pr, previous: bound, head: repair, kind: "scoped", reviewed: f.delta(bound, repair) }).code).toBe(0);
  f.git("switch", "target");
  const base = f.commit("upstream", "upstream change\n");
  f.git("switch", "delivery"); f.git("merge", "--no-ff", "--no-edit", base);
  const updated = f.git("rev-parse", "HEAD");
  const evidence = join(f.dir, "update.json");
  writeFileSync(evidence, JSON.stringify({ head: updated, base }));
  expect(f.run("check", { branch: "delivery", pr, head: updated }).result.error).toContain("Unrecorded commit");
  expect(f.run("advance", { branch: "delivery", pr, previous: repair, head: updated, kind: "base-update", base, evidence }).code).toBe(0);
  expect(f.run("check", { receipt: undefined, branch: "delivery", pr, head: updated }).code).toBe(0);
  const later = f.commit("app", "unreviewed feature\n");
  expect(f.run("check", { branch: "delivery", pr, head: later }).result.error).toContain(later);
});

test("a suite run declares gitignored and unignored untracked inputs without testing them as source", () => {
  const f = suiteFixture();
  const head = f.commit(".gitignore", ".omp\n");
  mkdirSync(join(f.repo, ".omp")); writeFileSync(join(f.repo, ".omp", "state"), "runtime\n");
  mkdirSync(join(f.repo, "vendor")); writeFileSync(join(f.repo, "vendor", "lib"), "dependency\n");
  const inputs = join(f.dir, "inputs.json"); writeFileSync(inputs, JSON.stringify([".omp", "vendor"]));
  const gate = f.run("run", { branch: "delivery", inputs, ...selection([[process.execPath, "-e",
    "console.log((await Bun.file('.omp/state').text()) + (await Bun.file('vendor/lib').text()))"]]) });
  expect(gate.code, JSON.stringify(gate.result)).toBe(0);
  expect(gate.result.record.result).toBe("passed");
  expect(gate.result.record.tested_tree).toBe(f.git("rev-parse", `${head}^{tree}`));
  expect(gate.result.record.inputs).toEqual([".omp", "vendor"]);
  expect(readFileSync(gate.result.record.checks[0].stdout, "utf8")).toBe("runtime\ndependency\n\n");
});

test("ship fallback suites read the observed PR head without including or moving dirty Shared files", () => {
  const f = suiteFixture();
  f.commit(".gitignore", "ignored-shadow\n");
  const head = f.commit("app", "published feature\n");
  f.git("switch", "target");
  writeFileSync(join(f.repo, "app"), "staged edit\n"); f.git("add", "app");
  writeFileSync(join(f.repo, "app"), "unstaged edit\n");
  writeFileSync(join(f.repo, "ignored-shadow"), "ignored local edits\n");
  writeFileSync(join(f.repo, "scratch"), "untracked local edits\n");
  const dirty = f.git("status", "--porcelain=v1");
  const indexTree = f.git("write-tree");
  const bin = join(f.dir, "bin"); mkdirSync(bin);
  const fake = resolve(import.meta.dir, "support/fake-ovnfs.ts"), gitBin = Bun.which("git")!;
  symlinkSync(gitBin, join(bin, "git"));
  for (const name of ["ovnfs", "omp"]) writeExecutable(join(bin, name), "bun", `await import(${JSON.stringify(fake)});`);
  const env = { PATH: `${bin}:${process.env.PATH}`, FAKE_OVNFS_ROOT: f.dir, FAKE_GIT: gitBin };
  const inputs = join(f.dir, "inputs.json"); writeFileSync(inputs, "[]");
  const request = { branch: "delivery", pr, head, inputs, checkout: join(f.dir, "exact-head.json"),
    ...selection([[process.execPath, "-e", `
      if (await Bun.file('scratch').exists() || await Bun.file('ignored-shadow').exists()) process.exit(10);
      const contents = await Bun.file('app').text();
      if (contents !== 'published feature\\n') process.exit(11);
      console.log(contents.trim());
    `]]) };
  expect(f.run("check", { receipt: undefined, branch: "delivery", pr, head }).code).toBe(2);
  const result = f.run("fallback", request, f.repo, env);
  expect(result.code, JSON.stringify(result.result)).toBe(0);
  expect(result.result.record.tested_tree).toBe(f.git("rev-parse", `${head}^{tree}`));
  expect(result.result.record.bound_commit).toBe(head);
  expect(result.result.record.lineage.pr).toBe(pr);
  expect(readFileSync(result.result.record.checks[0].stdout, "utf8")).toBe("published feature\n");
  expect(f.run("check", { receipt: undefined, branch: "delivery", pr, head }).code).toBe(0);
  expect(f.git("status", "--porcelain=v1")).toBe(dirty);
  expect(f.git("write-tree")).toBe(indexTree);
  expect(f.git("rev-parse", "HEAD")).toBe(f.base);
  expect(readFileSync(join(f.repo, "app"), "utf8")).toBe("unstaged edit\n");
  expect(readFileSync(join(f.repo, "ignored-shadow"), "utf8")).toBe("ignored local edits\n");
  expect(readFileSync(join(f.repo, "scratch"), "utf8")).toBe("untracked local edits\n");
  expect(existsSync(result.result.checkout.path)).toBe(false);
});

test("scoped checks receive exact arguments and keep them through binding and readback", () => {
  const f = suiteFixture();
  const head = f.commit("args.ts", "console.log(JSON.stringify(Bun.argv.slice(2)));\n");
  const inputs = ["", ":value", " \t ", " padded "];
  const command = [process.execPath, "args.ts", ...inputs];
  const gate = f.run("run", { branch: "delivery", ...selection([command]) });
  expect(gate.code, JSON.stringify(gate.result)).toBe(0);
  expect(JSON.parse(readFileSync(gate.result.record.checks[0].stdout, "utf8"))).toEqual(inputs);
  expect(f.run("bind", { commit: head }).code).toBe(0);
  expect(f.run("publish", { branch: "delivery", pr, head }).code).toBe(0);
  const checked = f.run("check", { branch: "delivery", pr, head });
  expect(checked.result.record).toMatchObject({ scope: "scoped", bound_commit: head, checks: [{ command }] });
});

test("invalid executables and arguments are refused before a check starts", () => {
  const f = suiteFixture();
  for (const command of [[], [""], [" \t"], [null], ["bun\0"], ["bun", 1], ["bun", "a\0b"]]) {
    const refused = f.run("run", { branch: "delivery", ...selection([]), commands: [command] });
    expect(refused.code).toBe(2);
    expect(refused.result.error).toContain("commands argv");
    expect(existsSync(f.receipt)).toBe(false);
  }
});

test("a scoped receipt records its selection and binds a static-only review fix, but not an unproven change", () => {
  const f = suiteFixture();
  const integrated = f.commit("app", "feature\n");
  const gate = f.run("run", { branch: "delivery", ...selection([
    [process.execPath, "-e", "if ((await Bun.file('app').text()).trim() !== 'feature') process.exit(1)"],
    [process.execPath, "-e", "console.log('caller passed')"],
  ]) });
  expect(gate.code, JSON.stringify(gate.result)).toBe(0);
  expect(gate.result.record).toMatchObject({
    version: 2, result: "passed", scope: "scoped", rationale: expect.stringContaining("caller"), inputs: [],
    checks: [{ exit_code: 0 }, { exit_code: 0, command: [process.execPath, "-e", "console.log('caller passed')"] }],
  });
  expect(f.run("bind", { commit: integrated }).code).toBe(0);
  const renamed = f.commit("app", "feature with renamed helper\n");
  const advance = (reviewed: object) => f.run("advance", { branch: "delivery", previous: integrated, head: renamed, kind: "scoped", reviewed });
  const failed = f.delta(integrated, renamed, "static");
  failed.checks[0]!.exit_code = 1;
  expect(advance(failed).result.error).toContain("exited 0");
  expect(advance({ ...f.delta(integrated, renamed, "static"), checks: [] }).result.error).toContain("nonempty");
  expect(advance({ ...f.delta(integrated, renamed), scope: "unlabeled" }).result.error).toContain("full, scoped, or static");
  const log = join(f.dir, "typecheck.log"); writeFileSync(log, "passed\n");
  expect(advance({ from_tree: f.tree(integrated), to_tree: f.tree(renamed), typecheck: log, tests: [log] }).result.error).toContain("scoped, or static");
  expect(advance(f.delta(integrated, renamed, "static")).code).toBe(0);
  expect(f.run("publish", { branch: "delivery", pr, head: renamed }).code).toBe(0);
  const checked = f.run("check", { branch: "delivery", pr, head: renamed });
  expect(checked.result.author_suite).toEqual({ receipt: f.receipt, tested_tree: gate.result.record.tested_tree, scope: "scoped" });
  expect(checked.result.record.later_commits).toMatchObject([{ commit: renamed, reviewed: { scope: "static" } }]);
  const unproven = f.commit("app", "unchecked behavior\n");
  expect(f.run("check", { branch: "delivery", pr, head: unproven }).result.error).toContain(`Unrecorded commit ${unproven}`);

  const { check } = fixture();
  expect(check(passing(), { ...expected, author_suite: checked.result.author_suite }).result.author_suite).toEqual(checked.result.author_suite);
  expect(check(passing(), { ...expected, author_suite: { ...checked.result.author_suite, scope: "partial" } }).result.valid).toBe(false);
});

test("a later command cannot restore changed inputs to earn a passing receipt", () => {
  const f = suiteFixture();
  const gate = f.run("run", { branch: "delivery", ...selection([
    [process.execPath, "-e", "await Bun.write('app', 'generated')"],
    [process.execPath, "-e", "if (await Bun.file('app').text() !== 'generated') process.exit(1)"],
    [process.execPath, "-e", "await Bun.write('app', 'base\\n')"],
  ]) });
  expect(gate).toMatchObject({ code: 2, result: {
    record: { result: "unavailable", checks: [{ exit_code: 0 }] }, error: expect.stringContaining("inputs changed"),
  } });
  expect(gate.result.record.checks).toHaveLength(1);
  expect(readFileSync(join(f.repo, "app"), "utf8")).toBe("generated");
  expect(f.run("bind", { commit: f.base }).result.error).toContain("did not pass");
});

test("a failing check stops the selection, a signal stop is unavailable, and a cut-off run stays incomplete", async () => {
  const f = suiteFixture();
  const head = f.commit("app", "feature\n");
  const marker = join(f.dir, "second-check-ran");
  const failed = f.run("run", { receipt: join(f.dir, "failed.json"), branch: "delivery", ...selection([
    [process.execPath, "-e", "process.exit(3)"], [process.execPath, "-e", `await Bun.write(${JSON.stringify(marker)}, "ran")`],
  ]) });
  expect(failed).toMatchObject({ code: 2, result: { record: { result: "failed", checks: [{ exit_code: 3 }] } } });
  expect(failed.result.record.checks).toHaveLength(1);
  expect(existsSync(marker)).toBe(false);
  const stopped = f.run("run", { receipt: join(f.dir, "stopped.json"), branch: "delivery",
    ...selection([[process.execPath, "-e", "process.kill(process.pid, 'SIGTERM')"]]) });
  expect(stopped).toMatchObject({ code: 2, result: {
    record: { result: "unavailable", checks: [{ exit_code: null, signal: "SIGTERM" }] }, error: expect.stringContaining("SIGTERM"),
  } });

  const cut = join(f.dir, "cut.json"), started = join(f.dir, "check-started"), request = join(f.dir, "cut-request.json");
  writeFileSync(request, JSON.stringify({ repo: f.repo, receipt: cut, branch: "delivery", ...selection([
    [process.execPath, "-e", `await Bun.write(${JSON.stringify(started)}, "started"); await Bun.sleep(2000)`],
  ]) }));
  const cli = Bun.spawn([process.execPath, receiptScript, "run", request], {
    cwd: f.repo, stdout: "ignore", stderr: "ignore", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
  });
  const deadline = Date.now() + 10_000;
  while (!existsSync(started) && Date.now() < deadline) await Bun.sleep(20);
  cli.kill("SIGKILL");
  await cli.exited;
  expect(JSON.parse(readFileSync(cut, "utf8"))).toMatchObject({ version: 2, result: "incomplete", checks: [] });
  expect(f.run("bind", { receipt: cut, commit: head }).result.error).toContain("incomplete");
  for (const receipt of ["failed.json", "stopped.json"]) {
    expect(f.run("bind", { receipt: join(f.dir, receipt), commit: head }).result.error).toContain("did not pass");
  }
  expect(f.run("run", { receipt: cut, branch: "delivery", ...selection([[process.execPath, "-e", ""]]) }).result.error).toContain("fresh attempt path");
});

test("a legacy full-suite receipt keeps its version and legacy review evidence without gaining a scope", () => {
  const f = suiteFixture();
  const bound = f.commit("app", "feature\n");
  const stdout = join(f.dir, "legacy.stdout"), stderr = join(f.dir, "legacy.stderr");
  writeFileSync(stdout, "suite passed\n"); writeFileSync(stderr, "");
  writeFileSync(f.receipt, JSON.stringify({
    version: 1, result: "passed", tested_tree: f.tree(bound), start_commit: bound, lineage: { branch: "delivery" },
    command: ["bun", "run", "test"], stdout, stderr, exit_code: 0, later_commits: [],
  }));
  expect(f.run("bind", { commit: bound }).code).toBe(0);
  const fix = f.commit("app", "review fix\n");
  const advance = (reviewed: object) => f.run("advance", { branch: "delivery", previous: bound, head: fix, kind: "scoped", reviewed });
  expect(advance(f.delta(bound, fix, "static")).result.error).toContain("version 1");
  const typecheck = join(f.dir, "typecheck.log"), testLog = join(f.dir, "tests.log");
  writeFileSync(typecheck, "passed\n"); writeFileSync(testLog, "passed\n");
  expect(advance({ from_tree: f.tree(bound), to_tree: f.tree(fix), typecheck, tests: [testLog, " "] }).result.error).toContain("covering test");
  expect(advance({ from_tree: f.tree(bound), to_tree: f.tree(fix), typecheck, tests: [testLog] }).code).toBe(0);
  expect(f.run("publish", { branch: "delivery", pr, head: fix }).code).toBe(0);
  expect(f.run("check", { branch: "delivery", pr, head: fix }).result.author_suite).toEqual({ receipt: f.receipt, tested_tree: f.tree(bound) });
  const stored = JSON.parse(readFileSync(f.receipt, "utf8"));
  expect(stored).toMatchObject({ version: 1, command: ["bun", "run", "test"] });
  expect(stored).not.toHaveProperty("scope");
});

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

type Step = { id: string; outcome: string; evidence: string[]; blocked_by?: string; recovery?: unknown };
function conclusive(verdict: string) {
  const proof_steps: Step[] = [
    { id: "tests", outcome: "failed", evidence: ["verify/run/readiness.log: the probe exited 3 on the selected workspace"] },
    { id: "branch-race-negative", outcome: "not-run", blocked_by: "tests", evidence: ["Depends on readiness; not started"] },
    { id: "native-journey", outcome: "not-run", blocked_by: "branch-race-negative", evidence: ["Depends on the negative probe; not started"] },
  ];
  return { ...passing(verdict), proof_steps } as Omit<ReturnType<typeof passing>, "proof_steps"> & { proof_steps: Step[]; cleanup_error?: string };
}

test("a conclusive FAIL or DRIFT with dependent not-run steps keeps its Verdict and never passes", () => {
  const { check } = fixture();
  for (const verdict of ["FAIL", "DRIFT"]) {
    const record = conclusive(verdict);
    const kept = check(record);
    expect(kept.code).toBe(2);
    expect(kept.result).toMatchObject({ ok: false, valid: true, proof: "failed", record });
    expect(kept.result.problems).toEqual([
      "Required proof tests failed",
      "Required proof branch-race-negative not-run",
      "Required proof native-journey not-run",
      `Verdict ${verdict} does not pass`,
    ]);
  }
  for (const verdict of ["PASS", "PASS+NOTES"]) {
    const record = conclusive(verdict);
    record.proof_steps[0] = { id: "tests", outcome: "passed", evidence: ["verify/run/tests.log"] };
    record.proof_steps.push({ id: "probe", outcome: "unavailable", evidence: ["Optional probe runtime missing"] });
    record.proof_steps[1] = { ...record.proof_steps[1]!, blocked_by: "probe" };
    const rejected = check(record);
    expect(rejected.code).toBe(2);
    expect(rejected.result.ok).toBe(false);
    expect(rejected.result.problems).toContain("Required proof branch-race-negative not-run");
  }
});

test("a not-run step needs a nonpassing blocking step and no recovery run", () => {
  const { check } = fixture();
  const variants: Array<(record: ReturnType<typeof conclusive>) => void> = [
    record => { delete record.proof_steps[1]!.blocked_by; },
    record => { record.proof_steps[1]!.blocked_by = "missing-step"; },
    record => { record.proof_steps[1]!.blocked_by = "branch-race-negative"; },
    record => { record.proof_steps[1]!.blocked_by = "native-journey"; },
    record => { record.proof_steps[0]!.outcome = "passed"; },
    record => { record.proof_steps[0]!.blocked_by = "native-journey"; },
    record => {
      record.proof_steps[1]!.recovery = {
        cause: "Tool deadline", repair: "Restarted the owned server",
        earlier_runs: [{ outcome: "stopped", stop_kind: "tool_deadline", evidence: ["verify/run/stop.log"] }],
        run: { outcome: "passed", evidence: ["verify/run/rerun.log"] },
      };
    },
  ];
  for (const change of variants) {
    const record = conclusive("FAIL");
    change(record);
    const rejected = check(record);
    expect(rejected.code).toBe(2);
    expect(rejected.result).toMatchObject({ valid: false, proof: "malformed" });
  }
});

test("an independent unavailable required step still outranks a conclusive failure with not-run dependents", () => {
  const { check } = fixture();
  const record = conclusive("FAIL");
  record.proof_steps[2] = { id: "native-journey", outcome: "unavailable", evidence: ["verify/run/native.log: native runtime missing"] };
  const mislabeled = check(record);
  expect(mislabeled.result.valid).toBe(false);
  expect(mislabeled.result.problems).toContain("Required proof native-journey unavailable; use an UNAVAILABLE Verdict");
  record.verdict = "UNAVAILABLE";
  expect(check(record).result).toMatchObject({ valid: true, ok: false, proof: "unavailable", record });
});

test("a failed head checkout removal stays in the record without changing acceptance", () => {
  const { check } = fixture();
  const cleanup_error = "worktree.ts remove failed; record kept at verify/run/checkout.json";
  for (const verdict of ["PASS", "PASS+NOTES"]) {
    const record = { ...passing(verdict), cleanup_error };
    const accepted = check(record);
    expect(accepted.code).toBe(0);
    expect(accepted.result).toMatchObject({ ok: true, valid: true, proof: "passed", problems: [], record });
  }
  for (const verdict of ["FAIL", "DRIFT"]) {
    const record = { ...conclusive(verdict), cleanup_error };
    const rejected = check(record);
    expect(rejected.code).toBe(2);
    expect(rejected.result).toMatchObject({ ok: false, valid: true, proof: "failed", record });
    expect(rejected.result.problems).toEqual(check(conclusive(verdict)).result.problems);
  }
  const incomplete = { ...passing(), cleanup_error };
  incomplete.proof_steps.pop();
  const missing = check(incomplete);
  expect(missing.code).toBe(2);
  expect(missing.result.problems).toContain("Missing required proof native-journey");
  for (const malformed of [7, null, "", "  "]) {
    const rejected = check({ ...passing(), cleanup_error: malformed });
    expect(rejected.code).toBe(2);
    expect(rejected.result).toMatchObject({ valid: false, proof: "malformed" });
  }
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
