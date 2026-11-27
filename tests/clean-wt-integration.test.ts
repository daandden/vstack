import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./support/fixture.ts";
import { cleanWtFixture } from "./support/clean-wt-fixture.ts";

const fixture = cleanWtFixture();
const { holdLease, session, inventory, linkedWorktree, taskSandbox, remove, publishDefault, integratedDraft, comparedCheckout } = fixture;

test("squash-equivalent tracked drafts use remote HEAD rather than the source checkout branch and remove automatically", () => {
  const path = linkedWorktree("wt-integrated");
  writeFileSync(join(path, "feature.txt"), "first\n");
  git(path, "add", ".");
  git(path, "commit", "-q", "-m", "first");
  writeFileSync(join(path, "feature.txt"), "finished\n");
  git(path, "commit", "-qam", "finish");
  writeFileSync(join(path, "README.md"), "landed draft\n");
  git(path, "add", "README.md");
  git(fixture.repo, "checkout", "-qb", "release");
  git(fixture.repo, "merge", "--squash", "wt/wt-integrated");
  writeFileSync(join(fixture.repo, "README.md"), "landed draft\n");
  writeFileSync(join(fixture.repo, "upstream-only.txt"), "unrelated upstream work\n");
  git(fixture.repo, "add", ".");
  git(fixture.repo, "commit", "-qm", "squashed review");
  publishDefault("release");
  git(fixture.repo, "checkout", "-q", "main");
  const c = comparedCheckout(path);
  expect(c).toMatchObject({ state: "dirty", integration: { status: "verified", ref: "refs/heads/release" }, automatic: true });
  expect(remove(`${path}=${c.fingerprint}`).removed.map((c) => c.path)).toEqual([path]);
  expect(existsSync(path)).toBe(false);
  expect(git(fixture.repo, "rev-parse", "--verify", "wt/wt-integrated")).toMatch(/^[0-9a-f]{40}$/);
});

test("approval cannot discard replaced untracked bytes even when file metadata is restored", () => {
  const path = linkedWorktree("wt-stale-bytes");
  const file = join(path, "notes.txt");
  writeFileSync(file, "first\n");
  utimesSync(file, 1_700_000_000, 1_700_000_000);
  const before = statSync(file);
  const c = comparedCheckout(path);
  writeFileSync(file, "other\n");
  utimesSync(file, before.atime, before.mtime);
  const out = remove("--approve", path, `${path}=${c.fingerprint}`);
  expect(out.removed).toEqual([]);
  expect(existsSync(path)).toBe(true);
});

test.each(["untracked", "ignored", "index"])("integrated tracked work does not authorize unique %s contents", (kind) => {
  const { path } = integratedDraft();
  if (kind === "index") {
    writeFileSync(join(path, "README.md"), "unique staged version\n");
    git(path, "add", "README.md");
    writeFileSync(join(path, "README.md"), "integrated\n");
  } else {
    writeFileSync(join(path, kind === "ignored" ? ".env" : "notes.txt"), "only here\n");
  }
  const c = comparedCheckout(path);
  expect(c.automatic).toBe(false);
  expect(remove(`${path}=${c.fingerprint}`).removed).toEqual([]);
  expect(existsSync(path)).toBe(true);
});

test("a changed advertised default invalidates both automatic removal and an old approval", () => {
  const { path, remote } = integratedDraft();
  const c = comparedCheckout(path);
  expect(c.automatic).toBe(true);
  git(remote, "symbolic-ref", "HEAD", "refs/heads/main");
  const out = remove("--approve", path, `${path}=${c.fingerprint}`);
  expect(out.removed).toEqual([]);
  expect(out.skipped.map((s) => s.path)).toEqual([path]);
});

test("missing remote HEAD evidence leaves a tracked draft unresolved", () => {
  const { path, remote } = integratedDraft();
  git(remote, "symbolic-ref", "HEAD", "refs/heads/absent");
  const c = comparedCheckout(path);
  expect(c).toMatchObject({ automatic: false, integration: { status: "unresolved" } });
  expect(remove(`${path}=${c.fingerprint}`).removed).toEqual([]);
});

