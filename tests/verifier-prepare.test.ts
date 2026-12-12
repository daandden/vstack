import { Database } from "bun:sqlite";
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
  mkdirSync(join(f.shared, "scripts"));
  writeFileSync(join(f.shared, "package.json"), JSON.stringify({ scripts: { check: "bun scripts/drive.ts" } }));
  writeFileSync(join(f.shared, "scripts/drive.ts"), "console.log('drive');\n");
  writeFileSync(join(f.shared, "notes.txt"), "unrelated\n");
  git(f.shared, "add", "."); git(f.shared, "commit", "-qm", "proof commands");
  const head = git(f.shared, "rev-parse", "HEAD");
  const scratch = join(f.dir, "scratch"); mkdirSync(scratch);
  const helper = join(f.dir, "verify-skill", "scripts", "controller.ts");
  mkdirSync(join(f.dir, "verify-skill", "scripts"), { recursive: true }); writeFileSync(helper, "export {};\n");
  const expectedPath = join(scratch, "expected.json");
  const expected = {
    head_sha: head, base_sha: f.base, patch_id: "a".repeat(40),
    required_steps: ["tests", "picker"], human_needed_steps: [],
  };
  writeFileSync(expectedPath, JSON.stringify(expected));
  const planPath = join(scratch, "plan.json");
  const plan = {
    target: { paths: ["app.ts", "scripts/drive.ts"] },
    commands: [
      { step: "tests", kind: "script", manifest: "package.json", name: "check" },
      { step: "picker", kind: "path", path: "scripts/drive.ts" },
      { step: "picker", kind: "executable", name: "git" },
      { step: "picker", kind: "helper", path: helper },
    ],
  };
  const writePlan = (value: unknown) => writeFileSync(planPath, JSON.stringify(value));
  writePlan(plan);
  const args = [
    "--shared", f.shared, "--scratch-dir", scratch,
    "--session-id", "01a2176c-a619-73a3-bad2-ebd3cd9c7aed", "--expected", expectedPath, "--plan", planPath,
  ];
  const snapshot = () => [f.shared, f.clone].map(repo =>
    readdirSync(repo, { encoding: "utf8", recursive: true }).sort().map(name => {
      const path = join(repo, name);
      const stat = lstatSync(path);
      return [name, stat.mode, stat.isFile() ? readFileSync(path) : null];
    })
  );
  return { ...f, head, helper, expectedPath, expected, planPath, plan, writePlan, args, snapshot };
}

test("pre-spawn resolves every planned command at the head while unrelated Shared edits survive", () => {
  const f = preSpawnFixture();
  writeFileSync(join(f.shared, "notes.txt"), "staged unrelated\n"); git(f.shared, "add", "notes.txt");
  writeFileSync(join(f.shared, "notes.txt"), "unstaged on top\n");
  writeFileSync(join(f.shared, "scratch.log"), "untracked unrelated\n");
  const before = f.snapshot();
  const result = f.run("pre-spawn", f.args);
  expect(result).toMatchObject({ code: 0, record: {
    ok: true, head_sha: f.head, base_sha: f.base, target: { paths: ["app.ts", "scripts/drive.ts"] },
    commands: [
      { step: "tests", kind: "script", manifest: "package.json", name: "check", resolved: expect.stringContaining(`${f.head}:package.json`) },
      { step: "picker", kind: "path", path: "scripts/drive.ts", resolved: expect.stringContaining(`${f.head}:scripts/drive.ts`) },
      { step: "picker", kind: "executable", name: "git", resolved: realpathSync(Bun.which("git")!) },
      { step: "picker", kind: "helper", path: f.helper, resolved: realpathSync(f.helper) },
    ],
  } });
  expect(f.snapshot()).toEqual(before);
  expect(git(f.shared, "diff", "--cached", "--name-only")).toBe("notes.txt");
  expect(readFileSync(join(f.shared, "notes.txt"), "utf8")).toBe("unstaged on top\n");
});

