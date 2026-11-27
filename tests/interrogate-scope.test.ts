import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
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