test("a newly held idle session with an extra workspace protects an integrated draft", async () => {
  const { path } = integratedDraft();
  const c = comparedCheckout(path);
  session("new-idle-owner", fixture.repo, undefined, { additionalDirectories: [path] });
  await holdLease("new-idle-owner");
  expect(remove(`${path}=${c.fingerprint}`).removed).toEqual([]);
  expect(existsSync(path)).toBe(true);
});

test("new unique history prevents even approved integrated task removal", () => {
  const dead = Bun.spawnSync(["true"]).pid;
  const path = join(taskSandbox("t-integrated-history", { pid: dead }), "m");
  const c = inventory()[path];
  git(path, "checkout", "-qb", "only-here");
  git(path, "commit", "-q", "--allow-empty", "-m", "new history");
  const out = remove("--approve", path, `${path}=${c.fingerprint}`);
  expect(out.removed).toEqual([]);
  expect(existsSync(path)).toBe(true);
});

test("one approval does not authorize another unresolved checkout", () => {
  const first = linkedWorktree("wt-first");
  const second = linkedWorktree("wt-second");
  writeFileSync(join(first, "notes.txt"), "first\n");
  writeFileSync(join(second, "notes.txt"), "second\n");
  const investigated = [first, second].map(comparedCheckout);
  const out = remove("--approve", first, ...investigated.map(({ path, fingerprint }) => `${path}=${fingerprint}`));
  expect(out.removed.map((c) => c.path)).toEqual([first]);
  expect(out.skipped.map((c) => c.path)).toEqual([second]);
  expect(existsSync(second)).toBe(true);
});

test("an integrated draft with a shared external skill link removes only the checkout", () => {
  const { path } = integratedDraft();
  const external = join(fixture.dir, "verify-app");
  mkdirSync(external);
  writeFileSync(join(external, "SKILL.md"), "keep me\n");
  for (const checkout of [fixture.repo, path]) {
    mkdirSync(join(checkout, ".omp", "skills"), { recursive: true });
    symlinkSync(external, join(checkout, ".omp", "skills", "verify-app"));
  }
  writeFileSync(join(fixture.repo, ".git", "info", "exclude"), ".omp/skills/verify-*\n");
  const c = comparedCheckout(path);
  expect(c.automatic).toBe(true);
  expect(remove(`${path}=${c.fingerprint}`).removed.map((c) => c.path)).toEqual([path]);
  expect(readFileSync(join(external, "SKILL.md"), "utf8")).toBe("keep me\n");
});

test("task wrapper artifacts are not discarded with their checkout", () => {
  const dead = Bun.spawnSync(["true"]).pid;
  const entry = taskSandbox("t-wrapper-artifact", { pid: dead });
  writeFileSync(join(entry, "design.md"), "unique design outside m\n");
  const path = join(entry, "m");
  const c = inventory()[path];
  expect(c.verdict).toBe("uncertain");
  const out = remove("--approve", path, `${path}=v1:discovery:${"0".repeat(64)}`);
  expect(out.removed).toEqual([]);
  expect(readFileSync(join(entry, "design.md"), "utf8")).toBe("unique design outside m\n");
});

test("an unlanded rename deletion remains unresolved even when the new filename exists remotely", () => {
  const path = linkedWorktree("wt-rename");
  git(path, "mv", "README.md", "renamed.md");
  git(fixture.repo, "checkout", "-qb", "release");
  writeFileSync(join(fixture.repo, "renamed.md"), "hello\n");
  git(fixture.repo, "add", ".");
  git(fixture.repo, "commit", "-qm", "copy rather than rename");
  publishDefault("release");
  git(fixture.repo, "checkout", "-q", "main");
  const c = comparedCheckout(path);
  expect(c.automatic).toBe(false);
  expect(remove(`${path}=${c.fingerprint}`).removed).toEqual([]);
});