test.each([
  ["unstaged", (f: ReturnType<typeof preSpawnFixture>) => writeFileSync(join(f.shared, "app.ts"), "uncommitted work\n")],
  ["staged", (f: ReturnType<typeof preSpawnFixture>) => {
    writeFileSync(join(f.shared, "app.ts"), "staged work\n"); git(f.shared, "add", "app.ts");
  }],
  ["untracked", (f: ReturnType<typeof preSpawnFixture>) => {
    f.writePlan({ ...f.plan, target: { paths: ["app.ts", "src/new.ts"] } });
    mkdirSync(join(f.shared, "src")); writeFileSync(join(f.shared, "src/new.ts"), "new work\n");
  }],
] as const)("pre-spawn refuses %s work in the proof target before any Verifier starts", (_case, dirty) => {
  const f = preSpawnFixture();
  dirty(f);
  const before = f.snapshot();
  const result = f.run("pre-spawn", f.args);
  expect(result.code).toBe(2);
  expect(result.record.error).toContain("Commit the proof target");
  expect(result.record).toMatchObject({ ok: false, error: expect.stringContaining("uncommitted work in the proof target") });
  expect(f.snapshot()).toEqual(before);
});

test.each([
  ["short head", { head_sha: "abc1234" }],
  ["missing base", { base_sha: undefined }],
] as const)("pre-spawn refuses a %s SHA before any Verifier starts", (_case, change) => {
  const f = preSpawnFixture();
  writeFileSync(f.expectedPath, JSON.stringify({ ...f.expected, ...change }));
  const result = f.run("pre-spawn", f.args);
  expect(result).toMatchObject({ code: 2, record: { ok: false, error: expect.stringContaining("Set full head_sha and base_sha") } });
});

test("pre-spawn refuses a script present only in the Shared working files", () => {
  const f = preSpawnFixture();
  writeFileSync(join(f.shared, "package.json"), JSON.stringify({ scripts: { check: "bun scripts/drive.ts", readiness: "bun scripts/drive.ts" } }));
  writeFileSync(join(f.shared, "scripts/probe.ts"), "export {};\n");
  for (const [command, fix] of [
    [{ step: "tests", kind: "script", manifest: "package.json", name: "readiness" }, 'script "readiness" is missing from package.json'],
    [{ step: "tests", kind: "path", path: "scripts/probe.ts" }, '"scripts/probe.ts" is not a file'],
  ] as const) {
    f.writePlan({ ...f.plan, commands: [...f.plan.commands, command] });
    const result = f.run("pre-spawn", f.args);
    expect(result.code).toBe(2);
    expect(result.record.error).toContain(f.head);
    expect(result.record).toMatchObject({ ok: false, error: expect.stringContaining(fix) });
  }
});

test("pre-spawn accepts a script that exists only at the requested head", () => {
  const f = preSpawnFixture();
  git(f.shared, "checkout", "-q", "--detach", f.base);
  expect(existsSync(join(f.shared, "package.json"))).toBe(false);
  const result = f.run("pre-spawn", f.args);
  expect(result).toMatchObject({ code: 0, record: { ok: true, head_sha: f.head } });
});

test.each([
  ["unknown kind", (f: ReturnType<typeof preSpawnFixture>) => [...f.plan.commands, { step: "tests", kind: "shell", command: "make proof" }], "kind"],
  ["step outside the required set", (f: ReturnType<typeof preSpawnFixture>) => [...f.plan.commands, { step: "extra", kind: "executable", name: "git" }], '"extra" is not in required_steps'],
  ["required step without a command", (f: ReturnType<typeof preSpawnFixture>) => f.plan.commands.filter(c => c.step !== "tests"), 'required step "tests"'],
  ["missing executable", (f: ReturnType<typeof preSpawnFixture>) => [...f.plan.commands, { step: "tests", kind: "executable", name: "no-such-verify-tool" }], '"no-such-verify-tool" is not on PATH'],
  ["helper inside the checkout", (f: ReturnType<typeof preSpawnFixture>) => [...f.plan.commands, { step: "tests", kind: "helper", path: join(f.shared, "scripts/drive.ts") }], "kind path"],
  ["directory path", (f: ReturnType<typeof preSpawnFixture>) => [...f.plan.commands, { step: "tests", kind: "path", path: "scripts" }], '"scripts" is not a file'],
] as const)("pre-spawn refuses a plan with %s", (_case, commands, fix) => {
  const f = preSpawnFixture();
  f.writePlan({ ...f.plan, commands: commands(f) });
  const result = f.run("pre-spawn", f.args);
  expect(result.code).toBe(2);
  expect(result.record).toMatchObject({ ok: false, error: expect.stringContaining(fix) });
});

