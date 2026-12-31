import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeExecutable } from "./support/executable.ts";
import { git } from "./support/fixture.ts";
import { cleanWtFixture, writeListedIgnoredTree, SCRIPT } from "./support/clean-wt-fixture.ts";

const fixture = cleanWtFixture();
const { cleanWt, inventory, linkedWorktree, taskSandbox, remove, comparedCheckout, ovnfsCheckout } = fixture;

test("staged, unstaged, and untracked changes make a checkout dirty, and each is listed", () => {
  const path = linkedWorktree("wt-dirty");
  writeFileSync(join(path, "staged.txt"), "s\n");
  git(path, "add", "staged.txt");
  writeFileSync(join(path, "README.md"), "changed\n");
  mkdirSync(join(path, "notes"));
  writeFileSync(join(path, "notes", "draft.md"), "d\n");
  const c = inventory()[path];
  expect(c).toMatchObject({ outcome: "contents deferred", state: "dirty", automatic: false, fingerprint: "" });
  expect(c.changes).toMatchObject({ staged: ["staged.txt"], unstaged: ["README.md"], untracked: ["notes/draft.md"] });
});

test("an ignored or excluded file counts as dirty unless the main checkout holds the same bytes or link target", () => {
  // The main checkout's own ignored and excluded files, which omp's clone carries into a new worktree.
  writeFileSync(join(fixture.repo, ".env"), "TOKEN=1\n");
  mkdirSync(join(fixture.repo, "local-cache", "pkg"), { recursive: true });
  writeFileSync(join(fixture.repo, "local-cache", "pkg", "index.js"), "x\n");
  mkdirSync(join(fixture.repo, ".omp", "skills"), { recursive: true });
  symlinkSync(join(fixture.dir, "verify-app"), join(fixture.repo, ".omp", "skills", "verify-app"));
  writeFileSync(join(fixture.repo, ".git", "info", "exclude"), ".omp/skills/verify-*\n");

  const same = linkedWorktree("wt-same");
  writeFileSync(join(same, ".env"), "TOKEN=1\n");
  mkdirSync(join(same, "local-cache", "pkg"), { recursive: true });
  writeFileSync(join(same, "local-cache", "pkg", "index.js"), "x\n");
  mkdirSync(join(same, ".omp", "skills"), { recursive: true });
  symlinkSync(join(fixture.dir, "verify-app"), join(same, ".omp", "skills", "verify-app"));

  const edited = linkedWorktree("wt-edited");
  writeFileSync(join(edited, ".env"), "TOKEN=2\n");
  mkdirSync(join(edited, "local-cache", "pkg"), { recursive: true });
  writeFileSync(join(edited, "local-cache", "pkg", "index.js"), "x\n");
  writeFileSync(join(edited, "local-cache", "pkg", "patched.js"), "local fix\n");
  mkdirSync(join(edited, ".omp", "skills"), { recursive: true });
  symlinkSync(join(fixture.dir, "elsewhere"), join(edited, ".omp", "skills", "verify-app"));

  const inv = inventory();
  expect(inv[same]).toMatchObject({ state: "clean" });
  expect(inv[edited].state).toBe("dirty");
  expect(inv[edited].changes.ignored_unique.sort()).toEqual([".env", ".omp/skills/verify-app", "local-cache/pkg/patched.js"]);
});

test.each([
  { approve: false, targeted: false },
  { approve: true, targeted: false },
  { approve: true, targeted: true },
])("changed source bytes invalidate a preservation fingerprint: %j", ({ approve, targeted }) => {
  const path = linkedWorktree("wt-source-changed");
  const source = join(fixture.repo, ".env");
  const target = join(path, ".env");
  writeFileSync(source, "TOKEN=1\n");
  writeFileSync(target, "TOKEN=1\n");
  if (targeted) writeFileSync(join(path, "draft.txt"), "uncommitted work\n");
  const before = targeted ? comparedCheckout(path) : inventory()[path];
  expect(before).toMatchObject({ state: targeted ? "dirty" : "clean", automatic: !targeted });
  expect(before.changes).not.toHaveProperty("ignored_unique");

  writeFileSync(source, "TOKEN=2\n");
  const result = remove(...(approve ? ["--approve", path] : []), `${path}=${before.fingerprint}`);
  expect(result).toEqual({
    removed: [], skipped: [{ path, reason: "it changed since the inventory" }], failed: [],
  });
  expect(readFileSync(target, "utf8")).toBe("TOKEN=1\n");
  expect(readFileSync(source, "utf8")).toBe("TOKEN=2\n");
});

