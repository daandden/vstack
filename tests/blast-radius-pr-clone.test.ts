import { afterEach, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve(import.meta.dir, "../plugin/skills/blast-radius/scripts/pr-clone.ts");
const temps: string[] = [];
afterEach(() => { for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };

function git(cwd: string, ...args: string[]) {
  const p = Bun.spawnSync(["git", ...args], { cwd, env });
  if (p.exitCode) throw new Error(p.stderr.toString());
  return p.stdout.toString().trim();
}

function fixture({ input = true, headLink = false } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pr-clone-"))); temps.push(dir);
  const shared = join(dir, "shared");
  mkdirSync(join(shared, "src"), { recursive: true });
  git(shared, "init", "-q", "-b", "main");
  git(shared, "config", "user.name", "Fixture"); git(shared, "config", "user.email", "fixture@example.test");
  writeFileSync(join(shared, ".gitignore"), "config/\n");
  writeFileSync(join(shared, "src/rate.ts"), "export const rate = 1;\n");
  git(shared, "add", "."); git(shared, "commit", "-qm", "base");
  git(shared, "checkout", "-q", "-b", "pr");
  writeFileSync(join(shared, "src/rate.ts"), "export const rate = 2;\n");
  writeFileSync(join(shared, "src/added.ts"), "export const added = true;\n");
  if (headLink) symlinkSync(join(shared, "config"), join(shared, "config"));
  git(shared, "add", "."); git(shared, "commit", "-qm", "head");
  const head = git(shared, "rev-parse", "HEAD");
  git(shared, "checkout", "-q", "main");
  writeFileSync(join(shared, "src/rate.ts"), "export const rate = 'shared dirty';\n");
  writeFileSync(join(shared, "notes.txt"), "untracked\n");
  if (input) { mkdirSync(join(shared, "config")); writeFileSync(join(shared, "config/rates.json"), "{\"perKg\":2}\n"); }
  const clone = join(dir, "clone");
  cpSync(shared, clone, { recursive: true });
  const inputs = join(dir, "inputs.json");
  writeFileSync(inputs, JSON.stringify(["config/rates.json"]));
  const snapshot = () => ({ head: git(shared, "rev-parse", "HEAD"), status: git(shared, "status", "--porcelain=v1", "--untracked-files=all", "--ignored"),
    rate: readFileSync(join(shared, "src/rate.ts"), "utf8") });
  return { dir, shared, clone, head, inputs, snapshot };
}

function run(cwd: string, command: string, args: string[], clone = cwd) {
  const p = Bun.spawnSync([process.execPath, script, command, "--clone", clone, ...args], { cwd, env });
  const stdout = p.stdout.toString();
  return { code: p.exitCode, report: stdout.trim() ? JSON.parse(stdout) : null, stderr: p.stderr.toString() };
}

test("prepare moves the clone to the PR head and keeps its declared input", () => {
  const f = fixture();
  const before = f.snapshot();
  const r = run(f.clone, "prepare", ["--shared", f.shared, "--head", f.head, "--inputs", f.inputs]);
  expect(r.code).toBe(0);
  expect(r.report).toMatchObject({ state: "ready", clone: f.clone, head: f.head, inputs: ["config/rates.json"] });
  expect(git(f.clone, "rev-parse", "HEAD")).toBe(f.head);
  expect(git(f.clone, "status", "--porcelain=v1", "--untracked-files=no")).toBe("");
  expect(readFileSync(join(f.clone, "src/rate.ts"), "utf8")).toBe("export const rate = 2;\n");
  expect(readFileSync(join(f.clone, "config/rates.json"), "utf8")).toBe("{\"perKg\":2}\n");
  expect(f.snapshot()).toEqual(before);
});

test("a missing input makes the proof unavailable", () => {
  const f = fixture({ input: false });
  const r = run(f.clone, "prepare", ["--shared", f.shared, "--head", f.head, "--inputs", f.inputs]);
  expect(r.code).toBe(3);
  expect(r.report).toMatchObject({ state: "unavailable", head: f.head, missing: ["config/rates.json"] });
  expect(existsSync(join(f.clone, "config/rates.json"))).toBe(false);
});

test("the Shared checkout is refused and left unchanged", () => {
  const f = fixture();
  const before = f.snapshot();
  const r = run(f.shared, "prepare", ["--shared", f.shared, "--head", f.head, "--inputs", f.inputs]);
  expect(r.code).toBe(2);
  expect(r.report.state).toBe("refused");
  expect(f.snapshot()).toEqual(before);
});

test("an input that the head commit tracks is refused before the clone moves", () => {
  const f = fixture();
  writeFileSync(f.inputs, JSON.stringify(["src/rate.ts"]));
  const r = run(f.clone, "prepare", ["--shared", f.shared, "--head", f.head, "--inputs", f.inputs]);
  expect(r.code).toBe(2);
  expect(r.report.state).toBe("refused");
  expect(git(f.clone, "rev-parse", "HEAD")).not.toBe(f.head);
});

test("check refuses a clone whose tracked source changed after prepare", () => {
  const f = fixture();
  expect(run(f.clone, "prepare", ["--shared", f.shared, "--head", f.head, "--inputs", f.inputs]).code).toBe(0);
  expect(run(f.clone, "check", ["--shared", f.shared, "--head", f.head, "--inputs", f.inputs]).report.state).toBe("ready");
  writeFileSync(join(f.clone, "src/rate.ts"), "export const rate = 3;\n");
  const r = run(f.clone, "check", ["--shared", f.shared, "--head", f.head, "--inputs", f.inputs]);
  expect(r.code).toBe(2);
  expect(r.report).toMatchObject({ state: "refused", changed: ["src/rate.ts"] });
});

test("prepare run in the Shared checkout with the roles swapped is refused and keeps Shared's edit", () => {
  const f = fixture();
  const before = f.snapshot();
  const r = run(f.shared, "prepare", ["--shared", f.clone, "--head", f.head, "--inputs", f.inputs], f.clone);
  expect(r.code).toBe(2);
  expect(r.report.state).toBe("refused");
  expect(f.snapshot()).toEqual(before);
});

test("a missing Shared checkout path is a structured refusal before the clone moves", () => {
  const f = fixture();
  const r = run(f.clone, "prepare", ["--shared", join(f.dir, "absent"), "--head", f.head, "--inputs", f.inputs]);
  expect(r.code).toBe(2);
  expect(r.report.state).toBe("refused");
  expect(git(f.clone, "rev-parse", "HEAD")).not.toBe(f.head);
});

test("an input linked into the Shared checkout is refused before the clone moves", () => {
  const f = fixture();
  rmSync(join(f.clone, "config/rates.json"));
  symlinkSync(join(f.shared, "config/rates.json"), join(f.clone, "config/rates.json"));
  const r = run(f.clone, "prepare", ["--shared", f.shared, "--head", f.head, "--inputs", f.inputs]);
  expect(r.code).toBe(2);
  expect(r.report.state).toBe("refused");
  expect(git(f.clone, "rev-parse", "HEAD")).not.toBe(f.head);
});

test("an input under a directory linked into the Shared checkout is refused before the clone moves", () => {
  const f = fixture();
  rmSync(join(f.clone, "config"), { recursive: true });
  symlinkSync(join(f.shared, "config"), join(f.clone, "config"));
  const r = run(f.clone, "prepare", ["--shared", f.shared, "--head", f.head, "--inputs", f.inputs]);
  expect(r.code).toBe(2);
  expect(r.report.state).toBe("refused");
  expect(git(f.clone, "rev-parse", "HEAD")).not.toBe(f.head);
});

test("a parent link that the head commit itself adds is refused after the clone moves", () => {
  const f = fixture({ headLink: true });
  const before = f.snapshot();
  const r = run(f.clone, "prepare", ["--shared", f.shared, "--head", f.head, "--inputs", f.inputs]);
  expect(r.code).toBe(2);
  expect(r.report.state).toBe("refused");
  expect(f.snapshot()).toEqual(before);
});
