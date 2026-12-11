import { afterEach, expect, test } from "bun:test";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { writeExecutable } from "./support/executable.ts";

const script = resolve(import.meta.dir, "../plugin/skills/ship/scripts/prepare-verifier.ts");
const costlyScript = resolve(import.meta.dir, "../plugin/skills/tdd/scripts/costly-use.ts");
const temps: string[] = [];
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }); });
function git(cwd: string, ...args: string[]) {
  const p = Bun.spawnSync(["git", ...args], { cwd, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_OPTIONAL_LOCKS: "0" } });
  if (p.exitCode) throw new Error(p.stderr.toString());
  return p.stdout.toString().trim();
}
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "verifier-prepare-")); temps.push(dir);
  const shared = join(dir, "shared"); mkdirSync(shared);
  git(shared, "init", "-b", "main"); git(shared, "config", "user.name", "Fixture"); git(shared, "config", "user.email", "fixture@example.test");
  writeFileSync(join(shared, ".gitignore"), "node_modules/\n.env\ncache/deps/\n");
  writeFileSync(join(shared, "app.ts"), "base\n"); git(shared, "add", "."); git(shared, "commit", "-qm", "base");
  const base = git(shared, "rev-parse", "HEAD");
  writeFileSync(join(shared, "app.ts"), "head\n"); git(shared, "commit", "-qam", "head");
  const head = git(shared, "rev-parse", "HEAD");
  const clone = join(dir, "clone"); git(shared, "clone", "--no-hardlinks", shared, clone);
  let worktree = join(dir, "verify-head");
  const recordPath = join(dir, "checkout-record.json");
  const inputsPath = join(dir, "inputs.json"); writeFileSync(inputsPath, "[]");
  const declare = (inputs: string[]) => writeFileSync(inputsPath, JSON.stringify(inputs));
  const args = ["--repo", clone, "--shared", shared, "--head", head, "--base", base, "--record", recordPath, "--inputs", inputsPath];
  const bin = join(dir, "bin"); mkdirSync(bin);
  const fake = resolve(import.meta.dir, "support/fake-ovnfs.ts");
  const gitBin = Bun.which("git")!;
  for (const name of ["ovnfs", "omp"]) writeExecutable(join(bin, name), "bun", `await import(${JSON.stringify(fake)});`);
  symlinkSync(gitBin, join(bin, "git"));
  const env = { ...process.env, PATH: bin, FAKE_OVNFS_ROOT: dir, FAKE_GIT: gitBin,
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  function run(command: string, options = args, gitOverrides?: Record<string, string>) {
    const p = Bun.spawnSync([process.execPath, script, command, ...options], {
      cwd: clone, env: gitOverrides ? { ...env, ...gitOverrides } : env,
    });
    return { code: p.exitCode, record: JSON.parse(p.stdout.toString()) };
  }
  function create(revision = head, inputs: string[] = []) {
    declare(inputs);
    const p = Bun.spawnSync([process.execPath, resolve(import.meta.dir, "../plugin/skills/vstack-worktree/scripts/worktree.ts"), "open",
      "--repo", clone, "--purpose", "verify", "--commit", revision, "--record", recordPath, "--inputs", inputsPath], { env });
    if (p.exitCode) throw new Error(JSON.parse(p.stdout.toString()).error ?? p.stderr.toString());
    worktree = JSON.parse(p.stdout.toString()).path;
  }
  const snapshot = (repo: string) => [git(repo, "rev-parse", "HEAD"), git(repo, "status", "--porcelain=v1", "--untracked-files=all"), readFileSync(join(repo, ".git/index"))];
  return { dir, shared, clone, get worktree() { return worktree; }, recordPath, inputsPath, declare, base, head, args, env, run, create, snapshot };
}

function preSpawnFixture() {
  const f = fixture();
  const scratch = join(f.dir, "scratch"); mkdirSync(scratch);
  const expectedPath = join(scratch, "expected.json");
  const expected = {
    head_sha: f.head, base_sha: f.base, patch_id: "a".repeat(40),
    required_steps: ["tests", "picker"], human_needed_steps: [],
  };
  writeFileSync(expectedPath, JSON.stringify(expected));
  const args = [
    "--shared", f.shared, "--scratch-dir", scratch,
    "--session-id", "01a2176c-a619-73a3-bad2-ebd3cd9c7aed", "--expected", expectedPath,
  ];
  const snapshot = () => [f.shared, f.clone].map(repo =>
    readdirSync(repo, { encoding: "utf8", recursive: true }).sort().map(name => {
      const path = join(repo, name);
      const stat = lstatSync(path);
      return [name, stat.mode, stat.isFile() ? readFileSync(path) : null];
    })
  );
  return { ...f, expectedPath, expected, args, snapshot };
}

test.each([
  ["--scratch-dir", "Pass the absolute project Scratch dir"],
  ["--session-id", "Pass the parent Scratch session id"],
])("pre-spawn refuses a missing %s without changing either checkout", (flag, fix) => {
  const f = preSpawnFixture();
  const before = f.snapshot();
  const i = f.args.indexOf(flag);
  const result = f.run("pre-spawn", f.args.toSpliced(i, 2));
  expect(result.code).toBe(2);
  expect(result.record).toMatchObject({ ok: false, error: expect.stringContaining(fix) });
  expect(f.snapshot()).toEqual(before);
});

test("pre-spawn refuses a malformed Scratch session id without changing either checkout", () => {
  const f = preSpawnFixture();
  const before = f.snapshot();
  const i = f.args.indexOf("--session-id");
  const result = f.run("pre-spawn", f.args.toSpliced(i + 1, 1, "invalid-id"));
  expect(result.code).toBe(2);
  expect(result.record).toMatchObject({
    ok: false,
    error: expect.stringMatching(/Pass the parent Scratch session id with --session-id.*valid PI_SESSION_ID/),
  });
  expect(f.snapshot()).toEqual(before);
});