test("commits and stashes that exist only in a checkout are listed as unique history", () => {
  const dead = Bun.spawnSync(["true"]).pid;
  const m = join(taskSandbox("t-work", { pid: dead, id: "Work1" }), "m");
  git(m, "checkout", "-q", "-b", "task/work");
  writeFileSync(join(m, "feature.txt"), "f\n");
  git(m, "add", "feature.txt");
  git(m, "commit", "-q", "-m", "task work");
  const taskCommit = git(m, "rev-parse", "HEAD");
  writeFileSync(join(m, "README.md"), "wip\n");
  git(m, "stash", "-q");
  const stash = git(m, "rev-parse", "stash@{0}");

  const detached = join(fixture.base, "wt-detached");
  git(fixture.repo, "worktree", "add", "-q", "--detach", detached);
  writeFileSync(join(detached, "spike.txt"), "s\n");
  git(detached, "add", "spike.txt");
  git(detached, "commit", "-q", "-m", "spike");
  const spike = git(detached, "rev-parse", "HEAD");

  const plain = linkedWorktree("wt-plain");

  const inv = inventory();
  expect(inv[m].unique_history).toEqual([
    { ref: "refs/heads/task/work", sha: taskCommit },
    { ref: "stash@{0}", sha: stash },
  ]);
  expect(inv[detached].unique_history).toEqual([{ ref: "HEAD", sha: spike }]);
  expect(inv[plain].unique_history).toEqual([]);
});

test("a linked worktree whose registration is gone has an unknown state", () => {
  const path = linkedWorktree("wt-orphan");
  rmSync(join(fixture.repo, ".git", "worktrees", "wt-orphan"), { recursive: true });
  const c = inventory()[path];
  expect(c).toMatchObject({ kind: "orphaned-worktree", state: "unknown", unique_history: [] });
  expect(c.changes.unreadable.join(" ")).toContain("registration");
});

test("remove takes an unused clean linked worktree out of git and off disk, and keeps its branch", () => {
  const path = linkedWorktree("wt-a");
  const c = inventory()[path];
  const out = remove(`${path}=${c.fingerprint}`);
  expect(out).toEqual({ removed: [{ path, method: "git worktree remove" }], skipped: [], failed: [] });
  expect(existsSync(path)).toBe(false);
  expect(git(fixture.repo, "worktree", "list", "--porcelain")).not.toContain(path);
  expect(git(fixture.repo, "rev-parse", "--verify", "refs/heads/wt/wt-a")).toMatch(/^[0-9a-f]{40}$/);
});

test("a killed checkout removal leaves the first result readable during the second teardown", () => {
  const paths = ["wt-first", "wt-second", "wt-third"].map(name => linkedWorktree(name));
  const before = inventory();
  const targets = paths.map(path => `${path}=${before[path].fingerprint}`);
  const result = cleanWt(["remove", "--progress", ...targets], {
    CLEAN_FAULT: "kill-worktree", CLEAN_FAULT_PATH: paths[1],
  }, fixture.repo, ["--preload", join(import.meta.dir, "support", "cleanup-fault.ts")]);
  expect(result.code).not.toBe(0);
  expect(result.stdout).toBe("");
  expect(paths.map(path => existsSync(path))).toEqual([false, true, true]);
  expect(result.stderr.trim().split("\n").map(line => JSON.parse(line)).filter(event => event.phase === "result")).toEqual([
    { phase: "result", outcome: "removed", item: { path: paths[0], method: "git worktree remove" } },
  ]);
});

