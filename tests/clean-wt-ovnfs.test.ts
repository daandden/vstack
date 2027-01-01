import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeExecutable } from "./support/executable.ts";
import { ENV, git } from "./support/fixture.ts";
import { cleanWtFixture, FAKE_OVNFS, writeListedIgnoredTree, type Checkout } from "./support/clean-wt-fixture.ts";

const fixture = cleanWtFixture();
const { holdLease, session, cleanWt, inventory, linkedWorktree, taskSandbox, remove, publishDefault, integratedDraft, comparedCheckout, ovnfsCheckout } = fixture;

test("inventory finds omp ovnfs checkouts outside the base and protects unknown origins", () => {
  const path = ovnfsCheckout("omp-kept-123");
  const unknown = ovnfsCheckout("omp-unknown-456", join(fixture.dir, "missing-source"));
  const custom = ovnfsCheckout("personal-checkout");
  const inv = inventory();
  expect(inv[path]).toMatchObject({ kind: "ovnfs", entry: path, verdict: "unused", state: "clean", automatic: true });
  expect(inv[unknown]).toMatchObject({ kind: "ovnfs", verdict: "uncertain", state: "not checked" });
  expect(inv[custom]).toMatchObject({ kind: "ovnfs", verdict: "uncertain", state: "not checked", fingerprint: "" });
  expect(inv[custom].reasons.length).toBeGreaterThan(0);
});

test("clean unused ovnfs checkouts are removed through the public CLI and keep their snapshots", () => {
  const path = ovnfsCheckout("omp-clean-123");
  const snapshot = { id: "s1", checkout: "omp-clean-123" };
  writeFileSync(join(fixture.ovnfsRoot, "snapshots.json"), JSON.stringify([snapshot]));
  const c = inventory()[path];
  const out = cleanWt(["remove", `${path}=${c.fingerprint}`]);
  expect(out.json).toEqual({ removed: [{ path, method: "ovnfs rm" }], skipped: [], failed: [] });
  expect(existsSync(path)).toBe(false);
  expect(JSON.parse(readFileSync(join(fixture.ovnfsRoot, "checkouts.json"), "utf8"))).toEqual([]);
  expect(JSON.parse(readFileSync(join(fixture.ovnfsRoot, "snapshots.json"), "utf8"))).toEqual([snapshot]);
  expect(git(fixture.repo, "status", "--porcelain")).toBe("");
});

test("a verified ovnfs squash draft with history saved outside its direct source is eligible and keeps its snapshot", () => {
  const name = "omp-squash-draft";
  const directSource = join(fixture.base, "wt-standalone");
  git(fixture.repo, "clone", "-q", "--shared", fixture.repo, directSource);
  git(directSource, "remote", "remove", "origin");
  const path = ovnfsCheckout(name, directSource);
  const snapshot = { id: "squash-snapshot", checkout: name };
  writeFileSync(join(fixture.ovnfsRoot, "snapshots.json"), JSON.stringify([snapshot]));
  writeFileSync(join(path, "feature.txt"), "feature\n");
  git(path, "add", "feature.txt");
  git(path, "commit", "-qm", "draft");
  const draft = git(path, "rev-parse", "HEAD");
  git(fixture.repo, "fetch", "-q", path, "HEAD:refs/tags/saved-draft");
  git(fixture.repo, "merge", "--squash", "saved-draft");
  writeFileSync(join(path, "README.md"), "landed draft\n");
  git(path, "add", "README.md");
  writeFileSync(join(fixture.repo, "README.md"), "landed draft\n");
  git(fixture.repo, "add", "README.md");
  git(fixture.repo, "commit", "-qm", "squashed review");
  publishDefault("main");
  expect(git(directSource, "for-each-ref", "--contains", draft)).toBe("");
  expect(git(fixture.repo, "rev-parse", "saved-draft")).toBe(draft);
  const plain = Bun.spawnSync(["bun", FAKE_OVNFS, "--json", "rm", "--sticky-snapshots", name], {
    env: { ...ENV, FAKE_OVNFS_ROOT: fixture.ovnfsRoot, FAKE_GIT: Bun.which("git")!, FAKE_OVNFS_PROTECT_COMMITS: "1" },
  });
  expect(plain.exitCode).toBe(1);
  expect(plain.stderr.toString()).toContain("unsaved commits");
  const c = comparedCheckout(path);
  expect(c).toMatchObject({ automatic: true, unique_history: [], integration: { status: "verified" } });
  const out = cleanWt(["remove", `${path}=${c.fingerprint}`], { FAKE_OVNFS_PROTECT_COMMITS: "1" });
  expect(out.json).toEqual({ removed: [{ path, method: "ovnfs rm" }], skipped: [], failed: [] });
  expect(existsSync(path)).toBe(false);
  expect(JSON.parse(readFileSync(join(fixture.ovnfsRoot, "snapshots.json"), "utf8"))).toEqual([snapshot]);
});

