import { afterEach, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { removeUndeclared } from "../plugin/skills/vstack-worktree/scripts/inputs.ts";
import { writeExecutable } from "./support/executable.ts";

const script = resolve(import.meta.dir, "../plugin/skills/vstack-worktree/scripts/worktree.ts");
const fake = resolve(import.meta.dir, "support/fake-ovnfs.ts");
const temps: string[] = [];
afterEach(() => { for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function fixture(ovnfs = true, blockedRecord = false, repoName = "repo") {
  const dir = mkdtempSync(join(tmpdir(), "vstack-worktree-")); temps.push(dir);
  const repo = join(dir, repoName), bin = join(dir, "bin"), record = join(dir, blockedRecord ? "blocked/record.json" : "record.json");
  if (blockedRecord) writeFileSync(join(dir, "blocked"), "not a directory");
  mkdirSync(repo); mkdirSync(bin);
  const gitBin = Bun.which("git")!;
  const env = { ...process.env, PATH: bin, FAKE_OVNFS_ROOT: dir, FAKE_GIT: gitBin, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  symlinkSync(gitBin, join(bin, "git"));
  for (const name of ovnfs ? ["ovnfs", "omp"] : ["omp"]) writeExecutable(join(bin, name), "bun", `await import(${JSON.stringify(fake)});`);
  const git = (...args: string[]) => {
    const p = Bun.spawnSync([gitBin, ...args], { cwd: repo, env });
    if (p.exitCode) throw new Error(p.stderr.toString());
    return p.stdout.toString().trim();
  };
  git("init", "-b", "main"); git("config", "user.name", "Fixture"); git("config", "user.email", "fixture@example.test");
  writeFileSync(join(repo, ".gitignore"), "node_modules/\nfixture-cache/\nother cache/\nfile/\n"); writeFileSync(join(repo, "tracked"), "base\n");
  git("add", "."); git("commit", "-qm", "base"); const base = git("rev-parse", "HEAD");
  writeFileSync(join(repo, "tracked"), "head\n"); git("commit", "-qam", "head");
  mkdirSync(join(repo, "node_modules")); writeFileSync(join(repo, "node_modules/input"), "ignored input");
  function run(command: string, args: string[] = [], extra: Record<string, string> = {}, recordPath = record) {
    const p = Bun.spawnSync([process.execPath, script, command, "--record", recordPath, ...args], { cwd: repo, env: { ...env, ...extra } });
    return { code: p.exitCode, stdout: p.stdout.toString(), stderr: p.stderr.toString(), record: p.stdout.length ? JSON.parse(p.stdout.toString()) : null };
  }
  const open = (args: readonly string[] = ["--commit", base], extra: Record<string, string> = {}) => run("open", ["--repo", repo, "--purpose", "test", ...args], extra);
  const calls = () => readFileSync(join(dir, "calls.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  return { dir, repo, record, bin, base, git, run, open, calls };
}

test.each(["ovnfs", "configured-binary"])("a build mismatch names the resolved %s executable before creating a checkout", name => {
  const f = fixture();
  const binary = name === "ovnfs" ? join(f.bin, name) : join(f.dir, name);
  if (name !== "ovnfs") writeExecutable(binary, "bun", `await import(${JSON.stringify(fake)});`);
  const r = f.open(["--commit", f.base], { FAKE_OVNFS_PATH: binary, FAKE_OVNFS_DAEMON_BUILD: "v0.10.0" });
  expect(r.code).toBe(2);
  expect(r.record.error).toContain(`${binary} restart`);
  expect(existsSync(f.record)).toBe(false);
  const ovnfsCalls = f.calls().filter(c => c.cli === name).map(c => c.args);
  expect(ovnfsCalls).toContainEqual(["--json", "version"]);
  expect(ovnfsCalls).toContainEqual(["--json", "status"]);
  expect(f.calls().some(c => c.args.some((arg: string) => ["new", "add", "restart", "stop"].includes(arg)))).toBe(false);
  const listing = Bun.spawnSync([join(f.bin, "ovnfs"), "--json", "ls"], { env: { FAKE_OVNFS_ROOT: f.dir } });
  expect(listing.exitCode).toBe(0);
  expect(JSON.parse(listing.stdout.toString()).checkouts).toEqual([]);
});

test("opens a detached revision with ignored inputs and removes it through ovnfs", () => {
  const f = fixture(); const before = f.git("rev-parse", "HEAD");
  const r = f.open(); expect(r.code).toBe(0);
  for (const key of ["backend", "fallback", "fallbackReason", "cloned", "branch", "branchCreated", "inputs"]) {
    expect(r.record).not.toHaveProperty(key);
  }
  expect(readFileSync(join(r.record.path, "tracked"), "utf8")).toBe("base\n");
  expect(readFileSync(join(r.record.path, "node_modules/input"), "utf8")).toBe("ignored input");
  expect(JSON.parse(readFileSync(f.record, "utf8"))).toEqual(r.record);
  expect(Bun.spawnSync([Bun.which("git")!, "rev-parse", "HEAD"], { cwd: r.record.path }).stdout.toString().trim()).toBe(f.base);
  expect(f.git("rev-parse", "HEAD")).toBe(before);
  const removed = f.run("remove"); expect(removed.code).toBe(0); expect(removed.record.path).toBe(r.record.path);
  expect(existsSync(r.record.path)).toBe(false);
  expect(f.calls().slice(-2).map(c => c.args)).toEqual([["--json", "rm", r.record.name], ["--json", "ls"]]);
});

test.each([
  { flag: "--new-branch", args: ["--new-branch", "must-not-exist"] },
  { flag: "--branch", args: ["--branch", "main"] },
  { flag: "--ref", args: ["--ref", "HEAD", "--new-branch", "must-not-exist"] },
])("rejects the retired open flag $flag", ({ flag, args }) => {
  const f = fixture();
  const r = f.open(args);
  expect(r.code).toBe(2);
  expect(r.record.error).toBe(`Invalid argument ${flag}`);
  expect(existsSync(f.record)).toBe(false);
  expect(existsSync(join(f.dir, "calls.jsonl"))).toBe(false);
  expect(f.git("branch", "--list", "must-not-exist")).toBe("");
});

test("an ovnfs removal refusal retains the detached checkout and record", () => {
  const f = fixture();
  const opened = f.open();
  expect(opened.code).toBe(0);
  const path = opened.record.path;
  const committed = Bun.spawnSync([Bun.which("git")!, "-C", path, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
    "commit", "--allow-empty", "-qm", "unsaved landing commit"]);
  expect(committed.exitCode).toBe(0);
  const before = readFileSync(f.record, "utf8");
  const calls = f.calls();
  const result = f.run("remove", [], { FAKE_OVNFS_PROTECT_COMMITS: "1" });
  expect(result.code).toBe(2);
  expect(result.record.error).toContain("checkout has unsaved commits");
  expect(readFileSync(f.record, "utf8")).toBe(before);
  expect(JSON.parse(before).removed).toBe(false);
  expect(existsSync(path)).toBe(true);
  expect(f.calls().slice(calls.length)).toEqual([
    { cli: "ovnfs", args: ["--json", "ls"] },
    { cli: "ovnfs", args: ["--json", "rm", opened.record.name] },
  ]);
});

test.each(["name", "path", "unavailable"])("keeps the record when post-removal listing reports %s", match => {
  const f = fixture();
  const opened = f.open();
  expect(opened.code).toBe(0);
  const before = readFileSync(f.record, "utf8");
  const { name, path, created, repo: source } = opened.record;
  const after = match === "unavailable" ? "{" : JSON.stringify({ checkouts: [{
    name: match === "name" ? name : "replacement",
    path: match === "path" ? path : join(f.dir, "replacement"),
    created,
    source,
  }] });
  const calls = f.calls();
  const result = f.run("remove", [], { FAKE_OVNFS_AFTER_RM_LISTING: after });
  expect(result.code).toBe(2);
  expect(result.record.error).toMatch(match === "unavailable" ? /cannot confirm removal.*record.*kept/i : /still.*listed.*record.*kept/i);
  expect(readFileSync(f.record, "utf8")).toBe(before);
  expect(f.calls().slice(calls.length)).toEqual([
    { cli: "ovnfs", args: ["--json", "ls"] },
    { cli: "ovnfs", args: ["--json", "rm", opened.record.name] },
    { cli: "ovnfs", args: ["--json", "ls"] },
  ]);
});

test("retains a legacy omp-wt checkout and record without calling ovnfs or Git removal", () => {
  const f = fixture();
  const path = join(f.dir, "legacy");
  f.git("worktree", "add", "--detach", path, f.base);
  const before = JSON.stringify({ repo: f.repo, purpose: "legacy", name: "legacy", path, backend: "omp-wt", removed: false });
  writeFileSync(f.record, before);
  const result = f.run("remove");
  expect(result.code).toBe(2);
  expect(result.record.error).toMatch(/missing creation time.*kept/i);
  expect(readFileSync(f.record, "utf8")).toBe(before);
  expect(existsSync(path)).toBe(true);
  expect(existsSync(join(f.dir, "calls.jsonl"))).toBe(false);
});

test("refuses to remove a resumable legacy view without recorded creation time", () => {
  const f = fixture();
  const opened = f.open();
  expect(opened.code).toBe(0);
  const { name, path, repo, purpose } = opened.record;
  const before = JSON.stringify({ name, path, repo, purpose, removed: false, backend: "ovnfs", fallback: false, cloned: true });
  writeFileSync(f.record, before);
  expect(readFileSync(join(JSON.parse(readFileSync(f.record, "utf8")).path, "tracked"), "utf8")).toBe("base\n");
  const calls = f.calls();
  const result = f.run("remove");
  expect(result.code).toBe(2);
  expect(result.record.error).toMatch(/missing creation time.*kept/i);
  expect(readFileSync(f.record, "utf8")).toBe(before);
  expect(existsSync(path)).toBe(true);
  expect(f.calls()).toEqual(calls);
});

test("refuses removal when the name and path match but the creation time differs", () => {
  const f = fixture();
  const opened = f.open();
  expect(opened.code).toBe(0);
  const { name, path, repo } = opened.record;
  const before = readFileSync(f.record, "utf8");
  const listing = { checkouts: [{ name, path, source: repo, created: "2000-01-01T00:00:00.000Z" }] };
  const calls = f.calls();
  const result = f.run("remove", [], { FAKE_OVNFS_LISTING: JSON.stringify(listing) });
  expect(result.code).toBe(2);
  expect(result.record.error).toMatch(/identity.*does not match.*kept/i);
  expect(readFileSync(f.record, "utf8")).toBe(before);
  expect(existsSync(path)).toBe(true);
  expect(f.calls().slice(calls.length)).toEqual([{ cli: "ovnfs", args: ["--json", "ls"] }]);
});

test.each(["missing", "not executable"])("keeps the record when its saved executable is %s", state => {
  const f = fixture();
  const binary = join(f.dir, "configured-ovnfs");
  writeExecutable(binary, "bun", `await import(${JSON.stringify(fake)});`);
  const opened = f.open(["--commit", f.base], { FAKE_OVNFS_PATH: binary });
  expect(opened.code).toBe(0);
  if (state === "missing") rmSync(binary);
  else chmodSync(binary, 0o644);
  const before = readFileSync(f.record, "utf8");
  const calls = f.calls();
  const result = f.run("remove");
  expect(result.code).toBe(2);
  expect(result.record.error).toMatch(/saved.*not executable.*kept/i);
  expect(result.record.error).toContain(binary);
  expect(readFileSync(f.record, "utf8")).toBe(before);
  expect(existsSync(opened.record.path)).toBe(true);
  expect(f.calls()).toEqual(calls);
});

test("a failed ovnfs new stops without creating a checkout or record", () => {
  const f = fixture();
  const before = f.git("worktree", "list", "--porcelain");
  const r = f.open(["--commit", f.base], { FAKE_OVNFS_FAIL: "1" });
  expect(r.code).toBe(2);
  expect(r.record.error).toContain("fixture daemon unavailable");
  expect(r.record.error).toContain("/skill:setup-vstack");
  expect(f.calls().some(c => c.cli === "ovnfs" && c.args.includes("new"))).toBe(true);
  expect(f.calls().some(c => c.cli === "omp" && c.args[0] === "wt")).toBe(false);
  expect(f.git("worktree", "list", "--porcelain")).toBe(before);
  expect(existsSync(f.record)).toBe(false);
});

test("stops without ovnfs before creating a checkout", () => {
  const f = fixture(false);
  const r = f.open();
  expect(r.code).toBe(2); expect(r.record.error).toContain("/skill:setup-vstack");
  expect(existsSync(f.record)).toBe(false);
  expect(f.calls().some(c => c.args.includes("add"))).toBe(false);
});

test("uses omp's configured ovnfs binary when it is not on PATH", () => {
  const f = fixture(false); const binary = join(f.dir, "configured-ovnfs");
  writeExecutable(binary, "bun", `await import(${JSON.stringify(fake)});`);
  const r = f.open(["--commit", f.base], { FAKE_OVNFS_PATH: binary });
  expect(r.code).toBe(0);
  expect(f.run("remove", [], { FAKE_OVNFS_PATH: binary }).code).toBe(0);
});

test("removes through the executable saved by open, without omp or the PATH ovnfs", () => {
  const f = fixture(); const binary = join(f.dir, "configured-ovnfs");
  writeExecutable(binary, "bun", `await import(${JSON.stringify(fake)});`);
  const r = f.open(["--commit", f.base], { FAKE_OVNFS_PATH: binary });
  expect(r.code).toBe(0);
  const [checkout] = JSON.parse(readFileSync(join(f.dir, "checkouts.json"), "utf8"));
  const callsBeforeRemove = f.calls();
  expect(callsBeforeRemove.find(c => c.args.includes("new")).cli).toBe("configured-ovnfs");
  rmSync(join(f.bin, "omp"));
  const removed = f.run("remove");
  expect(removed.code).toBe(0);
  expect(r.record).toMatchObject({ name: checkout.name, path: checkout.path, created: checkout.created, ovnfsExecutable: binary });
  expect(removed.record).toEqual({ ...r.record, removed: true });
  expect(f.calls().slice(callsBeforeRemove.length)).toEqual([
    { cli: "configured-ovnfs", args: ["--json", "ls"] },
    { cli: "configured-ovnfs", args: ["--json", "rm", checkout.name] },
    { cli: "configured-ovnfs", args: ["--json", "ls"] },
  ]);
  expect(existsSync(r.record.path)).toBe(false);
});

test("an invalid configured ovnfs does not use the PATH executable", () => {
  const f = fixture();
  const r = f.open(["--commit", f.base], { FAKE_OVNFS_PATH: join(f.dir, "missing") });
  expect(r.code).toBe(2);
  expect(f.calls().some(c => c.args.includes("new") || c.args.includes("add"))).toBe(false);
});

test("preserves an existing record on collision", () => {
  const f = fixture();
  writeFileSync(f.record, "owned by another run");
  expect(f.open().code).toBe(2);
  expect(readFileSync(f.record, "utf8")).toBe("owned by another run");
});

test("record persistence failure rolls back the checkout", () => {
  const f = fixture(true, true);
  const r = f.open();
  expect(r.code).toBe(2);
  expect(r.record.cleanup.checkout.removed).toBe(true);
  expect(r.record.cleanup).not.toHaveProperty("branch");
  expect(existsSync(r.record.cleanup.checkout.path)).toBe(false);
  expect(f.git("worktree", "list", "--porcelain")).not.toContain(r.record.cleanup.checkout.path);
  expect(JSON.parse(readFileSync(join(f.dir, "checkouts.json"), "utf8"))).toEqual([]);
});

test.each([
  { label: "a different creation time", key: "FAKE_OVNFS_NEW_CREATED", value: "2000-01-01T00:00:00.000Z", error: /identity.*does not match.*kept/i },
  { label: "no creation time", key: "FAKE_OVNFS_NEW_CREATED", value: "", error: /creation time.*kept/i },
  { label: "an unavailable listing", key: "FAKE_OVNFS_LIST_FAIL", value: "1", error: /cannot list.*listing unavailable.*kept/i },
])("keeps the checkout when rollback sees $label", ({ key, value, error }) => {
  const f = fixture(true, true);
  const binary = join(f.dir, "configured-ovnfs");
  writeExecutable(binary, "bun", `await import(${JSON.stringify(fake)});`);
  const result = f.open(["--commit", f.base], { [key]: value, FAKE_OVNFS_PATH: binary });
  expect(result.code).toBe(2);
  const checkout = result.record.cleanup.checkout;
  expect(checkout.removed).toBe(false);
  expect(checkout.error).toMatch(error);
  expect(existsSync(checkout.path)).toBe(true);
  expect(existsSync(f.record)).toBe(false);
  expect(f.calls().filter(c => c.args.includes("rm"))).toEqual([]);
  expect(f.calls().filter(c => c.args.includes("ls"))).toEqual(value
    ? [{ cli: "configured-ovnfs", args: ["--json", "ls"] }] : []);
});

test.each([
  { mode: "without a declaration", inputs: undefined, rule: undefined, kept: [
    "file/input", "fixture-cache/input", "node_modules/input", "node_modules/sibling", "other", "other cache/input",
  ] },
  { mode: "with a runtime directory", inputs: ["node_modules"], rule: "hidden ignored & !(node_modules)",
    kept: ["node_modules/input", "node_modules/sibling"] },
  { mode: "with distinct runtime roots", inputs: ["fixture-cache/input", "node_modules/input", "node_modules/sibling"],
    rule: "hidden ignored & !(fixture-cache | node_modules)", kept: ["fixture-cache/input", "node_modules/input", "node_modules/sibling"] },
  { mode: "with an empty declaration", inputs: [], rule: "hidden ignored", kept: [] },
  { mode: "with a space in the runtime root", inputs: ["other cache/input"], rule: undefined, kept: ["other cache/input"] },
  { mode: "with an ovnfs predicate as the runtime root", inputs: ["file/input"], rule: undefined, kept: ["file/input"] },
  { mode: "with a runtime file in an ignored directory", inputs: ["node_modules/input"],
    rule: "hidden ignored & !(node_modules)", kept: ["node_modules/input"] },
])("opens a detached revision from an ovnfs source $mode", ({ inputs, rule, kept }) => {
  const f = fixture(); const parent = f.open(["--commit", "HEAD"]);
  expect(parent.code).toBe(0);
  writeFileSync(join(parent.record.path, "tracked"), "dirty parent\n");
  writeFileSync(join(parent.record.path, "node_modules/input"), "caller's ignored input");
  writeFileSync(join(parent.record.path, "node_modules/sibling"), "ignored sibling");
  for (const name of ["fixture-cache", "other cache", "file"]) {
    mkdirSync(join(parent.record.path, name));
    writeFileSync(join(parent.record.path, name, "input"), "ignored input");
  }
  writeFileSync(join(parent.record.path, "other"), "carried only without a declaration");
  const record = join(f.dir, "nested.json");
  const declaration = join(f.dir, "inputs.json");
  if (inputs) writeFileSync(declaration, JSON.stringify(inputs));
  const nested = f.run("open", ["--repo", parent.record.path, "--purpose", "nested", "--commit", f.base,
    ...(inputs ? ["--inputs", declaration] : [])], {}, record);
  expect(nested.code).toBe(0);
  expect(nested.record.inputs).toEqual(inputs);
  expect(readFileSync(join(nested.record.path, "tracked"), "utf8")).toBe("base\n");
  const newArgs = f.calls().filter(c => c.args[1] === "new").at(-1).args as string[];
  const ruleArgs = newArgs.slice(5);
  expect(ruleArgs).toEqual(rule === undefined ? [] : ["--rule", rule]);
  const git = (path: string, ...args: string[]) => Bun.spawnSync([Bun.which("git")!, ...args], { cwd: path });
  const untracked = git(nested.record.path, "ls-files", "--others", "-z");
  expect(untracked.exitCode).toBe(0);
  const untrackedPaths = untracked.stdout.toString().split("\0").filter(Boolean).sort();
  expect(untrackedPaths).toEqual(kept.toSorted());
  if (untrackedPaths.includes("node_modules/input")) {
    expect(readFileSync(join(nested.record.path, "node_modules/input"), "utf8")).toBe("caller's ignored input");
  }
  expect(git(nested.record.path, "rev-parse", "HEAD").stdout.toString().trim()).toBe(f.base);
  expect(git(nested.record.path, "symbolic-ref", "-q", "HEAD").exitCode).toBe(1);
  expect(git(nested.record.path, "rev-parse", "--path-format=absolute", "--git-common-dir").stdout.toString())
    .not.toBe(git(parent.record.path, "rev-parse", "--path-format=absolute", "--git-common-dir").stdout.toString());
  expect(readFileSync(join(parent.record.path, "other"), "utf8")).toBe("carried only without a declaration");
  expect(readFileSync(join(f.repo, "node_modules/input"), "utf8")).toBe("ignored input");
  expect(readFileSync(join(parent.record.path, "tracked"), "utf8")).toBe("dirty parent\n");
  expect(f.run("remove", [], {}, record).code).toBe(0);
  expect(f.run("remove").code).toBe(0);
});

test("opens an uppercase long repository with a bounded ovnfs name", () => {
  const f = fixture(true, false, "My Repo+".repeat(16));
  const opened = [];
  for (const index of [1, 2]) {
    const record = join(f.dir, `long-${index}.json`);
    const result = f.run("open", ["--repo", f.repo, "--purpose", "LongPurpose".repeat(8), "--commit", f.base], {}, record);
    expect(result.code).toBe(0);
    expect(result.record.name).toMatch(/^[a-z0-9][a-z0-9._-]{0,63}$/);
    expect(result.record.name).toMatch(/-[0-9a-f]{8}$/);
    expect(readFileSync(join(result.record.path, "tracked"), "utf8")).toBe("base\n");
    opened.push(result.record.name);
    expect(f.run("remove", [], {}, record).code).toBe(0);
  }
  expect(opened[0]).not.toBe(opened[1]);
});

test("a failed creation from an ovnfs source also stops", () => {
  const f = fixture(); const parent = f.open();
  expect(parent.code).toBe(0);
  const record = join(f.dir, "failed-nested.json");
  const result = f.run("open", ["--repo", parent.record.path, "--purpose", "nested", "--commit", f.base], { FAKE_OVNFS_FAIL: "1" }, record);
  expect(result.code).toBe(2);
  expect(result.record.error).toContain("fixture daemon unavailable");
  expect(result.record.error).toContain("/skill:setup-vstack");
  expect(existsSync(record)).toBe(false);
  expect(f.calls().some(call => call.args.includes("add"))).toBe(false);
  expect(existsSync(parent.record.path)).toBe(true);
  expect(f.run("remove").code).toBe(0);
});

test("open reports a missing runtime input and rolls back the head checkout", () => {
  const f = fixture();
  const inputs = join(f.dir, "inputs.json");
  writeFileSync(inputs, '["node_modules/missing"]');
  const result = f.open(["--commit", f.base, "--inputs", inputs]);
  expect(result.code).toBe(2);
  expect(result.record.cleanup.checkout).toMatchObject({ removed: true });
  expect(result.record.error).toContain("node_modules/missing");
  expect(result.record.error).toMatch(/missing.*head checkout/);
  expect(result.record.error).not.toContain("worktree.clone");
  expect(result.record.error).not.toContain("/skill:setup-vstack");
  expect(existsSync(f.record)).toBe(false);
});

test("removing undeclared files tries rmdir once per directory, deepest first", () => {
  const root = mkdtempSync(join(tmpdir(), "vstack-worktree-clean-")); temps.push(root);
  mkdirSync(join(root, "node_modules/big/nested"), { recursive: true });
  mkdirSync(join(root, "cache/a/b"), { recursive: true });
  mkdirSync(join(root, "a-long-top-level-cache-name"));
  const paths = ["node_modules/big/nested/deep", "cache/a/b/x", "a-long-top-level-cache-name/x"];
  for (let i = 0; i < 5000; i++) paths.push(`node_modules/big/f${i}`);
  for (const path of paths) writeFileSync(join(root, path), "x");
  writeFileSync(join(root, "node_modules/keep"), "declared");
  const rmdir = spyOn(fs, "rmdirSync");
  let calls: string[];
  try {
    removeUndeclared(root, paths);
    calls = rmdir.mock.calls.map(([path]) => relative(root, String(path)));
  } finally { rmdir.mockRestore(); }
  expect([...calls].sort()).toEqual(["a-long-top-level-cache-name", "cache", "cache/a", "cache/a/b", "node_modules", "node_modules/big", "node_modules/big/nested"]);
  const depths = calls.map(call => call.split("/").length);
  expect(depths).toEqual([...depths].sort((a, b) => b - a));
  expect(readFileSync(join(root, "node_modules/keep"), "utf8")).toBe("declared");
  expect(existsSync(join(root, "node_modules/big"))).toBe(false);
  expect(existsSync(join(root, "cache"))).toBe(false);
  expect(existsSync(root)).toBe(true);
});

test("removing undeclared files stops on an unexpected rmdir error", () => {
  const root = mkdtempSync(join(tmpdir(), "vstack-worktree-clean-")); temps.push(root);
  mkdirSync(join(root, "cache"));
  writeFileSync(join(root, "cache/x"), "x");
  const rmdir = spyOn(fs, "rmdirSync").mockImplementation(() => { throw Object.assign(new Error("denied"), { code: "EACCES" }); });
  try { expect(() => removeUndeclared(root, ["cache/x"])).toThrow("denied"); } finally { rmdir.mockRestore(); }
  expect(existsSync(join(root, "cache"))).toBe(true);
});

test("removing undeclared files leaves ancestors of a kept directory untouched", () => {
  const root = mkdtempSync(join(tmpdir(), "vstack-worktree-clean-")); temps.push(root);
  const locked = join(root, "locked");
  mkdirSync(join(locked, "outer/inner"), { recursive: true });
  writeFileSync(join(locked, "outer/inner/keep"), "declared");
  writeFileSync(join(locked, "outer/inner/drop"), "x");
  chmodSync(locked, 0o555);
  try {
    removeUndeclared(root, ["locked/outer/inner/drop"]);
  } finally { chmodSync(locked, 0o755); }
  expect(readFileSync(join(locked, "outer/inner/keep"), "utf8")).toBe("declared");
  expect(existsSync(join(locked, "outer/inner/drop"))).toBe(false);
});