test("pre-spawn refuses an executable that resolves only inside the Shared checkout", () => {
  const f = preSpawnFixture();
  const bin = join(f.shared, "node_modules", ".bin"); mkdirSync(bin, { recursive: true });
  writeExecutable(join(bin, "shared-tool"), "sh", "exit 0");
  f.writePlan({ ...f.plan, commands: [...f.plan.commands, { step: "tests", kind: "executable", name: "shared-tool" }] });
  const p = Bun.spawnSync([process.execPath, script, "pre-spawn", ...f.args], { cwd: f.clone, env: { ...f.env, PATH: `${bin}:${f.env.PATH}` } });
  expect(p.exitCode).toBe(2);
  expect(JSON.parse(p.stdout.toString())).toMatchObject({ ok: false, error: expect.stringContaining("resolves inside the Shared checkout") });
});

test("pre-spawn requires an explicit proof plan", () => {
  const f = preSpawnFixture();
  const i = f.args.indexOf("--plan");
  const result = f.run("pre-spawn", f.args.toSpliced(i, 2));
  expect(result).toMatchObject({ code: 2, record: { ok: false, error: expect.stringContaining("--plan") } });
});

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

test("an uncovered optional use does not hold pre-spawn or ordinary required proof", () => {
  const pre = preSpawnFixture();
  const f = deliveryFixture();
  const required = proofUse(301, { step: "tests" });
  const optional = accountUse({ step: "optional-account" });
  const covered = accountUse({ step: "optional-covered", effect: { ...optional.effect, route: "fixture/B" } });
  expect(f.action("approve", answer([allowance(covered, 1)])).code).toBe(0);
  expect(f.action("preview", [required]).record).toMatchObject({ ready: true, uncovered: [] });
  expect(f.action("preview", [covered, optional]).record).toMatchObject({
    ready: false, uncovered: [{ use: optional }], decisions: [{ status: "covered" }, { status: "approval-needed" }],
  });
  expect(pre.run("pre-spawn", pre.args)).toMatchObject({ code: 0, record: { ok: true } });
  expect(f.action("claim", initial(required, "verifier/1", "required"))).toMatchObject({
    code: 0, record: { status: "ordinary", claim: expect.any(String) },
  });
  expect(f.action("claim", initial(required, "verifier/1", "new-id"))).toMatchObject(alreadyClaimed);
  expect(f.action("claim", initial(optional, "verifier/1", "optional"))).toMatchObject(approvalNeeded);
  expect(f.action("claim", initial(covered, "verifier/1", "optional-covered"))).toMatchObject({
    code: 0, record: { remaining: 0 },
  });
});