test.each([
  ["malformed expected record", () => "{", ["Write expected.json as a valid JSON object"]],
  ["missing human-needed declaration", ({ expected }: ReturnType<typeof preSpawnFixture>) =>
    JSON.stringify({ ...expected, human_needed_steps: undefined }), ["Set human_needed_steps", "Use [] when none need a human answer"]],
  ["required human answer", ({ expected }: ReturnType<typeof preSpawnFixture>) =>
    JSON.stringify({ ...expected, human_needed_steps: ["picker"] }), ['"picker"', "Revise the proof plan under the existing proof and waiver rules"]],
] as const)("pre-spawn refuses %s without changing either checkout", (_case, contents, fixes) => {
  const f = preSpawnFixture();
  writeFileSync(f.expectedPath, contents(f));
  const before = f.snapshot();
  const result = f.run("pre-spawn", f.args);
  expect(result.code).toBe(2);
  expect(result.record.ok).toBe(false);
  for (const fix of fixes) expect(result.record.error).toContain(fix);
  expect(f.snapshot()).toEqual(before);
});

test.each([
  ["head", false],
  ["base", false],
  ["head", true],
] as const)("pre-spawn refuses a clone-only %s commit with Git overrides=%s", (role, overrideGit) => {
  const f = preSpawnFixture();
  git(f.clone, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "--allow-empty", "-qm", "clone only");
  const cloneOnly = git(f.clone, "rev-parse", "HEAD");
  writeFileSync(f.expectedPath, JSON.stringify({ ...f.expected, [`${role}_sha`]: cloneOnly }));
  const overrides = overrideGit ? { GIT_DIR: join(f.clone, ".git"), GIT_WORK_TREE: f.shared } : undefined;
  const before = f.snapshot();
  const result = f.run("pre-spawn", f.args, overrides);
  expect(result.code).toBe(2);
  expect(result.record).toMatchObject({
    ok: false,
    error: expect.stringContaining(`Fetch the ${role} commit ${cloneOnly} into the Shared checkout`),
  });
  expect(f.snapshot()).toEqual(before);
});

test("pre-spawn accepts a complete assignment without changing either checkout", () => {
  const f = preSpawnFixture();
  const before = f.snapshot();
  const result = f.run("pre-spawn", f.args);
  expect(result.code).toBe(0);
  expect(result.record).toMatchObject({ ok: true, head_sha: f.head, base_sha: f.base });
  expect(f.snapshot()).toEqual(before);
});

test("a ready ordinary plan can dispatch once without a launch approval", () => {
  const f = preSpawnFixture();
  const ledger = join(f.dir, "costly.sqlite");
  expect(Bun.spawnSync([process.execPath, costlyScript, "init", ledger]).exitCode).toBe(0);
  const plan = join(f.dir, "uses.json");
  writeFileSync(plan, JSON.stringify([
    { crew: "delivery/pr-7", step: "tests", activity: "suite", identity: "bun test", triggers: [], seconds: 300 },
    { crew: "delivery/pr-7", step: "picker", activity: "local check", identity: "localhost fixture", triggers: [], seconds: 5 },
  ]));
  const args = [...f.args, "--ledger", ledger, "--uses", plan];
  const preview = f.run("plan-dispatch", args);
  expect(preview).toMatchObject({ code: 0, record: { ok: true, ready: true, uncovered: [] } });
  expect(typeof preview.record.token).toBe("string");
  expect(existsSync(ledger)).toBe(true);
  const claim = [...args, "--token", preview.record.token];
  expect(f.run("claim-dispatch", claim)).toMatchObject({ code: 0, record: { ok: true, dispatch: expect.any(String) } });
  expect(f.run("claim-dispatch", claim)).toMatchObject({ code: 2, record: { ok: false, code: "already-dispatched" } });
});

test("a required plan dispatches with named optional uses but only eligible optional activities can run", () => {
  const f = deliveryFixture();
  const required = proofUse(5);
  const ordinary = proofUse(300, { step: "optional-local" });
  const covered = proofUse(10, { step: "optional-covered", triggers: ["account"] });
  const held = proofUse(301, { step: "optional-held" });
  expect(f.action("approve", answer([allowance(covered, 1)])).code).toBe(0);
  const plan = f.ready([required], f.head, [ordinary, covered, held]);
  expect(plan.preview).toMatchObject({
    code: 0, record: { ready: true, uncovered: [], decisions: [{ use: required }], optional: {
      uncovered: [{ use: held }], decisions: [
        { use: ordinary, status: "ordinary" }, { use: covered, status: "covered" }, { use: held, status: "approval-needed" },
      ],
    } },
  });

  const optionalPath = plan.args.at(-1)!;
  writeFileSync(optionalPath, JSON.stringify([ordinary, { ...covered, identity: "different account" }, held]));
  expect(plan.dispatch()).toMatchObject({ code: 2, record: { code: "plan-changed" } });
  writeFileSync(optionalPath, JSON.stringify([ordinary, covered, held]));
  const { code, record } = plan.dispatch();
  expect(code).toBe(0);
  const claim = (use: ReturnType<typeof proofUse>) => f.action("claim", { dispatch: record.dispatch, phase: "initial", use });
  expect(claim(required)).toMatchObject({ code: 0, record: { status: "ordinary" } });
  expect(claim(ordinary)).toMatchObject({ code: 0, record: { status: "ordinary" } });
  expect(claim(covered)).toMatchObject({ code: 0, record: { remaining: 0 } });
  expect(claim(held)).toMatchObject({ code: 2, record: { code: "optional-held" } });
  expect(f.action("approve", answer([allowance(held, 1, null, true)], "fixture-flow/later-optional")).code).toBe(0);
  expect(claim(held)).toMatchObject({ code: 2, record: { code: "optional-held" } });
  expect(claim({ ...ordinary, identity: "undeclared candidate" })).toMatchObject({ code: 2, record: { code: "plan-changed" } });
});

function deliveryFixture(initialize = true) {
  const f = preSpawnFixture();
  const ledger = join(f.dir, "costly.sqlite");
  let next = 0;
  const write = (value: unknown) => {
    const path = join(f.dir, `${next++}.json`);
    writeFileSync(path, JSON.stringify(value));
    return path;
  };
  const costly = (command: string, value?: unknown) => [
    process.execPath, costlyScript, command, ledger, ...(value === undefined ? [] : [write(value)]),
  ];
  const parse = (code: number, stdout: string) => ({ code, record: JSON.parse(stdout) });
  const action = (command: string, value?: unknown) => {
    const p = Bun.spawnSync(costly(command, value));
    return parse(p.exitCode, p.stdout.toString());
  };
  const race = async (...requests: unknown[]) => {
    const processes = requests.map(value => Bun.spawn(costly("claim", value), { stdout: "pipe" }));
    return Promise.all(processes.map(async p => parse(await p.exited, await new Response(p.stdout).text())));
  };
  const ready = (uses: ReturnType<typeof proofUse>[], head = f.head, optional?: ReturnType<typeof proofUse>[]) => {
    const expected = write({ ...f.expected, head_sha: head, required_steps: [...new Set(uses.map(u => u.step))] });
    const args = [...f.args.slice(0, -2), "--expected", expected, "--ledger", ledger, "--uses", write(uses)];
    if (optional) args.push("--optional-uses", write(optional));
    const preview = f.run("plan-dispatch", args);
    return { args, expected, preview, dispatch: () => f.run("claim-dispatch", [...args, "--token", preview.record.token]) };
  };
  if (initialize) expect(action("init")).toMatchObject({ code: 0, record: { ok: true } });
  return { ...f, ledger, costly, action, race, ready };
}

