import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENV, git } from "./support/fixture.ts";

const script = join(import.meta.dir, "../plugin/skills/interrogate/scripts/scope.ts");

function fixture(run: (f: ReturnType<typeof seed>) => void) {
  const root = mkdtempSync(join(tmpdir(), "interrogate-scope-"));
  try { run(seed(root)); }
  finally { rmSync(root, { recursive: true, force: true }); }
}

function seed(root: string) {
  const shared = join(root, "shared"), clone = join(root, "clone"), snapshot = join(root, "scope");
  const inputs = join(root, "inputs.json"), cloneGit = join(root, "clone-git");
  git(root, "init", "-q", shared);
  writeFileSync(join(shared, "calc.ts"), "base\n");
  writeFileSync(join(shared, "deleted.txt"), "base\n");
  writeFileSync(join(shared, ".gitignore"), "input.*\n");
  mkdirSync(join(shared, "shape", "nested"), { recursive: true });
  writeFileSync(join(shared, "shape", "child"), "base\n");
  writeFileSync(join(shared, "shape", "nested", "child"), "base\n");
  git(shared, "add", ".");
  git(shared, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "baseline");
  git(root, "init", "-q", "--separate-git-dir", cloneGit, clone);
  git(clone, "fetch", "-q", shared, "HEAD");
  git(clone, "checkout", "-q", "--detach", "FETCH_HEAD");
  writeFileSync(join(shared, "calc.ts"), "staged\n");
  writeFileSync(join(shared, "new.txt"), "staged addition\n");
  git(shared, "add", "calc.ts", "new.txt");
  git(shared, "rm", "-q", "deleted.txt");
  writeFileSync(join(shared, "calc.ts"), "unstaged\r\n");
  rmSync(join(shared, "new.txt"));
  const input = Buffer.from([0x01, 0x80, 0x00, 0xff]);
  writeFileSync(join(shared, "input.bin"), input);
  chmodSync(join(shared, "input.bin"), 0o740);
  symlinkSync("calc.ts", join(shared, "input.link"));
  writeFileSync(inputs, JSON.stringify(["input.bin", "input.link"]));
  const invoke = (command: string, repo: string, dir = snapshot) => {
    const p = Bun.spawnSync([process.execPath, script, command, repo, dir, ...(command === "capture" ? [inputs] : [])], { env: ENV, stdout: "pipe", stderr: "pipe" });
    return { exit: p.exitCode, stdout: p.stdout.toString().trim(), stderr: p.stderr.toString().trim() };
  };
  return { shared, clone, cloneGit, snapshot, input, invoke };
}

function capture(f: ReturnType<typeof seed>) {
  expect(f.invoke("capture", f.shared)).toMatchObject({ exit: 0, stderr: "" });
}

test("reconstructs the index and exact working bytes independently of the current Shared checkout", () => fixture(f => {
  const head = git(f.shared, "rev-parse", "HEAD");
  const stage = git(f.shared, "write-tree");
  const indexBefore = readFileSync(join(f.shared, ".git/index"));
  capture(f);
  expect(readFileSync(join(f.shared, ".git/index"))).toEqual(indexBefore);
  expect(f.invoke("check", f.clone)).toMatchObject({ exit: 1, stdout: expect.stringContaining('"state":"mismatch"') });
  writeFileSync(join(f.shared, "calc.ts"), "changed since capture\n");
  git(f.shared, "add", "calc.ts");
  const indexAfter = readFileSync(join(f.shared, ".git/index"));

  expect(f.invoke("restore", f.clone)).toMatchObject({ exit: 0, stdout: expect.stringContaining('"state":"restored"') });
  expect(f.invoke("check", f.clone)).toMatchObject({ exit: 0, stdout: expect.stringContaining('"state":"match"') });
  expect(git(f.clone, "rev-parse", "HEAD")).toBe(head);
  expect(git(f.clone, "write-tree")).toBe(stage);
  expect(git(f.clone, "show", ":calc.ts")).toBe("staged");
  expect(readFileSync(join(f.clone, "calc.ts"), "utf8")).toBe("unstaged\r\n");
  expect(statSync(join(f.clone, "new.txt"), { throwIfNoEntry: false })).toBeUndefined();
  expect(statSync(join(f.clone, "deleted.txt"), { throwIfNoEntry: false })).toBeUndefined();
  expect(readFileSync(join(f.clone, "input.bin"))).toEqual(f.input);
  expect(statSync(join(f.clone, "input.bin")).mode & 0o777).toBe(0o740);
  expect(readlinkSync(join(f.clone, "input.link"))).toBe("calc.ts");
  expect(readFileSync(join(f.shared, ".git/index"))).toEqual(indexAfter);
  expect(readFileSync(join(f.shared, "calc.ts"), "utf8")).toBe("changed since capture\n");

  writeFileSync(join(f.clone, "calc.ts"), "contaminated\n");
  expect(f.invoke("check", f.clone)).toMatchObject({ exit: 1, stdout: expect.stringContaining("calc.ts") });
  rmSync(join(f.clone, "input.link"));
  expect(f.invoke("check", f.clone)).toMatchObject({ exit: 1, stdout: expect.stringContaining("input.link") });
}));