function deliveryFixture(initialize = true) {
  const dir = mkdtempSync(join(tmpdir(), "costly-uses-")); temps.push(dir);
  const ledger = join(dir, "costly.sqlite");
  let next = 0;
  const write = (value: unknown) => {
    const path = join(dir, `${next++}.json`);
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
  if (initialize) expect(action("init")).toMatchObject({ code: 0, record: { ok: true } });
  return { ledger, costly, action, race };
}

type FixtureEffect = {
  operation: string; service: string | null; route: string | null; resource: string | null; quota: string | null;
};
const proofUse = (seconds: number | null, overrides: Partial<{
  crew: string; step: string; activity: string; command: string; triggers: string[]; effect: FixtureEffect;
}> = {}) => ({
  crew: "delivery/pr-12", step: "proof", activity: "local tests", command: "bun test tests/boundary.test.ts",
  effect: { operation: "run local boundary cases", service: null, route: null, resource: null, quota: null } as FixtureEffect,
  triggers: [] as string[], seconds, ...overrides,
});
type ProofUse = ReturnType<typeof proofUse>;
const accountUse = (overrides: Partial<ProofUse> = {}) => proofUse(5, {
  activity: "account journey", command: "bun drive.ts --acount fixture",
  effect: { operation: "read records", service: "fixture API", route: "fixture/A", resource: "fixture project", quota: "fixture read quota" },
  triggers: ["service", "account", "paid-quota"], ...overrides,
});
const allowance = (use: ProofUse, starts?: number) => (starts === undefined ? { use } : { use, starts });
const answer = (allowances: ReturnType<typeof allowance>[], source = "fixture-flow/answer-1") =>
  ({ channel: "flow", decision: "approved", answer: source, allowances });
const initial = (use: ProofUse, attempt: string, execution: string) => ({ use, attempt, execution, phase: "initial" });
const approvalNeeded = { code: 2, record: { ok: false, code: "approval-needed" } };
const alreadyClaimed = { code: 2, record: { ok: false, code: "already-claimed" } };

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
  const use = accountUse();
  const approval = answer([allowance(use, 1)]);
  const request = { execution: "same run execution", use };
  expect(f.action("approve", approval)).toMatchObject({ code: 0, record: { recorded: true } });
  const claimed = f.action("claim", request);
  expect(claimed).toMatchObject({ code: 0, record: { remaining: 0 } });
  expect(f.action("init")).toMatchObject({ code: 2, record: { code: "ledger-exists" } });
  renameSync(f.ledger, `${f.ledger}.original`);

  const missing = { code: 2, record: { code: "ledger-missing" } };
  expect(f.action("preview", [use])).toMatchObject(missing);
  expect(f.action("claim", request)).toMatchObject(missing);
  expect(f.action("measure", { claim: claimed.record.claim, seconds: 5 })).toMatchObject(missing);
  expect(f.action("approve", approval)).toMatchObject(missing);
  expect(existsSync(f.ledger)).toBe(false);

  renameSync(`${f.ledger}.original`, f.ledger);
  expect(f.action("approve", approval)).toMatchObject({ code: 0, record: { recorded: false } });
  expect(f.action("claim", request)).toMatchObject({ code: 2, record: { code: "already-claimed" } });
});

test("a local command estimated or measured at 301 seconds is ordinary", () => {
  const f = deliveryFixture();
  expect(f.action("preview", [proofUse(301)])).toMatchObject({
    code: 0, record: { ready: true, uncovered: [], decisions: [{ status: "ordinary" }] },
  });
  const unmeasured = proofUse(null);
  const claimed = f.action("claim", { execution: "first", use: unmeasured });
  expect(claimed).toMatchObject({ code: 0, record: { status: "ordinary" } });
  expect(f.action("claim", { execution: "next", use: unmeasured }).code).toBe(0);
  const measurement = { claim: claimed.record.claim, seconds: 301 };
  expect(f.action("measure", measurement)).toMatchObject({ code: 0, record: { seconds: 301 } });
  expect(f.action("measure", measurement)).toMatchObject({ code: 0, record: { seconds: 301 } });
  expect(f.action("measure", { ...measurement, seconds: 302 }).code).toBe(2);
  expect(f.action("preview", [unmeasured]).record).toMatchObject({
    ready: true, decisions: [{ elapsed_seconds: 301, status: "ordinary" }],
  });
  expect(f.action("claim", { execution: "after-measurement", use: proofUse(5) })).toMatchObject({
    code: 0, record: { status: "ordinary", elapsed_seconds: 301 },
  });
});