test("removal refreshes a live session's changed workspace list between targets", async () => {
  const first = linkedWorktree("wt-first-removed");
  const second = linkedWorktree("wt-new-workspace");
  const file = session("workspace-owner", fixture.repo);
  await holdLease("workspace-owner");
  const inv = inventory();
  const header = JSON.stringify({ type: "session", id: "workspace-owner", cwd: fixture.repo, additionalDirectories: [second] });
  const observer = Bun.spawn(["python3", "-c", "import os,sys,time\nprint('ready',flush=True)\nwhile os.path.exists(sys.argv[1]): time.sleep(0.002)\nopen(sys.argv[2],'w').write(sys.argv[3]+'\\n')", first, file, header], { stdout: "pipe", stderr: "inherit" });
  fixture.holders.push(observer);
  const reader = observer.stdout.getReader();
  const { value } = await reader.read();
  reader.releaseLock();
  expect(new TextDecoder().decode(value)).toContain("ready");
  const out = remove(`${first}=${inv[first].fingerprint}`, `${second}=${inv[second].fingerprint}`);
  expect(out.removed.map((c) => c.path)).toEqual([first]);
  expect(out.skipped.map((c) => c.path)).toEqual([second]);
  expect(existsSync(second)).toBe(true);
});

test("an unreadable ignored artifact keeps otherwise integrated work unresolved", () => {
  const { path } = integratedDraft();
  writeFileSync(join(fixture.repo, ".env"), "same bytes but unreadable copy\n");
  const file = join(path, ".env");
  writeFileSync(file, "same bytes but unreadable copy\n");
  chmodSync(file, 0);
  try {
    const c = comparedCheckout(path);
    expect(c.automatic).toBe(false);
    expect(c.changes.ignored_unverified).toEqual([".env"]);
    expect(remove(`${path}=${c.fingerprint}`).removed).toEqual([]);
    expect(existsSync(path)).toBe(true);
  } finally {
    chmodSync(file, 0o600);
  }
});

test("approval cannot remove an orphan whose Git history cannot be verified", () => {
  const path = linkedWorktree("wt-orphan-approval");
  rmSync(join(fixture.repo, ".git", "worktrees", "wt-orphan-approval"), { recursive: true });
  const c = inventory()[path];
  const out = remove("--approve", path, `${path}=${c.fingerprint}`);
  expect(out.removed).toEqual([]);
  expect(out.skipped.map((c) => c.path)).toEqual([path]);
  expect(existsSync(path)).toBe(true);
});

test.each(["--skip-worktree", "--assume-unchanged"])("automatic removal retains tracked bytes hidden by %s after inventory", (flag) => {
  writeFileSync(join(fixture.repo, "local-config.txt"), "defaults\n");
  git(fixture.repo, "add", ".");
  git(fixture.repo, "commit", "-qm", "tracked configuration");
  const path = join(fixture.base, "hidden-clone");
  git(fixture.dir, "clone", "-q", "--shared", fixture.repo, path);
  git(fixture.repo, "checkout", "-qb", "release");
  writeFileSync(join(fixture.repo, "README.md"), "integrated\n");
  git(fixture.repo, "commit", "-qam", "landed");
  publishDefault("release");
  git(fixture.repo, "checkout", "-q", "main");
  writeFileSync(join(path, "README.md"), "integrated\n");
  git(path, "update-index", flag, "local-config.txt");
  const c = comparedCheckout(path);
  expect(c.automatic).toBe(true);
  writeFileSync(join(path, "local-config.txt"), "unique bytes after inventory\n");
  const out = remove(`${path}=${c.fingerprint}`);
  expect(out.removed).toEqual([]);
  expect(out.skipped.map((row) => row.path)).toEqual([path]);
  expect(readFileSync(join(path, "local-config.txt"), "utf8")).toBe("unique bytes after inventory\n");
});
