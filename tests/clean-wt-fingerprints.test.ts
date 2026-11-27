import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeExecutable } from "./support/executable.ts";
import { ENV, git } from "./support/fixture.ts";
import { cleanWtFixture, writeListedIgnoredTree } from "./support/clean-wt-fixture.ts";

const fixture = cleanWtFixture();
const { cleanWt, inventory, linkedWorktree, remove, comparedCheckout } = fixture;

test("an unused clean linked worktree is listed as unused and clean, with its branch", () => {
  const path = linkedWorktree("wt-a");
  const c = inventory()[path];
  expect(c).toMatchObject({ entry: path, kind: "linked-worktree", verdict: "unused", state: "clean", branch: "wt/wt-a", reasons: [], owners: [] });
  expect(c.fingerprint).toMatch(/^v1:discovery:[0-9a-f]{64}$/);
});

test("v1 discovery fingerprint preserves ignored-file entries with and without stat metadata", () => {
  const date = "2000-01-01T00:00:00Z";
  const commit = Bun.spawnSync(["git", "commit", "-q", "--amend", "--no-edit", `--date=${date}`], {
    cwd: fixture.repo, env: { ...ENV, GIT_COMMITTER_DATE: date }, stderr: "pipe",
  });
  expect(commit.exitCode).toBe(0);
  const path = linkedWorktree("wt-fingerprint");
  for (const root of [fixture.repo, path]) writeFileSync(join(root, ".env"), "same ignored bytes\n");
  const gone = join(path, "local-cache", "gone");
  mkdirSync(dirname(gone));
  writeFileSync(gone, "gone by inspection\n");
  writeExecutable(join(fixture.dir, "bin", "git"), "sh", `
if [ "$PWD" = ${JSON.stringify(path)} ] && [ "$1" = status ]; then
  "$FAKE_GIT" "$@" || exit $?
  /bin/rm ${JSON.stringify(gone)}
  exit $?
fi
exec "$FAKE_GIT" "$@"
`);
  const preload = join(fixture.dir, "fingerprint-stats.ts");
  const fixedStats = {
    [path]: { dev: 1, ino: 2, birthtimeMs: 3 },
    [join(path, ".git")]: { dev: 1, ino: 4, birthtimeMs: 5 },
    [join(path, ".env")]: { ino: 6, mode: 0o100644, mtimeMs: 7, ctimeMs: 8 },
  };
  writeFileSync(preload, `
import { mock } from "bun:test";
import * as fs from "node:fs";
const actual = fs.lstatSync;
const stamps = ${JSON.stringify(fixedStats)};
mock.module("node:fs", () => ({
  ...fs, lstatSync(file, ...args) {
    const stat = actual(file, ...args);
    return Object.hasOwn(stamps, file) ? Object.assign(stat, stamps[file]) : stat;
  },
}));
`);
  const result = cleanWt(["inventory"], {}, fixture.repo, ["--preload", preload]);
  expect(result.stderr).toBe("");
  expect(result.code).toBe(0);
  expect(result.json.checkouts).toEqual([expect.objectContaining({
    path, changes: { ignored_unverified: ["local-cache/gone"] },
  })]);
  expect(result.json.checkouts[0].fingerprint).toBe("v1:discovery:0d3f3d4b6f6867c30e2d0527865733a9fc7368c71549f89ee2e6eae4d31685f8");
});

test("listed ignored content is not read and does not stop automatic cleanup even when it changes", () => {
  const dependencies = linkedWorktree("wt-dependencies");
  const monorepo = linkedWorktree("wt-monorepo");
  const control = linkedWorktree("wt-control");
  const buildTree = join(monorepo, "packages", "web", "build");
  const dependencyTree = writeListedIgnoredTree(dependencies);
  mkdirSync(buildTree, { recursive: true });
  const dependency = join(dependencyTree, "local-patch.js");
  writeFileSync(join(monorepo, "packages", "web", "web.tsbuildinfo"), "cache\n");
  writeFileSync(join(buildTree, "old.js"), "one-off artifact\n");
  writeFileSync(join(fixture.repo, ".env"), "TOKEN=1\n");
  writeFileSync(join(control, ".env"), "TOKEN=2\n");

  const paths = [dependencies, monorepo];
  const before = inventory();
  const progress = cleanWt(["inventory", "--progress"]);
  expect(progress.code).toBe(0);
  expect(progress.json.checkouts).toEqual(Object.values(before));
  const reads = progress.stderr.trim().split("\n").map(line => JSON.parse(line));
  for (const path of paths) {
    expect(before[path]).toMatchObject({ state: "clean", automatic: true });
    expect(before[path].changes).toEqual({});
    expect(reads).toContainEqual({ phase: "contents", stage: "complete", path, files: 0, bytes: 0 });
  }
  expect(before[control]).toMatchObject({ state: "dirty", automatic: false, changes: { ignored_unique: [".env"] } });
  const controlReads = reads.find(r => r.phase === "contents" && r.stage === "complete" && r.path === control);
  expect(controlReads.files).toBeGreaterThan(0);
  expect(controlReads.bytes).toBeGreaterThan(0);

  const ignoredStatus = (path: string) => git(path, "status", "--porcelain=v2", "-z", "--untracked-files=all", "--ignored");
  const statuses = paths.map(ignoredStatus);
  writeFileSync(dependency, "different hand edit\n");
  writeFileSync(join(dependencyTree, "added.js"), "new artifact\n");
  renameSync(join(buildTree, "old.js"), join(buildTree, "renamed.js"));
  rmSync(join(monorepo, "packages", "web", "web.tsbuildinfo"));
  const after = inventory();
  paths.forEach((path, i) => {
    expect(ignoredStatus(path)).not.toBe(statuses[i]);
    expect(after[path].fingerprint).toBe(before[path].fingerprint);
  });

  const result = remove(...paths.map(path => `${path}=${before[path].fingerprint}`));
  expect(result).toEqual({ removed: paths.map(path => ({ path, method: "git worktree remove" })), skipped: [], failed: [] });
  for (const path of paths) {
    expect(existsSync(path)).toBe(false);
    expect(git(fixture.repo, "rev-parse", "--verify", `refs/heads/${before[path].branch}`)).toMatch(/^[0-9a-f]{40}$/);
  }
  expect(readFileSync(join(control, ".env"), "utf8")).toBe("TOKEN=2\n");
});