test.each(["nonzero", "empty"])("remove reports a registration check failure (%s) without repeating Git teardown", (kind) => {
  const path = linkedWorktree("wt-verify-failed");
  const { fingerprint } = inventory()[path];
  const log = join(fixture.dir, "git-remove-calls");
  writeExecutable(join(fixture.dir, "bin", "git"), "sh", `
if [ "$2 $3" = "worktree remove" ]; then
  echo remove >> ${JSON.stringify(log)}
elif [ "$2 $3" = "worktree list" ] && [ -f ${JSON.stringify(log)} ]; then
  ${kind === "nonzero" ? "echo 'fixture: cannot verify Git registration' >&2; exit 1" : "exit 0"}
fi
exec "$FAKE_GIT" "$@"
`);
  const error = kind === "nonzero" ? "fixture: cannot verify Git registration" : "git worktree list returned no registrations after removal";

  const result = cleanWt(["remove", "--progress", `${path}=${fingerprint}`]);
  expect(result.code).toBe(0);
  expect(result.json).toEqual({ removed: [], skipped: [], failed: [{ path, error }] });
  expect(result.stderr.trim().split("\n").map(line => JSON.parse(line)).filter(event => event.phase === "result")).toEqual([
    { phase: "result", outcome: "failed", item: { path, error } },
  ]);
  expect(readFileSync(log, "utf8")).toBe("remove\n");
  expect(existsSync(path)).toBe(false);
  expect(git(fixture.repo, "rev-parse", "--verify", "refs/heads/wt/wt-verify-failed")).toMatch(/^[0-9a-f]{40}$/);
});

test("remove skips a checkout that changed or came into use after the inventory", () => {
  const changed = linkedWorktree("wt-changed");
  const used = linkedWorktree("wt-used");
  const inv = inventory();
  writeFileSync(join(changed, "late.txt"), "written after the inventory\n");
  const shell = Bun.spawn(["sleep", "600"], { cwd: used });
  fixture.holders.push(shell);
  const out = remove(`${changed}=${inv[changed].fingerprint}`, `${used}=${inv[used].fingerprint}`);
  expect(out.removed).toEqual([]);
  expect(out.skipped.map((s) => s.path)).toEqual([changed, used]);
  expect(out.skipped[0].reason).toContain("changed since the inventory");
  expect(out.skipped[1].reason).toContain("in use");
  expect(existsSync(changed) && existsSync(used)).toBe(true);
});

test("dirty work is removed only with --approve, and unique history is never removed", () => {
  const dirty = linkedWorktree("wt-dirty");
  writeFileSync(join(dirty, "draft.md"), "draft\n");
  const dead = Bun.spawnSync(["true"]).pid;
  const sandbox = taskSandbox("t-work", { pid: dead, id: "Work1" });
  const m = join(sandbox, "m");
  git(m, "checkout", "-q", "-b", "task/work");
  git(m, "commit", "-q", "--allow-empty", "-m", "task work");
  writeListedIgnoredTree(m);
  const inv = inventory();
  const investigated = comparedCheckout(dirty);
  const unapproved = remove(`${dirty}=${investigated.fingerprint}`, `${m}=${inv[m].fingerprint}`);
  expect(unapproved.removed).toEqual([]);
  expect(unapproved.skipped.map((s) => s.reason)).toEqual([
    "it holds dirty work, and removing it needs --approve",
    "it holds commits or stashes that exist nowhere else (refs/heads/task/work); push or branch them first",
  ]);
  const approved = remove("--approve", dirty, "--approve", m, `${dirty}=${investigated.fingerprint}`, `${m}=${inv[m].fingerprint}`);
  expect(approved.removed).toEqual([{ path: dirty, method: "git worktree remove --force" }]);
  expect(approved.skipped.map((s) => s.path)).toEqual([m]);
  expect(existsSync(dirty)).toBe(false);
  expect(existsSync(m)).toBe(true);
  expect(git(fixture.repo, "rev-parse", "--verify", "refs/heads/wt/wt-dirty")).toMatch(/^[0-9a-f]{40}$/);
}, 30000);