test("the Private MCP proof continues after 301 measured seconds and keeps its subprocess deadline", () => {
  const dir = mkdtempSync(join(tmpdir(), "private-mcp-proof-")); temps.push(dir);
  const bin = join(dir, "bin"); mkdirSync(bin);
  writeExecutable(join(bin, "omp"), "sh", "test \"$1\" = --version");
  writeExecutable(join(bin, "git"), "sh", "exit 9");
  const clock = join(dir, "clock.ts");
  const deadlineLog = join(dir, "deadlines.jsonl");
  writeFileSync(clock, `
    import { appendFileSync } from "node:fs";
    const clock = [0, 301_000, 0, 1];
    Date.now = () => clock.shift() ?? 0;
    const spawn = Bun.spawnSync;
    Bun.spawnSync = (argv, options) => {
      appendFileSync(${JSON.stringify(deadlineLog)}, JSON.stringify(options.timeout) + "\\n");
      return spawn(argv, options);
    };
  `);
  const checkout = resolve(import.meta.dir, "..");
  const script = join(checkout, ".omp/skills/verify-vstack/scripts/private-mcp.ts");
  const evidence = join(dir, "evidence");
  const proc = Bun.spawnSync([process.execPath, "--preload", clock, script, checkout, evidence], {
    env: { ...process.env, PATH: bin },
  });
  expect(proc.exitCode).toBe(1);
  const result = JSON.parse(proc.stdout.toString());
  expect(result.error).toContain("git-version expected exit 0, observed 9");
  expect(result.commands).toMatchObject([{ name: "omp-version" }, { name: "git-version" }]);
  expect(JSON.parse(readFileSync(result.commands[0].path, "utf8"))).toMatchObject({ duration_ms: 301_000, exit_code: 0 });
  expect(readFileSync(deadlineLog, "utf8").trim().split("\n").map(line => JSON.parse(line))).toEqual([180_000, 180_000]);
});

test("preview groups real effects and the ledger refuses non-consent", () => {
  const f = deliveryFixture();
  const effects = ["service", "credential", "account", "paid-quota"].map(trigger =>
    accountUse({ activity: trigger, triggers: [trigger] }));
  expect(f.action("preview", [proofUse(301), ...effects])).toMatchObject({
    code: 0, record: { ready: false, uncovered: effects.map(use => ({ use, reasons: use.triggers })) },
  });
  const approval = answer(effects.map(use => allowance(use, 1)));
  for (const decision of ["pending", "silence", "declined", "cancelled", "timed-out", "empty", "unavailable"]) {
    expect(f.action("approve", { ...approval, decision })).toMatchObject({ code: 2, record: { code: "no-consent" } });
  }
  expect(f.action("approve", { ...approval, channel: "headless" })).toMatchObject({ code: 2, record: { code: "no-consent" } });
  expect(f.action("approve", { ...approval, answer: "" })).toMatchObject({ code: 2, record: { code: "input" } });
  for (const use of effects) expect(f.action("claim", { execution: use.activity, use })).toMatchObject(approvalNeeded);
});