test("discovery defers contents for Git-dirty work that targeted inventory still reads", () => {
  const path = linkedWorktree("wt-deferred");
  const control = linkedWorktree("wt-ignored-only");
  const unlisted = Buffer.alloc(2 * 1024 * 1024, 0x61);
  const draft = join(path, "draft.txt");
  writeFileSync(draft, "uncommitted work\n");
  const listed = writeListedIgnoredTree(path);
  writeFileSync(join(listed, "generated.bin"), Buffer.alloc(unlisted.length * 2, 0x62));
  mkdirSync(join(path, "local-cache"));
  writeFileSync(join(path, "local-cache", "unique.bin"), unlisted);
  writeFileSync(join(control, ".env"), "TOKEN=local\n");

  const discovery = cleanWt(["inventory", "--progress"]);
  expect(discovery.code).toBe(0);
  expect(discovery.json.checkouts).toContainEqual(expect.objectContaining({
    path, outcome: "contents deferred", state: "dirty", automatic: false, fingerprint: "",
    source_git_dir: join(fixture.repo, ".git"), changes: { untracked: ["draft.txt"] },
  }));
  expect(discovery.json.checkouts).toContainEqual(expect.objectContaining({
    path: control, outcome: "inspected", automatic: false, changes: { ignored_unique: [".env"] },
  }));
  const discoveryReads = discovery.stderr.trim().split("\n").map(line => JSON.parse(line));
  expect(discoveryReads).toContainEqual({ phase: "contents", stage: "complete", path, files: 0, bytes: 0 });
  expect(discoveryReads).toContainEqual({ phase: "contents", stage: "complete", path: control, files: 1, bytes: 12 });

  const sourceFacts = cleanWt(["inventory", "--prepare-source", join(fixture.repo, ".git")]);
  expect(sourceFacts.code).toBe(0);
  expect(sourceFacts.stderr).toBe("");
  const facts = join(fixture.dir, "deferred-source-facts.json");
  writeFileSync(facts, sourceFacts.stdout);
  const targeted = cleanWt(["inventory", "--progress", "--target", path, "--source-facts", facts]);
  expect(targeted.code).toBe(0);
  expect(targeted.json.checkouts).toEqual([expect.objectContaining({
    path, outcome: "inspected", state: "dirty", automatic: false, fingerprint: expect.stringMatching(/^v1:targeted:[0-9a-f]{64}$/),
    changes: { untracked: ["draft.txt"], ignored_unique: ["local-cache/unique.bin"] },
  })]);
  const targetedReads = targeted.stderr.trim().split("\n").map(line => JSON.parse(line));
  expect(targetedReads).toContainEqual({ phase: "contents", stage: "complete", path, files: 2, bytes: unlisted.length + 17 });
  expect(readFileSync(draft, "utf8")).toBe("uncommitted work\n");
  expect(statSync(join(listed, "generated.bin")).size).toBe(unlisted.length * 2);
  expect(statSync(join(path, "local-cache", "unique.bin")).size).toBe(unlisted.length);
});

test("tracked and non-ignored untracked build paths still block automatic cleanup", () => {
  const tracked = "packages/web/build/manifest";
  mkdirSync(join(fixture.repo, dirname(tracked)), { recursive: true });
  writeFileSync(join(fixture.repo, tracked), "committed\n");
  git(fixture.repo, "add", "-f", tracked);
  git(fixture.repo, "commit", "-qm", "track build manifest");
  const path = linkedWorktree("wt-build-work");
  writeFileSync(join(path, tracked), "edited\n");
  writeFileSync(join(path, "build"), "untracked\n");
  writeFileSync(join(path, "packages", "web", "build", "generated"), "ignored\n");
  const checkout = inventory()[path];
  expect(checkout).toMatchObject({ outcome: "contents deferred", state: "dirty", automatic: false, changes: {
    unstaged: [tracked], untracked: ["build"],
  } });
  const investigated = comparedCheckout(path);
  expect(investigated.changes.ignored_unique).toBeUndefined();
  const result = remove(`${path}=${investigated.fingerprint}`);
  expect(result.removed).toEqual([]);
  expect(result.skipped).toEqual([{ path, reason: "it holds dirty work, and removing it needs --approve" }]);
  expect(readFileSync(join(path, tracked), "utf8")).toBe("edited\n");
  expect(readFileSync(join(path, "build"), "utf8")).toBe("untracked\n");
});