test("remove refuses a present path that names no checkout, before it removes anything", () => {
  const path = linkedWorktree("wt-a");
  const c = inventory()[path];
  const unknown = join(fixture.base, "not-a-checkout");
  mkdirSync(unknown);
  const r = cleanWt(["remove", `${path}=${c.fingerprint}`, `${unknown}=${c.fingerprint}`]);
  expect(r.code).toBe(2);
  expect(r.stderr).toContain("is not a checkout");
  expect(existsSync(path)).toBe(true);
});

test("remove requires a new inventory for old-format fingerprints before removing anything", () => {
  const first = linkedWorktree("wt-current-format");
  const second = linkedWorktree("wt-old-format");
  const { fingerprint } = inventory()[first];
  const r = cleanWt(["remove", `${first}=${fingerprint}`, "--approve", second, `${second}=${"0".repeat(64)}`]);
  expect(r.code).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr).toContain("run a new inventory");
  expect(existsSync(first) && existsSync(second)).toBe(true);
});

test("remove refuses duplicate checkout paths before any teardown", () => {
  const path = linkedWorktree("wt-duplicate");
  const { fingerprint } = inventory()[path];
  const r = cleanWt(["remove", `${path}=${fingerprint}`, `${path}/=${fingerprint}`]);
  expect(r.code).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr).toContain("more than once");
  expect(existsSync(path)).toBe(true);
});

test.each(["linked", "ovnfs"])("remove skips a vanished %s target and continues the validated batch", (kind) => {
  const survivor = linkedWorktree("wt-a");
  const gone = kind === "linked" ? linkedWorktree("wt-z") : ovnfsCheckout("omp-gone");
  const prior = inventory();
  if (kind === "linked") git(fixture.repo, "worktree", "remove", gone);
  else {
    rmSync(gone, { recursive: true });
    writeFileSync(join(fixture.ovnfsRoot, "checkouts.json"), "[]");
  }
  const targets = [`${gone}=${prior[gone].fingerprint}`, `${survivor}=${prior[survivor].fingerprint}`];
  const unmatched = cleanWt(["remove", "--approve", join(fixture.base, "unmatched"), ...targets]);
  expect(unmatched.code).toBe(2);
  expect(unmatched.stderr).toContain("names no checkout in this removal");
  expect(existsSync(survivor)).toBe(true);
  const malformed = cleanWt(["remove", ...targets, `=${prior[gone].fingerprint}`]);
  expect(malformed.code).toBe(2);
  expect(malformed.stderr).toContain("is not <path>=<fingerprint>");
  expect(existsSync(survivor)).toBe(true);

  const result = cleanWt(["remove", "--progress", ...targets]);
  expect(result.code).toBe(0);
  expect(result.json).toEqual({
    skipped: [{ path: gone, reason: expect.stringContaining("vanished") }],
    removed: [{ path: survivor, method: "git worktree remove" }],
    failed: [],
  });
  expect(result.stderr).toContain('"stage":"skipped"');
  expect(result.stderr.trim().split("\n").map(line => JSON.parse(line)).filter(event => event.phase === "result")).toEqual([
    { phase: "result", outcome: "skipped", item: result.json.skipped[0] },
    { phase: "result", outcome: "removed", item: result.json.removed[0] },
  ]);
  expect(existsSync(gone)).toBe(false);
  expect(existsSync(survivor)).toBe(false);
  expect(git(fixture.repo, "branch", "--list", "wt/wt-a")).toContain("wt/wt-a");
});