const proofUse = (seconds: number | null, overrides: Partial<{
  crew: string; step: string; activity: string; identity: string; triggers: string[];
}> = {}) => ({
  crew: "delivery/pr-12", step: "proof", activity: "local tests", identity: "bun test tests/boundary.test.ts",
  triggers: [] as string[], seconds, ...overrides,
});
const allowance = (use: ReturnType<typeof proofUse>, attempts: number, max_seconds: number | null = null, covers_duration = false) =>
  ({ use, attempts, covers_duration, max_seconds });
const answer = (allowances: ReturnType<typeof allowance>[], source = "fixture-flow/answer-1") =>
  ({ channel: "flow", decision: "approved", answer: source, allowances });

test("fresh ledger initialization permits only one concurrent creator", async () => {
  const f = deliveryFixture(false);
  expect(f.action("preview", [proofUse(5)])).toMatchObject({ code: 2, record: { code: "ledger-missing" } });
  const starts = Array.from({ length: 2 }, () => Bun.spawn(f.costly("init"), { stdout: "pipe" }));
  const results = await Promise.all(starts.map(async p => ({ code: await p.exited, record: await new Response(p.stdout).json() })));
  expect(results).toContainEqual({ code: 0, record: { ok: true } });
  expect(results.find(result => result.code === 2)).toMatchObject({ record: { code: "ledger-exists" } });
  expect(f.action("preview", [proofUse(5)])).toMatchObject({ code: 0, record: { ready: true } });
});

test("the same interactive answer and spent claim stay held after the run ledger disappears", () => {
  const f = deliveryFixture();
  const use = proofUse(5, { triggers: ["account"] });
  const approval = answer([allowance(use, 1)]);
  const request = { attempt: "same run execution", use };
  expect(f.action("approve", approval)).toMatchObject({ code: 0, record: { recorded: true } });
  const claimed = f.action("claim", request);
  expect(claimed).toMatchObject({ code: 0, record: { remaining: 0 } });
  expect(f.action("init")).toMatchObject({ code: 2, record: { code: "ledger-exists" } });
  const plan = f.ready([proofUse(5)]);
  expect(plan.preview).toMatchObject({ code: 0, record: { ready: true } });
  renameSync(f.ledger, `${f.ledger}.original`);

  const missing = { code: 2, record: { code: "ledger-missing" } };
  expect(f.action("preview", [use])).toMatchObject(missing);
  expect(f.run("plan-dispatch", plan.args)).toMatchObject(missing);
  expect(plan.dispatch()).toMatchObject(missing);
  expect(f.action("claim", request)).toMatchObject(missing);
  expect(f.action("measure", { claim: claimed.record.claim, seconds: 5 })).toMatchObject(missing);
  expect(f.action("approve", approval)).toMatchObject(missing);
  expect(existsSync(f.ledger)).toBe(false);

  renameSync(`${f.ledger}.original`, f.ledger);
  expect(f.action("approve", approval)).toMatchObject({ code: 0, record: { recorded: false } });
  expect(f.action("claim", request)).toMatchObject({ code: 2, record: { code: "already-claimed" } });
});

test("duration approval bounded by starts accepts longer estimates without inventing a time cap", () => {
  const f = deliveryFixture();
  const use = proofUse(330);
  const approval = answer([allowance(use, 2, null, true)]);
  expect(f.action("approve", approval)).toMatchObject({ code: 0, record: { recorded: true } });
  expect(f.action("claim", { attempt: "first", use })).toMatchObject({ code: 0, record: { status: "covered", remaining: 1 } });
  expect(f.action("claim", { attempt: "second", use: { ...use, seconds: 421 } })).toMatchObject({
    code: 0, record: { status: "covered", remaining: 0 },
  });
  expect(f.action("approve", approval)).toMatchObject({ code: 0, record: { recorded: false } });
  expect(f.action("claim", { attempt: "third", use })).toMatchObject({ code: 2, record: { code: "approval-needed" } });
});

test.each([0, 60])("an account grant capped at %i seconds requires a known duration before a claim", maxSeconds => {
  const f = deliveryFixture();
  const use = proofUse(null, { triggers: ["account"] });
  expect(f.action("approve", answer([allowance({ ...use, seconds: maxSeconds }, 1, maxSeconds)])).code).toBe(0);
  const attempt = "account";
  const held = { code: 2, record: { code: "approval-needed", reasons: ["account"], approval: null } };
  expect(f.action("claim", { attempt, use })).toMatchObject(held);
  expect(f.action("claim", { attempt, use: { ...use, seconds: maxSeconds + 1 } })).toMatchObject(held);
  expect(f.action("claim", { attempt, use: { ...use, seconds: maxSeconds } })).toMatchObject({
    code: 0, record: { status: "covered", measure: false, remaining: 0 },
  });
});

test("an uncapped account-only grant permits measurement but cannot cover a later Costly duration", () => {
  const f = deliveryFixture();
  const use = proofUse(null, { triggers: ["account"] });
  expect(f.action("approve", answer([allowance({ ...use, seconds: 5 }, 2)])).code).toBe(0);
  const initial = f.action("claim", { attempt: "account", use });
  expect(initial).toMatchObject({ code: 0, record: { measure: true, remaining: 1 } });
  expect(f.action("measure", { claim: initial.record.claim, seconds: 301 })).toMatchObject({
    code: 0, record: { costly_on_duration: true },
  });
  expect(f.action("claim", { attempt: "later", use: { ...use, seconds: 5 } })).toMatchObject({
    code: 2, record: { code: "approval-needed", reasons: ["account", "duration"] },
  });
  expect(f.action("approve", answer([allowance(use, 1, 301, true)], "fixture-flow/answer-2")).code).toBe(0);
  expect(f.action("claim", { attempt: "later", use: { ...use, seconds: 302 } })).toMatchObject({
    code: 2, record: { code: "approval-needed", elapsed_seconds: 301, reasons: ["account", "duration"] },
  });
  expect(f.action("claim", { attempt: "later", use })).toMatchObject({
    code: 0, record: { status: "covered", elapsed_seconds: 301, measure: false, remaining: 0 },
  });
});