test("an approval without a start count covers repairs, later attempts, and resume of the same use only", () => {
  const f = deliveryFixture();
  const use = accountUse();
  const approval = answer([allowance(use)]);
  expect(f.action("approve", approval)).toMatchObject({ code: 0, record: { recorded: true } });
  expect(f.action("preview", [use, { ...use, activity: "repair read" }]).record).toMatchObject({ ready: true, decisions: [
    { status: "covered", approval: { answer: approval.answer, starts: null, remaining: null } }, { status: "covered" },
  ] });
  for (const attempt of ["verifier/1", "verifier/2", "verifier/3"]) {
    expect(f.action("claim", initial(use, attempt, attempt))).toMatchObject({ code: 0, record: { status: "covered", remaining: null } });
  }
  const repair = { ...use, crew: "repair/1", step: "tests", command: "bun drive.ts --account fixture" };
  expect(f.action("claim", { execution: "repair check", use: repair })).toMatchObject({ code: 0, record: { status: "covered" } });
  expect(f.action("claim", initial(use, "verifier/1", "verifier/1"))).toMatchObject(alreadyClaimed);
  const otherAccount = { ...use, effect: { ...use.effect, route: "fixture/B" } };
  expect(f.action("claim", initial(otherAccount, "verifier/4", "other account"))).toMatchObject(approvalNeeded);

  const recover = (u: ProofUse, execution: string) => f.action("claim", { ...initial(u, "verifier/1", execution), phase: "recovery" });
  const otherActivity = { ...use, activity: "repair read" };
  expect(f.action("claim", initial(otherActivity, "verifier/1", "other activity")).code).toBe(0);
  expect(recover(use, "recovery-1").code).toBe(0);
  expect(f.action("approve", answer([allowance(use)], "fixture-flow/answer-2")).code).toBe(0);
  expect(recover(otherActivity, "recovery-2")).toMatchObject({ code: 2, record: { code: "recovery-used" } });
  expect(f.action("approve", answer([allowance(use, 5)]))).toMatchObject({ code: 2, record: { code: "answer-changed" } });
});

test("a legacy count-limited grant stays capped until a new answer covers the use", () => {
  const f = deliveryFixture();
  const use = accountUse();
  expect(f.action("approve", answer([allowance(use, 1)], "fixture-flow/legacy")).code).toBe(0);
  expect(f.action("claim", initial(use, "verifier/1", "first"))).toMatchObject({ code: 0, record: { remaining: 0 } });
  const next = initial(use, "verifier/2", "next");
  expect(f.action("claim", next)).toMatchObject(approvalNeeded);
  expect(f.action("approve", answer([allowance(use)], "fixture-flow/legacy"))).toMatchObject({ code: 2, record: { code: "answer-changed" } });
  expect(f.action("claim", next)).toMatchObject(approvalNeeded);
  expect(f.action("approve", answer([allowance(use)], "fixture-flow/repair-answer")).code).toBe(0);
  expect(f.action("claim", next)).toMatchObject({
    code: 0, record: { remaining: null, approval: { answer: "fixture-flow/repair-answer", starts: null } },
  });
});

test("a ledger created before uncounted approvals keeps its version and records them on the next approval", () => {
  const f = deliveryFixture();
  const db = new Database(f.ledger);
  db.exec("DROP TABLE uncounted_approvals");
  db.close();
  const use = accountUse();
  expect(f.action("preview", [use])).toMatchObject({ code: 0, record: { ready: false } });
  expect(f.action("approve", answer([allowance(use)])).code).toBe(0);
  expect(f.action("claim", initial(use, "verifier/1", "after upgrade"))).toMatchObject({ code: 0, record: { status: "covered", remaining: null } });
  const reopened = new Database(f.ledger, { readonly: true });
  try {
    expect(reopened.query("PRAGMA user_version").get()).toEqual({ user_version: 1 });
  } finally { reopened.close(); }
});