test("unsupported ovnfs rm flags fail closed without retrying or dropping a snapshot", () => {
  const name = "omp-unsupported-rm";
  const path = ovnfsCheckout(name);
  const snapshot = { id: "saved-snapshot", checkout: name };
  writeFileSync(join(fixture.ovnfsRoot, "snapshots.json"), JSON.stringify([snapshot]));
  const c = inventory()[path];
  const out = cleanWt(["remove", `${path}=${c.fingerprint}`], { FAKE_OVNFS_UNSUPPORTED_RM_FLAGS: "1" });
  expect(out.code).toBe(0);
  expect(out.json).toEqual({ removed: [], skipped: [], failed: [{ path, error: "fixture: unknown flag --force", intact: true }] });
  expect(existsSync(path)).toBe(true);
  expect(JSON.parse(readFileSync(join(fixture.ovnfsRoot, "checkouts.json"), "utf8"))).toMatchObject([{ name, path }]);
  expect(JSON.parse(readFileSync(join(fixture.ovnfsRoot, "snapshots.json"), "utf8"))).toEqual([snapshot]);
  const calls = readFileSync(join(fixture.ovnfsRoot, "calls.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  expect(calls.filter(call => call.args.includes("rm")).map(call => call.args))
    .toEqual([["--json", "rm", "--force", "--sticky-snapshots", name]]);
  const reads = calls.map(call => call.args).filter(args => !args.includes("rm"));
  expect(reads).toEqual(reads.map(() => expect.arrayContaining(["--json", expect.stringMatching(/^(status|ls)$/)])));
});

test("ovnfs removal waits for mounted directory visibility without repeating deletion", async () => {
  const name = "omp-delayed-visibility";
  const path = ovnfsCheckout(name);
  const snapshot = { id: "delayed-snapshot", checkout: name };
  writeFileSync(join(fixture.ovnfsRoot, "snapshots.json"), JSON.stringify([snapshot]));
  const c = inventory()[path];
  const observer = Bun.spawn(["python3", "-c", "import json,sys,time,shutil\nprint('ready',flush=True)\nwhile any(e['name']==sys.argv[2] for e in json.load(open(sys.argv[1]))): time.sleep(0.002)\ntime.sleep(0.2)\nshutil.rmtree(sys.argv[3])", join(fixture.ovnfsRoot, "checkouts.json"), name, path], { stdout: "pipe", stderr: "inherit" });
  fixture.holders.push(observer);
  const reader = observer.stdout.getReader();
  const { value } = await reader.read();
  reader.releaseLock();
  expect(new TextDecoder().decode(value)).toContain("ready");
  const out = cleanWt(["remove", `${path}=${c.fingerprint}`], { FAKE_OVNFS_RETAIN_DIRECTORY: "1" });
  expect(out.json).toEqual({ removed: [{ path, method: "ovnfs rm" }], skipped: [], failed: [] });
  expect(existsSync(path)).toBe(false);
  expect(await observer.exited).toBe(0);
  expect(JSON.parse(readFileSync(join(fixture.ovnfsRoot, "snapshots.json"), "utf8"))).toEqual([snapshot]);
  const calls = readFileSync(join(fixture.ovnfsRoot, "calls.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  expect(calls.filter(call => call.args.includes("rm")).map(call => call.args))
    .toEqual([["--json", "rm", "--force", "--sticky-snapshots", name]]);
}, 30000);

test("approved ovnfs removal waits through stale mount errors for ENOENT", () => {
  const name = "omp-stale-mount";
  const path = ovnfsCheckout(name);
  writeFileSync(join(path, "draft.txt"), "approved dirty work\n");
  const c = comparedCheckout(path);
  expect(c).toMatchObject({ automatic: false, state: "dirty" });
  const preload = join(fixture.dir, "stale-mount.ts");
  const probes = join(fixture.dir, "mount-probes.txt");
  writeFileSync(preload, `
import { mock } from "bun:test";
import * as fs from "node:fs";
const actual = fs.lstatSync;
let stale = 2;
mock.module("node:fs", () => ({
  ...fs, lstatSync(file, ...args) {
    try {
      return actual(file, ...args);
    } catch (error) {
      if (file === ${JSON.stringify(path)} && error.code === "ENOENT") {
        const code = stale-- > 0 ? "ESTALE" : "ENOENT";
        fs.appendFileSync(${JSON.stringify(probes)}, code + "\\n");
        if (code === "ESTALE") throw Object.assign(new Error("stale file handle"), { code });
      }
      throw error;
    }
  },
}));
`);
  const out = cleanWt(["remove", "--approve", path, `${path}=${c.fingerprint}`], {}, fixture.repo, ["--preload", preload]);
  expect(out.code).toBe(0);
  expect(out.json).toEqual({ removed: [{ path, method: "ovnfs rm" }], skipped: [], failed: [] });
  expect(readFileSync(probes, "utf8").split("\n").slice(0, 3)).toEqual(["ESTALE", "ESTALE", "ENOENT"]);
  const calls = readFileSync(join(fixture.ovnfsRoot, "calls.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  expect(calls.filter(call => call.args.includes("rm")).map(call => call.args))
    .toEqual([["--json", "rm", "--force", "--sticky-snapshots", name]]);
});

test("ovnfs inventory and removal use the configured executable despite a different PATH binary", () => {
  const path = ovnfsCheckout("omp-configured-123");
  const configured = join(fixture.dir, "configured-ovnfs");
  writeExecutable(configured, "bun", `await import(${JSON.stringify(FAKE_OVNFS)});`);
  writeExecutable(join(fixture.dir, "bin/ovnfs"), "bun", `console.log('{"checkouts":[]}');`);
  const env = { FAKE_OVNFS_PATH: configured };
  const c = inventory(env)[path];
  expect(c).toMatchObject({ kind: "ovnfs", verdict: "unused", automatic: true });
  const out = cleanWt(["remove", `${path}=${c.fingerprint}`], env);
  expect(out.code).toBe(0);
  expect(out.json).toEqual({ removed: [{ path, method: "ovnfs rm" }], skipped: [], failed: [] });
  expect(existsSync(path)).toBe(false);
  const calls = readFileSync(join(fixture.ovnfsRoot, "calls.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  expect(calls.find(call => call.args.includes("rm"))).toMatchObject({ cli: "configured-ovnfs" });
});

test("ovnfs origin follows archived sessions across repositories and retains missing sources", () => {
  const linked = linkedWorktree("source-worktree");
  const fromWorktree = ovnfsCheckout("omp-from-worktree", linked);
  const ancestor = ovnfsCheckout("omp-old-worker");
  const nested = ovnfsCheckout("omp-nested", ancestor);
  const oldPath = join(fixture.ovnfsRoot, "omp-removed-source");
  const parentFile = session("project-session", fixture.repo);
  session("old-worker", oldPath, `${parentFile.slice(fixture.sessions.length + 1, -6)}/worker.jsonl`);
  const fromRemoved = ovnfsCheckout("omp-from-removed", oldPath);
  rmSync(linked, { recursive: true });
  const other = join(fixture.dir, "other");
  mkdirSync(other);
  git(other, "init", "-q", "-b", "main");
  const foreign = ovnfsCheckout("omp-foreign", other);
  const inv = inventory();
  for (const path of [nested, fromRemoved, foreign]) expect(inv[path]).toMatchObject({ kind: "ovnfs", verdict: "unused", state: "clean" });
  expect(inv[ancestor].reasons.join(" ")).toContain("omp-nested");
  expect(inv[fromWorktree]).toMatchObject({ kind: "ovnfs", verdict: "uncertain", state: "not checked", fingerprint: "" });
  expect(inv[fromWorktree].reasons.join(" ")).toContain(linked);
});

test("ovnfs removal binds its checkout identity as well as work bytes", () => {
  const path = ovnfsCheckout("omp-original");
  const c = inventory()[path];
  const state = join(fixture.ovnfsRoot, "checkouts.json");
  const entries = JSON.parse(readFileSync(state, "utf8"));
  entries[0].name = "omp-replacement";
  writeFileSync(state, JSON.stringify(entries));
  const out = remove(`${path}=${c.fingerprint}`);
  expect(out.removed).toEqual([]);
  expect(out.skipped).toEqual([{ path, reason: "it changed since the inventory", code: "changed" }]);
  expect(existsSync(path)).toBe(true);
});

test("ovnfs guards protect live owners, private Git work, ignored files, stashes and unique commits despite an empty diff", async () => {
  const owned = ovnfsCheckout("omp-owned");
  session("ovnfs-live", owned);
  await holdLease("ovnfs-live");
  const dirty = ovnfsCheckout("omp-dirty");
  writeFileSync(join(dirty, "README.md"), "unstaged\n");
  writeFileSync(join(dirty, "staged.txt"), "staged\n");
  git(dirty, "add", "staged.txt");
  writeFileSync(join(dirty, "draft.txt"), "untracked\n");
  writeFileSync(join(dirty, ".env"), "unique ignored\n");
  const gitDir = git(dirty, "rev-parse", "--absolute-git-dir");
  writeFileSync(join(gitDir, "info", "exclude"), "private.txt\n");
  writeFileSync(join(dirty, "private.txt"), "unique excluded\n");
  const history = ovnfsCheckout("omp-history");
  writeFileSync(join(history, "only.txt"), "commit\n");
  git(history, "add", "only.txt");
  git(history, "commit", "-qm", "unique");
  const commit = git(history, "rev-parse", "HEAD");
  writeFileSync(join(history, "README.md"), "stash\n");
  git(history, "stash", "-q");
  const stash = git(history, "rev-parse", "stash@{0}");
  const diff = Bun.spawnSync(["bun", FAKE_OVNFS, "--json", "diff", "omp-dirty"], { env: { ...ENV, FAKE_OVNFS_ROOT: fixture.ovnfsRoot } });
  expect(JSON.parse(diff.stdout.toString())).toEqual({ changes: [] });
  const inv = inventory();
  expect(inv[owned]).toMatchObject({ verdict: "owned", state: "not checked" });
  expect(inv[dirty]).toMatchObject({ outcome: "contents deferred", verdict: "unused", state: "dirty", automatic: false, fingerprint: "", changes: {
    staged: ["staged.txt"], unstaged: ["README.md"], untracked: ["draft.txt"],
  } });
  expect(inv[history].unique_history).toEqual([{ ref: "refs/heads/main", sha: commit }, { ref: "stash@{0}", sha: stash }]);
  const investigated = comparedCheckout(dirty);
  expect(investigated.changes.ignored_unique).toEqual([".env", "private.txt"]);
  const blocked = remove(`${dirty}=${investigated.fingerprint}`, "--approve", history, `${history}=${inv[history].fingerprint}`);
  expect(blocked.removed).toEqual([]);
  expect(blocked.skipped.map((entry) => entry.path)).toEqual([dirty, history]);
  expect(existsSync(owned) && existsSync(dirty) && existsSync(history)).toBe(true);
  const approved = remove("--approve", dirty, `${dirty}=${investigated.fingerprint}`);
  expect(approved.removed).toEqual([{ path: dirty, method: "ovnfs rm" }]);
  expect(existsSync(gitDir)).toBe(false);
});

function ovnfsRemote(name: string) {
  git(fixture.repo, "config", `remote.ovnfs/${name}.url`, join(fixture.ovnfsRoot, `${name}.git-private`));
  git(fixture.repo, "config", `remote.ovnfs/${name}.fetch`, `+HEAD:refs/remotes/ovnfs/${name}/HEAD`);
}

test("a fetched ovnfs checkout remote never counts as a copy of a checkout's commits", () => {
  const fetched = ovnfsCheckout("omp-fetched");
  writeFileSync(join(fetched, "only.txt"), "commit\n");
  git(fetched, "add", "only.txt");
  git(fetched, "commit", "-qm", "unique");
  const commit = git(fetched, "rev-parse", "HEAD");
  const sibling = ovnfsCheckout("omp-sibling");
  git(sibling, "fetch", "-q", join(fixture.ovnfsRoot, "omp-fetched.git-private"), "HEAD");
  git(sibling, "reset", "-q", "--hard", "FETCH_HEAD");
  const kept = ovnfsCheckout("omp-kept");
  writeFileSync(join(kept, "kept.txt"), "kept\n");
  git(kept, "add", "kept.txt");
  git(kept, "commit", "-qm", "kept");
  for (const name of ["omp-fetched", "omp-sibling", "omp-kept"]) ovnfsRemote(name);
  git(fixture.repo, "fetch", "-q", "--all");
  git(fixture.repo, "branch", "kept", "refs/remotes/ovnfs/omp-kept/HEAD");
  const inv = inventory();
  expect(inv[fetched].unique_history).toEqual([{ ref: "refs/heads/main", sha: commit }]);
  expect(inv[sibling].unique_history).toEqual([{ ref: "refs/heads/main", sha: commit }]);
  expect(inv[kept].unique_history).toEqual([]);
  const out = remove("--approve", fetched, "--approve", sibling, `${fetched}=${inv[fetched].fingerprint}`, `${sibling}=${inv[sibling].fingerprint}`);
  expect(out.removed).toEqual([]);
  expect(existsSync(fetched) && existsSync(sibling)).toBe(true);
});

test("a detached linked worktree reachable only through an ovnfs tracking ref keeps its unique history", () => {
  const path = linkedWorktree("wt-ovnfs-only");
  git(path, "checkout", "-q", "--detach");
  writeFileSync(join(path, "spike.txt"), "spike\n");
  git(path, "add", "spike.txt");
  git(path, "commit", "-qm", "spike");
  const spike = git(path, "rev-parse", "HEAD");
  git(fixture.repo, "update-ref", "refs/remotes/ovnfs/omp-spike/HEAD", spike);
  expect(inventory()[path].unique_history).toEqual([{ ref: "HEAD", sha: spike }]);
});

test("an ovnfs checkout remote is never the source's remote default", () => {
  const { path } = integratedDraft();
  ovnfsCheckout("omp-beside");
  ovnfsRemote("omp-beside");
  const verified = { integration: { status: "verified", ref: "refs/heads/release" }, automatic: true };
  expect(comparedCheckout(path)).toMatchObject(verified);
  git(fixture.repo, "remote", "rename", "origin", "upstream");
  expect(comparedCheckout(path)).toMatchObject(verified);
  git(fixture.repo, "remote", "remove", "upstream");
  expect(comparedCheckout(path)).toMatchObject({ integration: { status: "unresolved", reason: "the source has no unambiguous remote" }, automatic: false });
});

test("ovnfs ownership and byte guards are refreshed before removal", () => {
  const owned = ovnfsCheckout("omp-late-owner");
  const changed = ovnfsCheckout("omp-late-edit");
  const inv = inventory();
  const owner = Bun.spawn(["sleep", "600"], { cwd: owned });
  fixture.holders.push(owner);
  writeFileSync(join(changed, "README.md"), "new bytes\n");
  const out = remove("--approve", changed, `${owned}=${inv[owned].fingerprint}`, `${changed}=${inv[changed].fingerprint}`);
  expect(out.removed).toEqual([]);
  expect(out.skipped[0]).toMatchObject({ path: owned });
  expect(out.skipped[0].reason).toContain("in use");
  expect(out.skipped[1]).toEqual({ path: changed, reason: "it changed since the inventory", code: "changed" });
  expect(readFileSync(join(changed, "README.md"), "utf8")).toBe("new bytes\n");
});

test("ovnfs reports missing checkout directories as uncertain instead of trusting the listing", () => {
  const path = ovnfsCheckout("omp-stale-listing");
  rmSync(path, { recursive: true });
  expect(inventory()[path]).toMatchObject({ kind: "ovnfs", verdict: "uncertain", state: "not checked" });
});

test("ovnfs unmerged contents remain protected even with approval and an empty diff", () => {
  const path = ovnfsCheckout("omp-unmerged");
  writeListedIgnoredTree(path);
  git(path, "checkout", "-qb", "side");
  writeFileSync(join(path, "README.md"), "side\n");
  git(path, "commit", "-qam", "side");
  git(path, "checkout", "-q", "main");
  writeFileSync(join(path, "README.md"), "main\n");
  git(path, "commit", "-qam", "main");
  Bun.spawnSync(["git", "merge", "side"], { cwd: path, env: ENV, stdout: "pipe", stderr: "pipe" });
  const c = inventory()[path];
  expect(c).toMatchObject({ outcome: "contents deferred", automatic: false, fingerprint: "", changes: { unmerged: ["README.md"] } });
  expect(remove("--approve", path, `${path}=${comparedCheckout(path).fingerprint}`).removed).toEqual([]);
  expect(existsSync(path)).toBe(true);
});

test.each(["linked", "task", "ovnfs"])("a %s source stays protected by every ovnfs dependent, including one added after inventory", (kind) => {
  const entry = kind === "task"
    ? taskSandbox("t-source", { pid: Bun.spawnSync(["true"]).pid, id: "source-task" })
    : kind === "ovnfs" ? ovnfsCheckout("omp-source") : linkedWorktree("wt-source");
  const path = kind === "task" ? join(entry, "m") : entry;
  writeListedIgnoredTree(path);
  const before = inventory()[path];
  expect(before.automatic).toBe(true);
  const source = kind === "task" ? join(path, "nested") : path;
  if (kind === "task") mkdirSync(source);
  const name = kind === "linked" ? "personal-dependent" : kind === "task" ? "verifier-dependent" : "omp-dependent";
  const dependent = ovnfsCheckout(name, source);
  const protectedRecord = inventory()[path];
  expect(protectedRecord.automatic).not.toBe(true);
  expect(protectedRecord.reasons.join(" ")).toContain(name);
  const out = remove("--approve", path, `${path}=${before.fingerprint}`);
  expect(out.removed).toEqual([]);
  expect(out.skipped).toHaveLength(1);
  expect(out.skipped[0].reason).toContain(name);
  expect(existsSync(path) && existsSync(dependent)).toBe(true);
  if (kind === "linked") {
    expect(git(fixture.repo, "worktree", "list", "--porcelain")).toContain(path);
    expect(git(fixture.repo, "branch", "--list", "wt/wt-source")).toContain("wt/wt-source");
  }
});

test("cyclic or missing origin evidence keeps native and ovnfs checkouts uncertain", () => {
  const first = linkedWorktree("wt-origin-first");
  writeListedIgnoredTree(first);
  const second = linkedWorktree("wt-origin-second");
  const before = inventory()[first];
  const mounted = ovnfsCheckout("omp-cycle-first");
  const nested = ovnfsCheckout("omp-cycle-second", mounted);
  const file = join(fixture.ovnfsRoot, "checkouts.json");
  const entries = JSON.parse(readFileSync(file, "utf8"));
  entries.find((entry: { path: string }) => entry.path === mounted).source = nested;
  writeFileSync(file, JSON.stringify(entries));
  const unknown = join(fixture.base, "pr-unknown");
  git(fixture.dir, "clone", "-q", fixture.repo, unknown);
  const env = { FAKE_OMP_LISTING: JSON.stringify([
    { path: first, parentRepo: second },
    { path: second, parentRepo: first },
    { path: unknown },
  ]) };
  const result = cleanWt(["inventory"], env, fixture.dir);
  expect(result.code).toBe(0);
  for (const path of [first, second, mounted, nested, unknown]) {
    const record = result.json.checkouts.find((record: Checkout) => record.path === path);
    expect(record).toMatchObject({ verdict: "uncertain", state: "not checked", fingerprint: "" });
    expect(record.automatic).not.toBe(true);
    expect(record.reasons.join(" ")).toContain("source");
  }
  const out = cleanWt(["remove", "--approve", first, `${first}=${before.fingerprint}`], env, fixture.dir);
  expect(out.code).toBe(0);
  expect(out.json.removed).toEqual([]);
  expect(out.json.skipped[0].reason).toContain("source");
  expect(existsSync(first) && existsSync(second) && existsSync(unknown)).toBe(true);
});

test.each([
  ["ovnfs", "session"],
  ["ovnfs", "alternates"],
  ["task", "session"],
  ["task", "alternates"],
])("a task from an %s source resolves its %s evidence to the established repository", (kind, evidence) => {
  const dead = Bun.spawnSync(["true"]).pid;
  const parent = kind === "ovnfs" ? ovnfsCheckout("omp-task-parent")
    : join(taskSandbox("t-parent", { pid: dead, id: "parent-task" }), "m");
  writeFileSync(join(parent, ".env"), "CHAIN=preserved-by-immediate-source\n");
  const entry = join(fixture.base, "t-chain-child");
  const path = join(entry, "m");
  mkdirSync(entry);
  writeFileSync(join(entry, ".omp-isolation-owner.json"), JSON.stringify({ pid: dead, id: "chain-child" }));
  git(fixture.dir, "clone", "-q", ...(evidence === "alternates" ? ["--shared"] : []), parent, path);
  writeFileSync(join(path, ".env"), "CHAIN=preserved-by-immediate-source\n");
  if (evidence === "session") {
    const file = session("chain-parent", parent);
    session("chain-child", path, `${file.slice(fixture.sessions.length + 1, -6)}/child.jsonl`);
  }
  const record = inventory()[path];
  expect(record).toMatchObject({ verdict: "unused", state: "clean", source_git_dir: join(fixture.repo, ".git"), unique_history: [], automatic: true });
  if (kind === "ovnfs") {
    const file = join(fixture.ovnfsRoot, "checkouts.json");
    const entries = JSON.parse(readFileSync(file, "utf8"));
    entries[0].source = join(fixture.dir, "missing-upstream-source");
    writeFileSync(file, JSON.stringify(entries));
  } else {
    writeFileSync(join(parent, ".git", "objects", "info", "alternates"), join(fixture.dir, "missing-upstream-source", "objects") + "\n");
  }
  const unresolved = inventory()[path];
  expect(unresolved).toMatchObject({ verdict: "uncertain", state: "not checked", fingerprint: "" });
  expect(unresolved.reasons.join(" ")).toContain("source");
  expect(existsSync(path)).toBe(true);
});

const ompListsOvnfs = (path: string, parentRepo?: string) => ({
  FAKE_OMP_LISTING: JSON.stringify([{ path, kind: "ovnfs", ...(parentRepo ? { parentRepo } : {}), branch: "wt/20261130-141022" }]),
});

test("inventory reports an omp-listed ovnfs checkout once, removal uses ovnfs rm, and verification confirms its absence", () => {
  const path = ovnfsCheckout("omp-listed-123");
  const unlisted = inventory()[path];
  const env = ompListsOvnfs(path, fixture.repo);
  const listed = cleanWt(["inventory"], env);
  expect(listed.stderr).toBe("");
  expect(listed.code).toBe(0);
  const records = listed.json.checkouts.filter((record: Checkout) => record.path === path);
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({ kind: "ovnfs", entry: path, verdict: unlisted.verdict, reasons: unlisted.reasons, state: "clean", automatic: true });

  const out = cleanWt(["remove", `${path}=${records[0].fingerprint}`], env);
  expect(out.json).toEqual({ removed: [{ path, method: "ovnfs rm" }], skipped: [], failed: [] });
  const verified = cleanWt(["inventory", "--verify", fixture.verificationInput(listed.json)], { FAKE_OMP_LISTING: "[]" });
  expect(verified.code).toBe(0);
  expect(verified.json.observations.find((observation: { path: string }) => observation.path === path))
    .toMatchObject({ omp_listed: false, ovnfs_listed: false, disk: "absent" });
});

test.each([
  ["a different parentRepo", "other-source"],
  ["no parentRepo", undefined],
])("an omp ovnfs entry with %s is protected once while the rest of the run continues", (_, parent) => {
  const path = ovnfsCheckout("omp-mismatch-123");
  const other = ovnfsCheckout("omp-bystander-456");
  const { fingerprint } = inventory()[path];
  const env = ompListsOvnfs(path, parent && join(fixture.dir, parent));
  if (parent) mkdirSync(join(fixture.dir, parent));
  const result = cleanWt(["inventory"], env);
  expect(result.code).toBe(0);
  const records = result.json.checkouts.filter((record: Checkout) => record.path === path);
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({ kind: "ovnfs", verdict: "uncertain", state: "not checked", fingerprint: "" });
  expect(records[0].reasons.join(" ")).toContain("omp lists ovnfs checkout");
  expect(result.json.checkouts.find((record: Checkout) => record.path === other)).toMatchObject({ verdict: "unused", state: "clean", automatic: true });

  const out = cleanWt(["remove", `${path}=${fingerprint}`], env);
  expect(out.json.removed).toEqual([]);
  expect(out.json.skipped).toEqual([{ path, reason: expect.stringContaining("omp lists ovnfs checkout") }]);
  expect(existsSync(path)).toBe(true);
});

test("verification keeps an omp ovnfs entry uncertain when its parentRepo stops matching ovnfs", () => {
  const path = ovnfsCheckout("omp-drift-123");
  const discovered = cleanWt(["inventory"], ompListsOvnfs(path, fixture.repo));
  expect(discovered.code).toBe(0);
  const other = join(fixture.dir, "other-source");
  mkdirSync(other);
  const verified = cleanWt(["inventory", "--verify", fixture.verificationInput(discovered.json)], ompListsOvnfs(path, other));
  expect(verified.code).toBe(0);
  const checkout = verified.json.checkouts.find((record: Checkout) => record.path === path);
  expect(checkout).toMatchObject({ verdict: "uncertain" });
  expect(checkout.reasons.join(" ")).toContain("omp lists ovnfs checkout");
});

test("removal skips an omp ovnfs entry that ovnfs stopped listing and still removes the rest of the batch", () => {
  const path = ovnfsCheckout("omp-dropped-123");
  const bystander = ovnfsCheckout("omp-bystander-456");
  const env = ompListsOvnfs(path, fixture.repo);
  const before = inventory();
  const file = join(fixture.ovnfsRoot, "checkouts.json");
  writeFileSync(file, JSON.stringify(JSON.parse(readFileSync(file, "utf8")).filter((entry: { path: string }) => entry.path !== path)));
  const out = cleanWt(["remove", `${path}=${before[path].fingerprint}`, `${bystander}=${before[bystander].fingerprint}`], env);
  expect(out.code).toBe(0);
  expect(out.json.removed).toEqual([{ path: bystander, method: "ovnfs rm" }]);
  expect(out.json.skipped).toEqual([{ path, reason: expect.stringContaining("omp lists ovnfs checkout") }]);
  expect(existsSync(path)).toBe(true);
});

test.each([
  ["omits it", {}],
  ["cannot be read", { FAKE_OVNFS_LIST_FAIL: "1" }],
])("an omp ovnfs entry is reported once and protected when the ovnfs listing %s", (_, ovnfsEnv) => {
  const path = join(fixture.dir, "checkouts-elsewhere", "wt-20261130-141022-8d205ec");
  git(fixture.dir, "clone", "-q", fixture.repo, path);
  const result = cleanWt(["inventory"], { ...ompListsOvnfs(path, fixture.repo), ...ovnfsEnv });
  expect(result.code).toBe(0);
  const records = result.json.checkouts.filter((record: Checkout) => record.path === path);
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({ kind: "ovnfs", verdict: "uncertain", fingerprint: "" });
  expect(records[0].reasons.join(" ")).toContain("omp lists ovnfs checkout");
});

test.each([
  ["an ovnfs checkout that omp also lists as native", "listed"],
  ["a task mount that omp also lists as ovnfs", "mount"],
])("inventory exits nonzero for %s", (_, shape) => {
  const path = shape === "listed" ? ovnfsCheckout("omp-both-123") : join(taskSandbox("t-both", { id: "task-both" }), "m");
  const env = { FAKE_OMP_LISTING: JSON.stringify([
    shape === "listed" ? { path, kind: "pr-checkout", parentRepo: fixture.repo } : { path: join(fixture.base, "t-both"), kind: "task-isolation" },
    { path, kind: "ovnfs", parentRepo: fixture.repo },
  ]) };
  const result = cleanWt(["inventory"], env);
  expect(result.code).not.toBe(0);
  expect(result.stderr).toContain(`cannot account for duplicate checkout path: ${path}`);
});

test.each([
  ["omits the path", {}],
  ["cannot be read", { FAKE_OVNFS_LIST_FAIL: "1" }],
])("conflicting omp kinds stop inventory when ovnfs %s", (_, ovnfsEnv) => {
  const path = linkedWorktree("wt-conflicting-kinds");
  const result = cleanWt(["inventory"], {
    FAKE_OMP_LISTING: JSON.stringify([
      { path, kind: "pr-checkout", parentRepo: fixture.repo },
      { path, kind: "ovnfs", parentRepo: fixture.repo },
    ]),
    ...ovnfsEnv,
  });
  expect(result.code).not.toBe(0);
  expect(result.stderr).toContain(`cannot account for duplicate checkout path: ${path}`);
});

test.each([
  ["omits the path", "native"],
  ["lists the path", "ovnfs"],
  ["stops listing the path", "vanished"],
  ["cannot be read", "unreadable"],
])("conflicting omp kinds do not abort a removal batch when ovnfs %s", (_, mode) => {
  const path = mode === "ovnfs" || mode === "vanished"
    ? ovnfsCheckout("omp-conflicting-kinds") : linkedWorktree("wt-conflicting-kinds");
  const other = linkedWorktree("wt-other");
  const before = inventory();
  if (mode === "vanished") writeFileSync(join(fixture.ovnfsRoot, "checkouts.json"), "[]");
  const env = {
    ...(mode === "unreadable" ? { FAKE_OVNFS_LIST_FAIL: "1" } : {}),
    FAKE_OMP_LISTING: JSON.stringify([
      { path, kind: "pr-checkout", parentRepo: fixture.repo },
      { path, kind: "ovnfs", parentRepo: fixture.repo },
      { path: other, kind: "pr-checkout", parentRepo: fixture.repo },
    ]),
  };
  const out = cleanWt(["remove", `${path}=${before[path].fingerprint}`, `${other}=${before[other].fingerprint}`], env);
  expect(out.code).toBe(0);
  expect(out.json).toEqual({
    removed: mode === "unreadable" ? [] : [{ path: other, method: "git worktree remove" }],
    skipped: [
      { path, reason: expect.stringContaining("as both native and ovnfs") },
      ...(mode === "unreadable" ? [{ path: other, reason: expect.stringContaining("fixture listing unavailable") }] : []),
    ],
    failed: [],
  });
  expect(existsSync(path)).toBe(true);
  expect(existsSync(other)).toBe(mode === "unreadable");

  const verification = cleanWt(["inventory", "--verify", fixture.verificationInput({ checkouts: Object.values(before) })], env);
  expect(verification.code).toBe(0);
  expect(verification.json.checkouts).toContainEqual({
    path, verdict: "uncertain", owners: [], reasons: [expect.stringContaining("as both native and ovnfs")],
  });
});

test("a task mount with conflicting kind claims keeps its wrapper without blocking removal", () => {
  const wrapper = taskSandbox("t-conflict", { pid: Bun.spawnSync(["true"]).pid, id: "conflict-task" });
  const path = join(wrapper, "m");
  const other = linkedWorktree("wt-other");
  const before = inventory();
  const env = {
    FAKE_OMP_LISTING: JSON.stringify([
      { path: wrapper, kind: "task-isolation" },
      { path, kind: "pr-checkout", parentRepo: fixture.repo },
      { path, kind: "ovnfs", parentRepo: fixture.repo },
      { path: other, kind: "pr-checkout", parentRepo: fixture.repo },
    ]),
  };
  const discovery = cleanWt(["inventory"], env);
  expect(discovery.code).not.toBe(0);
  expect(discovery.stderr).toContain(`cannot account for duplicate checkout path: ${path}`);

  const out = cleanWt(["remove", `${path}=${before[path].fingerprint}`, `${other}=${before[other].fingerprint}`], env);
  expect(out.code).toBe(0);
  expect(out.json).toEqual({
    removed: [{ path: other, method: "git worktree remove" }],
    skipped: [{ path, reason: expect.stringContaining("as both native and ovnfs") }],
    failed: [],
  });
  expect(existsSync(path)).toBe(true);
  expect(existsSync(other)).toBe(false);
});

test.each([
  ["ovnfs omits", false],
  ["ovnfs records another source for", true],
])("the omp parentRepo of an entry %s stays protected as an ovnfs source", (_, listedByOvnfs) => {
  const source = linkedWorktree("wt-omp-source");
  const path = listedByOvnfs ? ovnfsCheckout("omp-elsewhere-123") : join(fixture.dir, "checkouts-elsewhere", "wt-omp-dependent");
  if (!listedByOvnfs) git(fixture.dir, "clone", "-q", fixture.repo, path);
  const env = { FAKE_OMP_LISTING: JSON.stringify([
    { path: source, kind: "pr-checkout", parentRepo: fixture.repo },
    { path, kind: "ovnfs", parentRepo: source },
  ]) };
  const result = cleanWt(["inventory"], env);
  expect(result.code).toBe(0);
  const record = result.json.checkouts.find((checkout: Checkout) => checkout.path === source);
  expect(record).toMatchObject({ verdict: "uncertain", fingerprint: "" });
  expect(record.reasons.join(" ")).toContain(`source for ovnfs checkouts: ${path}`);
});

test("conflicting omp kinds still protect the claimed ovnfs source during removal", () => {
  const source = linkedWorktree("wt-omp-source");
  const path = linkedWorktree("wt-conflicting-kinds");
  const { fingerprint } = inventory()[source];
  const out = cleanWt(["remove", `${source}=${fingerprint}`], {
    FAKE_OMP_LISTING: JSON.stringify([
      { path: source, kind: "pr-checkout", parentRepo: fixture.repo },
      { path, kind: "pr-checkout", parentRepo: fixture.repo },
      { path, kind: "ovnfs", parentRepo: source },
    ]),
  });
  expect(out.code).toBe(0);
  expect(out.json).toEqual({
    removed: [],
    skipped: [{ path: source, reason: expect.stringContaining(`source for ovnfs checkouts: ${path}`) }],
    failed: [],
  });
  expect(existsSync(source)).toBe(true);
});