test.each([180, 181, 300, 301])("the Private MCP proof classifies a %i-second command at the shared cutoff", seconds => {
  const dir = mkdtempSync(join(tmpdir(), "private-mcp-proof-")); temps.push(dir);
  const clock = join(dir, "clock.ts");
  writeFileSync(clock, `const clock = [0, ${seconds * 1000}, 0, 301_000]; Date.now = () => clock.shift() ?? 0;`);
  const checkout = resolve(import.meta.dir, "..");
  const script = join(checkout, ".omp/skills/verify-vstack/scripts/private-mcp.ts");
  const evidence = join(dir, "evidence");
  const bin = join(dir, "bin"); mkdirSync(bin);
  for (const name of ["omp", "git"]) {
    writeExecutable(join(bin, name), "sh", `[ "$#" = 1 ] && [ "$1" = --version ] || exit 2\necho "${name} fixture"`);
  }
  const proc = Bun.spawnSync([process.execPath, "--preload", clock, script, checkout, evidence], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
  expect(proc.exitCode).toBe(1);
  const result = JSON.parse(proc.stdout.toString());
  expect(result.error).toContain("Costly seam");
  expect(result.commands.map((command: { name: string }) => command.name))
    .toEqual(seconds === 301 ? ["omp-version"] : ["omp-version", "git-version"]);
  expect(JSON.parse(readFileSync(result.commands[0].path, "utf8"))).toMatchObject({ duration_ms: seconds * 1000, exit_code: 0, stdout: "omp fixture\n" });
});

test("dispatch groups only the over-limit and non-time uses, without accepting non-consent", () => {
  const f = deliveryFixture();
  const local = [180, 181, 299, 300, 301].map(seconds => proofUse(seconds, { activity: `fixture ${seconds}` }));
  const other = ["service", "credential", "account", "paid-quota"].map(trigger =>
    proofUse(10, { activity: trigger, identity: `fixture:${trigger}`, triggers: [trigger] }));
  const plan = f.ready([...local, ...other]);
  expect(plan.preview).toMatchObject({ code: 0, record: { ok: true, ready: false } });
  expect(plan.preview.record.decisions.map((d: { status: string }) => d.status)).toEqual([
    "ordinary", "ordinary", "ordinary", "ordinary", "approval-needed",
    "approval-needed", "approval-needed", "approval-needed", "approval-needed",
  ]);
  expect(plan.preview.record.uncovered.map((d: { reasons: string[] }) => d.reasons)).toEqual([
    ["duration"], ["service"], ["credential"], ["account"], ["paid-quota"],
  ]);
  const approval = answer([allowance(local[4], 1, 320, true)]);
  for (const decision of ["pending", "declined", "cancelled", "timeout", "empty", "unavailable"]) {
    expect(f.action("approve", { ...approval, decision })).toMatchObject({ code: 2, record: { code: "no-consent" } });
  }
  expect(f.action("approve", { ...approval, channel: "headless" })).toMatchObject({ code: 2, record: { code: "no-consent" } });
  expect(existsSync(f.ledger)).toBe(true);
  expect(plan.dispatch()).toMatchObject({ code: 2, record: { ok: false, code: "uses-held" } });
  expect(f.action("claim", { dispatch: plan.expected, phase: "initial", use: local[4] }))
    .toMatchObject({ code: 2, record: { code: "plan-changed" } });
});

test("an unmeasured local use runs once for measurement and a later use holds after crossing the cutoff", () => {
  const f = deliveryFixture();
  const use = proofUse(null);
  const initial = f.action("claim", { attempt: "red", use });
  expect(initial).toMatchObject({ code: 0, record: { ok: true, status: "ordinary", measure: true } });
  expect(f.action("claim", { attempt: "red", use })).toMatchObject({ code: 2, record: { code: "already-claimed" } });
  expect(f.ready([use]).preview.record).toMatchObject({ ready: false, decisions: [{ status: "measurement-pending" }] });
  expect(f.action("measure", { claim: initial.record.claim, seconds: 301 })).toMatchObject({ code: 0, record: { costly_on_duration: true } });
  expect(f.action("measure", { claim: initial.record.claim, seconds: 300 }).code).toBe(2);
  expect(f.action("claim", { attempt: "green", use: { ...use, seconds: 180 } })).toMatchObject({
    code: 2, record: { code: "approval-needed", elapsed_seconds: 301, reasons: ["duration"] },
  });
  const plan = f.ready([use]);
  expect(plan.dispatch()).toMatchObject({ code: 2, record: { code: "uses-held", uncovered: [{ elapsed_seconds: 301 }] } });
});

test("approval survives preview, refused preparation, resume and a changed head without expanding its scope", () => {
  const f = deliveryFixture();
  const use = proofUse(301);
  const paid = proofUse(10, { activity: "paid case", identity: "fixture account A, scenario B", triggers: ["paid-quota"] });
  const approval = answer([allowance(use, 2, 320, true), allowance(paid, 1)]);
  expect(f.action("approve", approval)).toMatchObject({ code: 0, record: { recorded: true } });
  expect(f.action("approve", approval)).toMatchObject({ code: 0, record: { recorded: false } });
  expect(f.action("approve", answer([allowance(use, 3, 320, true)]))).toMatchObject({ code: 2, record: { code: "answer-changed" } });

  const refused = f.ready([use, paid]);
  const refusedExpected = refused.args[refused.args.indexOf("--expected") + 1];
  writeFileSync(refusedExpected, JSON.stringify({ ...f.expected, required_steps: ["proof"], human_needed_steps: ["proof"] }));
  expect(refused.dispatch()).toMatchObject({ code: 2, record: { error: expect.stringContaining("need a human answer") } });
  expect(f.action("preview", [use, paid]).record.decisions.map((d: { approval: { remaining: number } }) => d.approval.remaining)).toEqual([2, 1]);

  const first = f.ready([use, paid]);
  const dispatched = first.dispatch();
  expect(dispatched).toMatchObject({ code: 0, record: { ok: true } });
  const dispatch = dispatched.record.dispatch;
  expect(f.action("claim", { dispatch, phase: "initial", use: { ...use, identity: "different command" } }))
    .toMatchObject({ code: 2, record: { code: "plan-changed" } });
  expect(f.action("claim", { dispatch, phase: "recovery", use })).toMatchObject({ code: 2, record: { code: "no-initial-use" } });
  expect(f.action("claim", { dispatch, phase: "initial", use })).toMatchObject({
    code: 0, record: { status: "covered", remaining: 1, approval: { answer: "fixture-flow/answer-1", attempts: 2 } },
  });
  expect(f.action("claim", { dispatch, phase: "initial", use })).toMatchObject({ code: 2, record: { code: "already-claimed" } });
  git(f.shared, "commit", "--allow-empty", "-qm", "new head");
  const head = git(f.shared, "rev-parse", "HEAD");
  const changed = [
    { ...use, crew: "delivery/pr-13" }, { ...use, step: "other-step" }, { ...use, activity: "other activity" },
    { ...use, identity: "other command or destination" }, { ...use, seconds: 321 }, { ...use, triggers: ["account"] },
  ];
  for (const different of changed) {
    const next = f.ready([different], head).preview;
    expect(next.record).toMatchObject({ ready: false, uncovered: [{ use: different }] });
  }
  const second = f.ready([use], head).dispatch();
  expect(second).toMatchObject({ code: 0, record: { ok: true } });
  expect(f.action("claim", { dispatch: second.record.dispatch, phase: "initial", use }))
    .toMatchObject({ code: 0, record: { remaining: 0 } });
  expect(f.action("claim", { dispatch, phase: "recovery", use }))
    .toMatchObject({ code: 2, record: { code: "approval-needed" } });
  expect(f.ready([use, paid], head).preview.record).toMatchObject({
    ready: false, uncovered: [{ use }], decisions: [{ status: "approval-needed" }, { status: "covered" }],
  });
});

test("a changed dispatch plan requires a new preview and the same approved use cannot be double-spent", async () => {
  const f = deliveryFixture();
  const use = proofUse(5, { triggers: ["credential"] });
  const first = f.ready([use]);
  const usePath = first.args.at(-1)!;
  writeFileSync(usePath, JSON.stringify([{ ...use, identity: "changed target" }]));
  expect(first.dispatch()).toMatchObject({ code: 2, record: { code: "plan-changed" } });
  expect(f.action("approve", answer([allowance(use, 1)])).code).toBe(0);
  const requests = [f.ready([use]), f.ready([use])].map(plan => {
    const { code, record } = plan.dispatch();
    expect(code).toBe(0);
    return { dispatch: record.dispatch, phase: "initial", use };
  });
  const results = await f.race(...requests);
  expect(results.map(result => result.code).sort()).toEqual([0, 2]);
  expect(results.find(result => result.code === 0)?.record).toMatchObject({ remaining: 0 });
  expect(results.find(result => result.code === 2)?.record).toMatchObject({ code: "approval-needed" });
});

test("one in-attempt recovery per dispatch and step cannot spend a second activity's allowance", () => {
  const f = deliveryFixture();
  const use = proofUse(5, { triggers: ["account"] });
  const second = { ...use, activity: "second activity" };
  const otherStep = { ...use, step: "other proof step" };
  expect(f.action("approve", answer([allowance(use, 2), allowance(second, 2), allowance(otherStep, 2)])).code).toBe(0);
  const { record } = f.ready([use, second, otherStep]).dispatch();
  const claim = (phase: string, use: ReturnType<typeof proofUse>) => f.action("claim", { dispatch: record.dispatch, phase, use });
  for (const activity of [use, second, otherStep]) expect(claim("initial", activity)).toMatchObject({ code: 0, record: { remaining: 1 } });
  expect(claim("recovery", use)).toMatchObject({ code: 0, record: { remaining: 0 } });
  expect(claim("recovery", use)).toMatchObject({ code: 2, record: { code: "already-claimed" } });
  expect(claim("recovery", second)).toMatchObject({ code: 2, record: { code: "recovery-used" } });
  expect(f.action("preview", [second]).record.decisions[0].approval.remaining).toBe(1);
  expect(claim("recovery", otherStep)).toMatchObject({ code: 0, record: { remaining: 0 } });
});

test("validates an ovnfs head checkout opened and removed through the worktree CLI", () => {
  const f = fixture();
  mkdirSync(join(f.clone, "node_modules"));
  writeFileSync(join(f.clone, "node_modules/input"), "ignored dependency");
  const { env } = f;
  const record = join(f.dir, "checkout.json");
  const checkoutScript = resolve(import.meta.dir, "../plugin/skills/vstack-worktree/scripts/worktree.ts");
  const before = [f.snapshot(f.shared), f.snapshot(f.clone)];
  f.declare(["node_modules/input"]);
  const open = Bun.spawnSync([process.execPath, checkoutScript, "open", "--repo", f.clone, "--purpose", "verify", "--commit", f.head, "--record", record, "--inputs", f.inputsPath], { env });
  expect(open.exitCode).toBe(0);
  const checkout = JSON.parse(open.stdout.toString());
  for (const key of ["backend", "fallback", "fallbackReason", "cloned", "branch", "branchCreated"]) {
    expect(checkout).not.toHaveProperty(key);
  }
  const args = ["--repo", f.clone, "--shared", f.shared, "--head", f.head, "--base", f.base, "--record", record, "--inputs", f.inputsPath];
  const result = f.run("clean-head", args);
  expect(result.code).toBe(0);
  expect(result.record.worktree).toBe(realpathSync(checkout.path));
  expect(readFileSync(join(checkout.path, "app.ts"), "utf8")).toBe("head\n");
  expect(git(f.clone, "worktree", "list", "--porcelain")).not.toContain(checkout.path);
  expect([f.snapshot(f.shared), f.snapshot(f.clone)]).toEqual(before);
  const removal = Bun.spawnSync([process.execPath, checkoutScript, "remove", "--record", record], { env });
  expect(removal.exitCode).toBe(0);
  expect(existsSync(checkout.path)).toBe(false);
});

test("preflight refuses missing or same Shared checkout without mutation", () => {
  const f = fixture(); const before = f.snapshot(f.clone);
  for (const args of [f.args.filter((_, i) => i !== 2 && i !== 3), f.args.map(x => x === f.shared ? f.clone : x)]) {
    const r = f.run("preflight", args);
    expect(r.code).toBe(2); expect(r.record.verdict).toBe("REFUSED");
    expect(r.record.notes.join(" ")).toContain("Shared checkout");
    expect(r.record.patch_id).toBeNull(); expect(f.snapshot(f.clone)).toEqual(before);
    expect(existsSync(f.worktree)).toBe(false);
  }
});

test.each([true, false])("preflight refuses missing clone inputs before checkout creation, present in Shared checkout=%s", sharedHasInput => {
  const f = fixture();
  if (sharedHasInput) writeFileSync(join(f.shared, ".env"), "TOKEN=local");
  f.declare([".env"]);
  const before = [f.snapshot(f.shared), f.snapshot(f.clone)];
  const result = f.run("preflight");
  expect(result.code).toBe(2);
  expect(result.record).toMatchObject({ verdict: "REFUSED", base_sha: f.base, head_sha: f.head, evidence: [], proof_steps: [] });
  expect(result.record.patch_id).toMatch(/^[a-f0-9]{40}$/);
  const notes = result.record.notes.join(" ");
  expect(notes).toContain(".env");
  expect(notes).toContain("Isolated clone");
  if (sharedHasInput) {
    expect(notes).toContain("did not carry");
    expect(notes).toMatch(/restore.*stop declaring/);
  } else {
    expect(notes).toContain("missing from the Shared checkout");
    expect(notes).not.toContain("did not carry");
  }
  expect(notes).not.toContain("worktree.clone");
  expect(existsSync(f.recordPath)).toBe(false);
  expect(existsSync(join(f.dir, "calls.jsonl"))).toBe(false);
  expect([f.snapshot(f.shared), f.snapshot(f.clone)]).toEqual(before);
});

test("preflight canonicalizes aliases and refuses record collisions and invalid commits", () => {
  const f = fixture(); const before = f.snapshot(f.clone);
  const alias = join(f.dir, "alias"); symlinkSync(f.clone, alias);
  const aliased = f.run("preflight", f.args.map(x => x === f.shared ? alias : x));
  expect(aliased.code).toBe(2); expect(aliased.record.notes.join(" ")).toContain("Shared checkout");
  writeFileSync(f.recordPath, "mine");
  expect(f.run("preflight").code).toBe(2);
  expect(readFileSync(f.recordPath, "utf8")).toBe("mine");
  rmSync(f.recordPath);
  const invalid = f.run("preflight", f.args.map(x => x === f.head ? "bad-head" : x));
  expect(invalid.code).toBe(2); expect(invalid.record.verdict).toBe("REFUSED");
  expect(invalid.record.notes.join(" ")).toContain("head");
  expect(f.snapshot(f.clone)).toEqual(before);
});

test("cleanup leaves only the committed tree and declared inputs, including Shared checkout excludes", () => {
  const f = fixture();
  writeFileSync(join(f.shared, ".git/info/exclude"), ".omp/skills/verify-app\n");
  writeFileSync(join(f.clone, "app.ts"), "carried tracked edit\n");
  writeFileSync(join(f.clone, "untracked-source.ts"), "not in head\n");
  git(f.clone, "add", "app.ts");
  const inputs = [".env", ".omp/skills/verify-app", "cache/deps", "node_modules"];
  for (const name of [".omp/skills/verify-app", "cache/deps", "node_modules"]) {
    mkdirSync(join(f.clone, name), { recursive: true });
    writeFileSync(join(f.clone, name, "runtime"), "required runtime input");
  }
  writeFileSync(join(f.clone, ".env"), "TOKEN=local");
  const parentBefore = f.snapshot(f.shared); const cloneBefore = f.snapshot(f.clone);
  f.declare(inputs);
  const preflight = f.run("preflight");
  expect(preflight.code).toBe(0); expect(preflight.record.patch_id).toMatch(/^[a-f0-9]{40}$/);
  f.create(f.head, inputs);
  mkdirSync(join(f.worktree, "cache/deps"), { recursive: true });
  mkdirSync(join(f.worktree, "node_modules/pkg"), { recursive: true });
  mkdirSync(join(f.worktree, ".omp/skills"), { recursive: true });
  const verify = join(f.dir, "private-verify"); mkdirSync(verify); writeFileSync(join(verify, "SKILL.md"), "Drive real app");
  rmSync(join(f.worktree, ".omp/skills/verify-app"), { recursive: true });
  symlinkSync(verify, join(f.worktree, ".omp/skills/verify-app"));
  writeFileSync(join(f.worktree, ".env"), "TOKEN=local");
  writeFileSync(join(f.worktree, "cache/deps/keep"), "dependency");
  writeFileSync(join(f.worktree, "node_modules/pkg/index.js"), "dependency");
  writeFileSync(join(f.worktree, "cache/extra test\nfile.ts"), "not in head");
  cpSync(join(f.clone, "untracked-source.ts"), join(f.worktree, "untracked-source.ts"));
  const result = f.run("clean-head");
  expect(result.code).toBe(0);
  expect(result.record.removed).toEqual(["cache/extra test\nfile.ts", "untracked-source.ts"]);
  expect(existsSync(join(f.worktree, "untracked-source.ts"))).toBe(false);
  expect(readFileSync(join(f.worktree, "cache/deps/keep"), "utf8")).toBe("dependency");
  expect(readFileSync(join(f.worktree, "node_modules/pkg/index.js"), "utf8")).toBe("dependency");
  expect(readFileSync(join(f.worktree, ".env"), "utf8")).toBe("TOKEN=local");
  expect(readFileSync(join(f.worktree, ".omp/skills/verify-app/SKILL.md"), "utf8")).toBe("Drive real app");
  expect(git(f.worktree, "rev-parse", "HEAD")).toBe(f.head);
  expect(git(f.worktree, "status", "--porcelain", "--untracked-files=no")).toBe("");
  expect(readFileSync(join(f.worktree, "app.ts"), "utf8")).toBe("head\n");
  expect(f.snapshot(f.shared)).toEqual(parentBefore); expect(f.snapshot(f.clone)).toEqual(cloneBefore);
});

test("cleanup refuses wrong head, dirty tracked files, and missing records before deleting files", () => {
  for (const kind of ["wrong-head", "dirty", "missing-record"]) {
    const f = fixture();
    if (kind === "missing-record") git(f.clone, "clone", f.clone, f.worktree);
    else f.create(kind === "wrong-head" ? f.base : f.head);
    if (kind === "dirty") writeFileSync(join(f.worktree, "app.ts"), "dirty");
    writeFileSync(join(f.worktree, "extra.ts"), "keep on refusal");
    const parentBefore = f.snapshot(f.shared); const cloneBefore = f.snapshot(f.clone);
    const result = f.run("clean-head");
    expect(result.code).toBe(2); expect(result.record.verdict).toBe("REFUSED");
    expect(result.record.notes.join(" ")).toMatch(/head|tracked|checkout-record/i);
    expect(readFileSync(join(f.worktree, "extra.ts"), "utf8")).toBe("keep on refusal");
    expect(f.snapshot(f.shared)).toEqual(parentBefore); expect(f.snapshot(f.clone)).toEqual(cloneBefore);
  }
});

test("cleanup honors global excludes and the original common-dir exclusions of a Shared linked worktree", () => {
  const f = fixture(); const linked = join(f.dir, "shared-linked");
  git(f.shared, "worktree", "add", "--detach", linked, f.head);
  writeFileSync(join(f.shared, ".git/info/exclude"), "private-link\n");
  const global = join(f.dir, "global-excludes"); writeFileSync(global, "global-input\n");
  for (const input of ["private-link", "global-input"]) writeFileSync(join(f.clone, input), "runtime");
  f.create(f.head, ["private-link", "global-input"]);
  git(f.worktree, "config", "core.excludesFile", global);
  writeFileSync(join(f.worktree, "private-link"), "private");
  writeFileSync(join(f.worktree, "global-input"), "global");
  writeFileSync(join(f.worktree, "extra.ts"), "remove");
  const result = f.run("clean-head", f.args.map(x => x === f.shared ? linked : x));
  expect(result.code).toBe(0); expect(result.record.removed).toEqual(["extra.ts"]);
  expect(readFileSync(join(f.worktree, "private-link"), "utf8")).toBe("private");
  expect(readFileSync(join(f.worktree, "global-input"), "utf8")).toBe("global");
});

test("cleanup refuses nonignored nested repositories and submodules without silently deleting them", () => {
  for (const kind of ["nested", "submodule"]) {
    const f = fixture(); let head = f.head;
    if (kind === "submodule") {
      git(f.clone, "config", "user.name", "Fixture"); git(f.clone, "config", "user.email", "fixture@example.test");
      git(f.clone, "update-index", "--add", "--cacheinfo", `160000,${f.head},nested`);
      git(f.clone, "commit", "-qm", "gitlink"); head = git(f.clone, "rev-parse", "HEAD");
    }
    f.create(head);
    if (kind === "nested") git(f.worktree, "clone", f.shared, "nested");
    const result = f.run("clean-head", f.args.map(x => x === f.head ? head : x));
    expect(result.code).toBe(2); expect(result.record.verdict).toBe("REFUSED");
    expect(result.record.notes.join(" ")).toMatch(/nested|Submodule/);
    expect(existsSync(join(f.worktree, "nested"))).toBe(true);
  }
});

test("cleanup refuses a changed tracked file even when Git marks it assume-unchanged", () => {
  const f = fixture(); f.create();
  git(f.worktree, "update-index", "--assume-unchanged", "app.ts");
  writeFileSync(join(f.worktree, "app.ts"), "hidden dirty\n");
  const result = f.run("clean-head");
  expect(result.code).toBe(2); expect(result.record.notes.join(" ")).toContain("Dirty tracked content");
});

test("cleanup refuses untracked ignore rules that could hide carried source", () => {
  const f = fixture(); f.create();
  mkdirSync(join(f.worktree, "carried"));
  writeFileSync(join(f.worktree, "carried/.gitignore"), "*\n");
  writeFileSync(join(f.worktree, "carried/source.ts"), "must not reach verification");
  const result = f.run("clean-head");
  expect(result.code).toBe(2); expect(result.record.verdict).toBe("REFUSED");
  expect(result.record.notes.join(" ")).toContain("Untracked ignore");
});

test("clone-local exclusions cannot mask untracked ignore rules that hide carried tests", () => {
  const f = fixture();
  f.create();
  const excludes = join(f.worktree, ".git/info/exclude");
  writeFileSync(excludes, "carried/\n");
  mkdirSync(join(f.worktree, "carried"));
  writeFileSync(join(f.worktree, "carried/.gitignore"), "*\n");
  writeFileSync(join(f.worktree, "carried/test.ts"), "must not reach verification");
  const sharedBefore = f.snapshot(f.shared); const cloneBefore = f.snapshot(f.clone);
  const excludesBefore = readFileSync(excludes);
  const result = f.run("clean-head");
  expect(result.code).toBe(2); expect(result.record.verdict).toBe("REFUSED");
  expect(result.record.notes.join(" ")).toContain("Untracked ignore");
  expect(readFileSync(join(f.worktree, "carried/test.ts"), "utf8")).toBe("must not reach verification");
  expect(readFileSync(excludes)).toEqual(excludesBefore);
  expect(f.snapshot(f.shared)).toEqual(sharedBefore); expect(f.snapshot(f.clone)).toEqual(cloneBefore);
  expect(git(f.worktree, "rev-parse", "HEAD")).toBe(f.head);
  expect(git(f.worktree, "status", "--porcelain", "--untracked-files=no")).toBe("");
});

test("cleanup refuses when a declared Verify link disappears after construction", () => {
  const f = fixture();
  writeFileSync(join(f.shared, ".git/info/exclude"), ".omp/skills/verify-app\n");
  const target = join(f.dir, "verify-app"); mkdirSync(target); writeFileSync(join(target, "SKILL.md"), "Drive");
  mkdirSync(join(f.clone, ".omp/skills"), { recursive: true }); symlinkSync(target, join(f.clone, ".omp/skills/verify-app"));
  f.create(f.head, [".omp/skills/verify-app"]);
  rmSync(join(f.worktree, ".omp/skills/verify-app"));
  const result = f.run("clean-head");
  expect(result.code).toBe(2); expect(result.record.verdict).toBe("REFUSED");
  const notes = result.record.notes.join(" ");
  expect(notes).toContain(".omp/skills/verify-app");
  expect(notes).toMatch(/missing.*head checkout/);
  expect(notes).not.toContain("worktree.clone");
  expect(notes).not.toContain("/skill:setup-vstack");
  expect(readFileSync(join(f.clone, ".omp/skills/verify-app/SKILL.md"), "utf8")).toBe("Drive");
});

test("cleanup refuses a linked head even when it shares neither source Git directory", () => {
  const f = fixture();
  const other = join(f.dir, "other");
  git(f.clone, "clone", f.clone, other);
  git(other, "worktree", "add", "--detach", f.worktree, f.head);
  writeFileSync(f.recordPath, JSON.stringify({
    repo: f.clone, name: "head", purpose: "verify", path: f.worktree, removed: false, inputs: [],
    backend: "ovnfs", branch: null,
  }));
  writeFileSync(join(f.worktree, "extra.ts"), "keep on refusal");
  const result = f.run("clean-head");
  expect(result.code).toBe(2); expect(result.record.verdict).toBe("REFUSED");
  expect(result.record.notes.join(" ")).toContain("private Git directory");
  expect(readFileSync(join(f.worktree, "extra.ts"), "utf8")).toBe("keep on refusal");
});

test("cleanup refuses a head path that resolves into either source checkout", () => {
  const f = fixture();
  for (const source of [f.clone, f.shared]) {
    const alias = join(f.dir, "alias");
    symlinkSync(source, alias);
    writeFileSync(f.recordPath, JSON.stringify({
      repo: f.clone, name: "head", purpose: "verify", path: alias, removed: false, inputs: [],
    }));
    writeFileSync(join(source, "extra.ts"), "keep on refusal");
    const result = f.run("clean-head");
    expect(result.code).toBe(2); expect(result.record.verdict).toBe("REFUSED");
    expect(result.record.notes.join(" ")).toContain("outside the isolated clone and Shared checkout");
    expect(readFileSync(join(source, "extra.ts"), "utf8")).toBe("keep on refusal");
    rmSync(alias);
  }
});

test("committed-input construction omits an unrelated active tool cache before validation", () => {
  const f = fixture();
  mkdirSync(join(f.clone, ".ruff_cache")); writeFileSync(join(f.clone, ".ruff_cache/.gitignore"), "*\n");
  writeFileSync(join(f.clone, ".ruff_cache/state"), "unrelated tool state");
  mkdirSync(join(f.clone, "node_modules/pkg"), { recursive: true }); writeFileSync(join(f.clone, "node_modules/pkg/runtime.js"), "runtime");
  writeFileSync(join(f.clone, ".env"), "TOKEN=local");
  writeFileSync(join(f.clone, "app.ts"), "dirty author source\n");
  const before = [f.snapshot(f.shared), f.snapshot(f.clone)];
  f.create(f.head, ["node_modules", ".env"]);
  const result = f.run("clean-head");
  expect(result.code).toBe(0);
  expect(existsSync(join(f.worktree, ".ruff_cache"))).toBe(false);
  expect(readFileSync(join(f.worktree, "node_modules/pkg/runtime.js"), "utf8")).toBe("runtime");
  expect(readFileSync(join(f.worktree, ".env"), "utf8")).toBe("TOKEN=local");
  expect(readFileSync(join(f.worktree, "app.ts"), "utf8")).toBe("head\n");
  expect([f.snapshot(f.shared), f.snapshot(f.clone)]).toEqual(before);
});

test("undeclared ignored source still refuses even under committed ignore rules", () => {
  const f = fixture(); f.create();
  mkdirSync(join(f.worktree, "cache/deps"), { recursive: true });
  writeFileSync(join(f.worktree, "cache/deps/source.ts"), "undeclared hidden source");
  const result = f.run("clean-head");
  expect(result.code).toBe(2); expect(result.record.verdict).toBe("REFUSED");
  expect(result.record.notes.join(" ")).toContain("Undeclared ignored input");
  expect(readFileSync(join(f.worktree, "cache/deps/source.ts"), "utf8")).toBe("undeclared hidden source");
});

test("construction refuses missing declared input and preserves both source repositories", () => {
  const f = fixture(); const before = [f.snapshot(f.shared), f.snapshot(f.clone)];
  expect(() => f.create(f.head, ["node_modules/missing"])).toThrow('Required runtime input "node_modules/missing" is missing');
  expect(existsSync(f.recordPath)).toBe(false);
  expect([f.snapshot(f.shared), f.snapshot(f.clone)]).toEqual(before);
});

test("changed declarations and committed-source declarations cannot widen carried inputs", () => {
  const f = fixture(); f.create();
  f.declare(["cache/deps"]);
  expect(f.run("clean-head").record.notes.join(" ")).toContain("same declared --inputs");
  const other = fixture();
  expect(() => other.create(other.head, ["app.ts"])).toThrow("overlaps committed source");
});

test("preflight refuses a declared input that overlaps committed source at the head commit", () => {
  const f = fixture();
  mkdirSync(join(f.shared, "plugin")); writeFileSync(join(f.shared, "plugin/run.ts"), "committed\n");
  git(f.shared, "add", "."); git(f.shared, "commit", "-qm", "plugin");
  const head = git(f.shared, "rev-parse", "HEAD"); git(f.clone, "fetch", "-q", "origin");
  const args = f.args.map(x => x === f.head ? head : x);
  for (const inputs of [["node_modules", "plugin"], ["plugin/run.ts"], ["plugin/run.ts/cache"]]) {
    f.declare(inputs);
    const result = f.run("preflight", args);
    expect(result.code).toBe(2); expect(result.record.verdict).toBe("REFUSED");
    expect(result.record.notes.join(" ")).toContain(`Runtime input ${JSON.stringify(inputs.at(-1))} overlaps committed source`);
  }
  for (const path of ["node_modules", "plugin/cache"]) mkdirSync(join(f.clone, path), { recursive: true });
  for (const inputs of [["node_modules"], ["node_modules", "plugin/cache"]]) {
    f.declare(inputs);
    const allowed = f.run("preflight", args);
    expect(allowed.code).toBe(0); expect(allowed.record.inputs).toEqual(inputs);
  }
});

test.each(["../outside", ".git/info/exclude", ".", "", "/absolute", "cache//deps"])("preflight refuses unsafe runtime declaration %j", input => {
  const f = fixture(); f.declare([input]);
  const result = f.run("preflight");
  expect(result.code).toBe(2); expect(result.record.verdict).toBe("REFUSED");
  expect(existsSync(f.recordPath)).toBe(false);
});