test("approval covers a corrected command on a later attempt and holds expanded scope or an exhausted explicit limit", () => {
  const f = deliveryFixture();
  const use = accountUse();
  const approval = answer([allowance(use, 2)]);
  expect(f.action("approve", approval)).toMatchObject({ code: 0, record: { recorded: true } });
  expect(f.action("preview", [use]).record).toMatchObject({
    ready: true, decisions: [{ approval: { channel: "flow", answer: approval.answer, starts: 2, remaining: 2 } }],
  });
  const first = initial(use, "verifier/1", "original");
  const claimed = f.action("claim", first);
  expect(claimed).toMatchObject({ code: 0, record: { remaining: 1 } });
  expect(f.action("measure", { claim: claimed.record.claim, seconds: 301 }).code).toBe(0);
  expect(f.action("claim", first)).toMatchObject(alreadyClaimed);
  const corrected = { ...use, command: "bun drive.ts --account fixture", seconds: null, step: "readiness", activity: "read fixtures" };
  expect(f.action("approve", answer([allowance(corrected, 2)]))).toMatchObject({ code: 0, record: { recorded: false } });
  expect(f.action("approve", answer([allowance(corrected, 3)]))).toMatchObject({ code: 2, record: { code: "answer-changed" } });
  for (const [field, value] of Object.entries({
    operation: "write records", service: "another API", route: "fixture/B", resource: "every project", quota: "bulk read quota",
  })) {
    const wider = { ...corrected, effect: { ...use.effect, [field]: value } };
    expect(f.action("claim", initial(wider, "verifier/2", field))).toMatchObject(approvalNeeded);
  }
  expect(f.action("claim", initial(corrected, "verifier/2", "corrected"))).toMatchObject({
    code: 0, record: { status: "covered", remaining: 0, elapsed_seconds: 301 },
  });
  expect(f.action("claim", { ...first, execution: "attempt-1-recovery", phase: "recovery" })).toMatchObject(approvalNeeded);
  const third = initial(corrected, "verifier/3", "third");
  expect(f.action("claim", third)).toMatchObject(approvalNeeded);
  expect(f.action("approve", answer([allowance(corrected, 1)], "fixture-flow/answer-2")).code).toBe(0);
  expect(f.action("claim", third)).toMatchObject({
    code: 0, record: { remaining: 0, approval: { answer: "fixture-flow/answer-2" } },
  });
});

test("preview counts starts shared by activities and concurrent claims cannot double-spend", async () => {
  const f = deliveryFixture();
  const use = accountUse();
  const second = { ...use, activity: "another read" };
  expect(f.action("approve", answer([allowance(use, 1)])).code).toBe(0);
  expect(f.action("preview", [use, second]).record).toMatchObject({
    ready: false, uncovered: [{ use: second }], decisions: [{ status: "covered" }, { status: "approval-needed" }],
  });
  const results = await f.race(initial(use, "verifier/1", "one"), initial(second, "verifier/2", "two"));
  expect(results.map(result => result.code).sort()).toEqual([0, 2]);
  expect(results.find(result => result.code === 0)?.record).toMatchObject({ remaining: 0 });
  expect(results.find(result => result.code === 2)).toMatchObject(approvalNeeded);
  const usedExecution = results[0].code === 0 ? "one" : "two";
  expect(f.action("claim", { execution: usedExecution, use: proofUse(5) })).toMatchObject(alreadyClaimed);
});

test("one in-attempt recovery per proof step cannot spend a second activity's allowance", () => {
  const f = deliveryFixture();
  const use = proofUse(5);
  const second = accountUse();
  const otherStep = { ...use, step: "other proof step" };
  expect(f.action("approve", answer([allowance(second, 3)])).code).toBe(0);
  const recover = (use: ProofUse, attempt: string, execution: string) =>
    f.action("claim", { ...initial(use, attempt, execution), phase: "recovery" });
  const attempt = "verifier/1";
  expect(recover(use, attempt, "first-recovery")).toMatchObject({ code: 2, record: { code: "no-initial-use" } });
  for (const [i, activity] of [use, second, otherStep].entries()) {
    expect(f.action("claim", initial(activity, attempt, `initial-${i}`)).code).toBe(0);
  }
  expect(recover(use, attempt, "first-recovery").code).toBe(0);
  expect(recover(use, attempt, "new-id")).toMatchObject(alreadyClaimed);
  expect(recover(second, attempt, "second-recovery")).toMatchObject({ code: 2, record: { code: "recovery-used" } });
  expect(f.action("preview", [second]).record.decisions[0].approval.remaining).toBe(2);
  expect(recover(otherStep, attempt, "other-recovery").code).toBe(0);
  expect(f.action("claim", initial(second, "verifier/2", "next-initial")).code).toBe(0);
  expect(recover(second, "verifier/2", "next-recovery")).toMatchObject({ code: 0, record: { remaining: 0 } });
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