test("refuses missing snapshot bytes and refuses restoration into Shared", () => fixture(f => {
  capture(f);
  expect(f.invoke("restore", f.shared)).toMatchObject({ exit: 2, stdout: expect.stringContaining("Shared checkout") });
  rmSync(join(f.snapshot, "bytes"), { recursive: true });
  const index = readFileSync(join(f.cloneGit, "index"));
  expect(f.invoke("restore", f.clone)).toMatchObject({ exit: 2, stdout: expect.stringContaining('"state":"unavailable"') });
  expect(readFileSync(join(f.cloneGit, "index"))).toEqual(index);
  expect(readFileSync(join(f.clone, "calc.ts"), "utf8")).toBe("base\n");
}));

test.each(["assume-unchanged", "skip-worktree"])("refuses %s before index flags can hide a different diff", flag => fixture(f => {
  for (const repo of [f.shared, f.clone]) writeFileSync(join(repo, "deleted.txt"), "dirty\n");
  git(f.shared, "reset", "-q", "HEAD", "--", "deleted.txt");
  git(f.shared, "update-index", `--${flag}`, "deleted.txt");
  expect(git(f.shared, "diff", "--name-only", "--", "deleted.txt")).toBe("");
  expect(git(f.clone, "diff", "--name-only", "--", "deleted.txt")).toBe("deleted.txt");
  const refused = f.invoke("capture", f.shared);
  expect(refused.exit).toBe(2);
  expect(JSON.parse(refused.stdout)).toMatchObject({ state: "unavailable", error: expect.stringContaining(flag) });

  git(f.shared, "update-index", `--no-${flag}`, "deleted.txt");
  capture(f);
  git(f.clone, "update-index", `--${flag}`, "deleted.txt");
  const index = readFileSync(join(f.cloneGit, "index"));
  for (const command of ["check", "restore"]) {
    const result = f.invoke(command, f.clone);
    expect(result.exit).toBe(2);
    expect(JSON.parse(result.stdout)).toMatchObject({ state: "unavailable", error: expect.stringContaining(flag) });
  }
  expect(readFileSync(join(f.cloneGit, "index"))).toEqual(index);
}));

test("refuses intent-to-add before restoring a different staged and untracked state", () => fixture(f => {
  writeFileSync(join(f.shared, "intent"), "new\n");
  git(f.shared, "add", "-N", "intent");
  expect(git(f.shared, "status", "--porcelain", "--", "intent").trim()).toBe("A intent");
  const result = f.invoke("capture", f.shared);
  expect(result.exit).toBe(2);
  expect(JSON.parse(result.stdout)).toMatchObject({ state: "unavailable", error: expect.stringContaining("intent-to-add") });
  expect(statSync(join(f.clone, "intent"), { throwIfNoEntry: false })).toBeUndefined();
}));

function stageDirectoryReplacement(f: ReturnType<typeof seed>) {
  git(f.shared, "rm", "-qr", "shape");
  const file = join(f.shared, "shape");
  writeFileSync(file, "staged\n");
  git(f.shared, "add", "shape");
  writeFileSync(file, "working\r\n");
  chmodSync(file, 0o751);
  capture(f);
}

test("restores a staged directory-to-file replacement with separate working bytes and mode", () => fixture(f => {
  stageDirectoryReplacement(f);
  expect(f.invoke("check", f.clone)).toMatchObject({ exit: 1 });
  expect(f.invoke("restore", f.clone)).toMatchObject({ exit: 0, stdout: expect.stringContaining('"state":"restored"') });
  expect(f.invoke("check", f.clone)).toMatchObject({ exit: 0, stdout: expect.stringContaining('"state":"match"') });
  expect(git(f.clone, "write-tree")).toBe(git(f.shared, "write-tree"));
  expect(readFileSync(join(f.clone, "shape"), "utf8")).toBe("working\r\n");
  expect(statSync(join(f.clone, "shape")).mode & 0o777).toBe(0o751);
}));

test.each(["extra", "input.ignored"])("preserves unrecorded %s under a directory being replaced", name => fixture(f => {
  stageDirectoryReplacement(f);
  const extra = join(f.clone, "shape", "nested", name);
  writeFileSync(extra, "keep\n");
  expect(f.invoke("restore", f.clone)).toMatchObject({ exit: 2, stdout: expect.stringContaining('"state":"unavailable"') });
  expect(readFileSync(extra, "utf8")).toBe("keep\n");
}));

test("captures and restores a staged file-to-directory replacement", () => fixture(f => {
  rmSync(join(f.shared, "calc.ts"));
  mkdirSync(join(f.shared, "calc.ts", "src"), { recursive: true });
  writeFileSync(join(f.shared, "calc.ts", "src", "nested.ts"), "staged nested\n");
  git(f.shared, "add", "-A", "--", "calc.ts");
  writeFileSync(join(f.shared, "calc.ts", "src", "nested.ts"), "unstaged nested\n");
  const staged = git(f.shared, "write-tree");
  capture(f);
  expect(f.invoke("check", f.clone)).toMatchObject({ exit: 1, stdout: expect.stringContaining('"state":"mismatch"') });
  expect(f.invoke("restore", f.clone)).toMatchObject({ exit: 0, stdout: expect.stringContaining('"state":"restored"') });
  expect(f.invoke("check", f.clone)).toMatchObject({ exit: 0, stdout: expect.stringContaining('"state":"match"') });
  expect(git(f.clone, "write-tree")).toBe(staged);
  expect(readFileSync(join(f.clone, "calc.ts", "src", "nested.ts"), "utf8")).toBe("unstaged nested\n");
}));