test.each(["vanished", "replaced", "inspection failed"])("the approval planner refuses a %s discovery outcome", (outcome) => {
  const path = linkedWorktree("wt-a");
  writeFileSync(join(path, "draft.txt"), "draft");
  const checkout = inventory()[path];
  const target = {
    checkout: { ...checkout, outcome }, repository: "fixture", verdict: "Uncommitted draft",
    contents: [{ category: "source", detail: "draft.txt" }], integration: { gap: "No integrated copy" },
    classification: "unique unfinished work", risk: "Loses the draft", recommendation: { action: "keep", reason: "Only copy" },
  };
  const r = Bun.spawnSync([process.execPath, join(dirname(SCRIPT), "approval.ts"), "-"], {
    cwd: fixture.repo, stdin: Buffer.from(JSON.stringify({ version: 1, targets: [target] })), stdout: "pipe", stderr: "pipe",
  });
  expect(r.exitCode).not.toBe(0);
  expect(r.stdout.toString()).toBe("");
  expect(r.stderr.toString()).toContain(outcome);
  expect(readFileSync(join(path, "draft.txt"), "utf8")).toBe("draft");
});

test("inventory exits nonzero when two memberships claim the same checkout path", () => {
  const path = linkedWorktree("wt-a");
  writeFileSync(join(fixture.ovnfsRoot, "checkouts.json"), JSON.stringify([{ path, name: "omp-same-path", source: fixture.repo }]));
  const r = cleanWt(["inventory"]);
  expect(r.code).not.toBe(0);
  expect(r.stdout).toBe("");
  expect(r.stderr).toContain("duplicate checkout path");
  expect(existsSync(path)).toBe(true);
});

test("a standalone clone is told apart from a linked worktree, and its removal deletes the clone's dir", () => {
  const clone = join(fixture.base, "clone-a");
  git(fixture.dir, "clone", "-q", fixture.repo, clone);
  const c = inventory()[clone];
  expect(c).toMatchObject({ kind: "standalone-clone", entry: clone, verdict: "unused", state: "clean", unique_history: [] });
  expect(remove(`${clone}=${c.fingerprint}`).removed).toEqual([{ path: clone, method: "rm -r" }]);
  expect(existsSync(clone)).toBe(false);
});

test("a retained task workspace on a mount backend stays uncertain, because only omp can tear it down", () => {
  const dead = Bun.spawnSync(["true"]).pid;
  const sandbox = taskSandbox("t-retained", { pid: dead, id: "Kept1" });
  writeFileSync(join(sandbox, ".omp-retained-backend.json"), JSON.stringify({ backend: 4, retainedAt: "2026-10-21T00:00:00.000Z" }));
  const c = inventory()[join(sandbox, "m")];
  expect(c.verdict).toBe("uncertain");
  expect(c.reasons.join(" ")).toContain("native teardown");
});

test("with --await-save a removal starts only after the caller saved the result before it", async () => {
  const paths = ["wt-a", "wt-b"].map((name) => linkedWorktree(name));
  const listed = inventory();
  expect(cleanWt(["inventory", "--await-save"]).stderr).toContain("--await-save requires remove");
  const child = Bun.spawn(["bun", SCRIPT, "remove", "--await-save", "--base", fixture.base, "--sessions", fixture.sessions, ...paths.map((path) => `${path}=${listed[path].fingerprint}`)], {
    cwd: fixture.repo, env: fixture.env(), stdin: "pipe", stdout: "pipe", stderr: "pipe",
  });
  const reader = child.stderr.getReader();
  const result = async () => JSON.parse(new TextDecoder().decode((await reader.read()).value));
  expect(await result()).toMatchObject({ phase: "result", outcome: "removed", item: { path: paths[0] } });
  await Bun.sleep(300);
  expect(paths.map((path) => existsSync(path))).toEqual([false, true]);
  child.stdin.write("\n");
  child.stdin.flush();
  expect(await result()).toMatchObject({ phase: "result", outcome: "removed", item: { path: paths[1] } });
  child.stdin.write("\n");
  child.stdin.flush();
  expect(JSON.parse(await new Response(child.stdout).text()).removed).toHaveLength(2);
  expect(await child.exited).toBe(0);
});
