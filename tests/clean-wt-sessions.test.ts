import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { git } from "./support/fixture.ts";
import { cleanWtFixture, OWN } from "./support/clean-wt-fixture.ts";

const fixture = cleanWtFixture();
const { holdLease, session, cleanWt, inventory, linkedWorktree, taskSandbox, remove } = fixture;

test("a live session protects the extra workspace dirs it records, and a session that moved away is still linked", async () => {
  const extra = linkedWorktree("wt-extra");
  session("multi-session-1", fixture.repo, undefined, { additionalDirectories: [extra] });
  await holdLease("multi-session-1");
  const left = linkedWorktree("wt-left");
  // omp names a session dir after its cwd; this session moved from wt-left's dir back to the main checkout.
  const slug = `-tmp-${left.slice(realpathSync(tmpdir()).length + 1).replaceAll("/", "-")}`;
  const moved = session("moved-session-1", fixture.repo, undefined, { previousSessionFiles: [join(fixture.sessions, slug, "2026-10-20T00-00-00-000Z_moved-session-1.jsonl")] });
  const inv = inventory();
  expect(inv[extra]).toMatchObject({ verdict: "owned", owners: [{ type: "session", id: "multi-session-1" }] });
  expect(inv[left]).toMatchObject({ verdict: "unused", sessions: [], moved_sessions: [{ id: "moved-session-1", file: moved, live: false }] });
});

test("a task clone that copied the source repo's git dir is compared with the checkout its parent session ran in", () => {
  git(fixture.repo, "branch", "local-only");
  writeFileSync(join(fixture.repo, ".env"), "TOKEN=1\n");
  const dead = Bun.spawnSync(["true"]).pid;
  const sandbox = join(fixture.base, "t-copied");
  mkdirSync(sandbox);
  writeFileSync(join(sandbox, ".omp-isolation-owner.json"), JSON.stringify({ pid: dead, id: "Copy1" }));
  // A copy backend duplicates the source checkout, .git dir included, with no alternates back to it.
  expect(Bun.spawnSync(["cp", "-R", fixture.repo, join(sandbox, "m")]).exitCode).toBe(0);
  const parent = session("parent-session-1", fixture.repo, "-repo/2026-10-21T00-00-00-000Z_parent-session-1.jsonl");
  session("task-session-1", join(sandbox, "m"), `${parent.slice(fixture.sessions.length + 1, -".jsonl".length)}/Copy1.jsonl`);
  const c = inventory()[join(sandbox, "m")];
  expect(c).toMatchObject({ kind: "task-isolation", verdict: "unused", state: "clean", unique_history: [] });
});

test("a task clone whose parent session's directory was removed takes its source from alternates", () => {
  const dead = Bun.spawnSync(["true"]).pid;
  const sandbox = taskSandbox("t-orphaned", { pid: dead, id: "Orphan1" });
  const removed = join(fixture.dir, "removed-checkout");
  mkdirSync(removed);
  const parent = session("parent-session-2", removed, "-removed/2026-10-21T00-00-00-000Z_parent-session-2.jsonl");
  session("task-session-2", join(sandbox, "m"), `${parent.slice(fixture.sessions.length + 1, -".jsonl".length)}/Orphan1.jsonl`);
  rmSync(removed, { recursive: true });
  const c = inventory()[join(sandbox, "m")];
  expect(c).toMatchObject({ kind: "task-isolation", verdict: "unused", source_git_dir: join(fixture.repo, ".git") });
});

test("a base dir that does not exist yet is an empty inventory", () => {
  rmSync(fixture.base, { recursive: true });
  const r = cleanWt(["inventory"]);
  expect(r.code).toBe(0);
  expect(r.json.checkouts).toEqual([]);
});

test("only entries that omp lists are inventoried, and without omp's listing nothing is unused", () => {
  const listed = linkedWorktree("wt-listed");
  const hidden = linkedWorktree("wt-hidden");
  const inv = inventory({ FAKE_OMP_HIDE: "wt-hidden" });
  expect(Object.keys(inv)).toEqual([listed]);
  const r = cleanWt(["remove", `${hidden}=v1:discovery:${"0".repeat(64)}`], { FAKE_OMP_HIDE: "wt-hidden" });
  expect(r.json).toEqual({ removed: [], skipped: [{ path: hidden, reason: "it is no longer a checkout that omp lists for cleanup" }], failed: [] });
  expect(existsSync(hidden)).toBe(true);
  const failing = inventory({ FAKE_OMP_FAIL: "1" }, true);
  expect(failing[listed].verdict).toBe("uncertain");
  expect(failing[listed].reasons.join(" ")).toContain("omp worktree list");
});

test("a task sandbox with no owner marker is uncertain", () => {
  const sandbox = join(fixture.base, "t-unmarked");
  mkdirSync(sandbox);
  git(fixture.dir, "clone", "-q", "--shared", fixture.repo, join(sandbox, "m"));
  const c = inventory()[join(sandbox, "m")];
  expect(c.verdict).toBe("uncertain");
  expect(c.reasons.join(" ")).toContain(".omp-isolation-owner.json");
});

test.skipIf(process.platform === "linux")("an open session file protects its checkout without a reported lease, and an unreadable one protects every unowned checkout", async () => {
  const path = linkedWorktree("wt-a");
  const other = linkedWorktree("wt-b");
  const file = session("unleased-session-1", path);
  const process = Bun.spawn(["tail", "-f", file], { stdout: "pipe" });
  fixture.holders.push(process);
  await process.stdout.getReader().read();
  const inv = inventory();
  expect(inv[path]).toMatchObject({ verdict: "owned", owners: [{ type: "session", id: "unleased-session-1", pid: process.pid }] });
  expect(inv[other]).toMatchObject({ verdict: "unused", owners: [] });
  chmodSync(file, 0);
  try {
    const hidden = inventory({}, true)[other];
    expect(hidden).toMatchObject({ verdict: "uncertain", fingerprint: "" });
    expect(hidden.reasons.join(" ")).toContain(file);
  } finally {
    chmodSync(file, 0o600);
  }
  rmSync(file);
  expect(inventory()[other]).toMatchObject({ verdict: "unused", owners: [] });
});

test.skipIf(process.platform === "linux")("an open archive with a broken header protects every unowned checkout even when omp does not report its session", async () => {
  const path = linkedWorktree("wt-open-broken");
  const file = session("019abcde-1234-7abc-8def-000000000003", path, "-broken/2026-10-21T00-00-00-000Z_019abcde-1234-7abc-8def-000000000003.jsonl");
  writeFileSync(file, "{ broken json\n");
  const reader = Bun.spawn(["tail", "-f", file], { stdout: "pipe" });
  fixture.holders.push(reader);
  await reader.stdout.getReader().read();
  const c = inventory({}, true)[path];
  expect(c).toMatchObject({ verdict: "uncertain", outcome: "protected", fingerprint: "" });
  expect(c.reasons.join(" ")).toContain(file);
});

test("a broken child archive protects checkouts while its parent is live, and other JSONL files beside it do not", async () => {
  const path = linkedWorktree("wt-broken-child");
  const parent = "019abcde-1234-7abc-8def-000000000004";
  const stem = `-parent/2026-10-21T00-00-00-000Z_${parent}`;
  session(parent, fixture.repo, `${stem}.jsonl`);
  mkdirSync(join(fixture.sessions, stem));
  writeFileSync(join(fixture.sessions, stem, "changes.jsonl"), `${JSON.stringify({ path: "a.ts" })}\n`);
  await holdLease(parent);
  expect(inventory()[path]).toMatchObject({ verdict: "unused" });
  const child = join(fixture.sessions, stem, "Worker.jsonl");
  writeFileSync(child, "{ broken json\n");
  const c = inventory({}, true)[path];
  expect(c.verdict).toBe("uncertain");
  expect(c.reasons.join(" ")).toContain(child);
});

test("a live session known only by a compressed archive protects every unowned checkout", async () => {
  const id = "019abcde-1234-7abc-8def-000000000005";
  const path = linkedWorktree("wt-gzip");
  const file = session(id, path, `-gzip/2026-10-21T00-00-00-000Z_${id}.jsonl.gz`);
  writeFileSync(file, Bun.gzipSync(readFileSync(file)));
  expect(inventory()[path]).toMatchObject({ verdict: "unused" });
  await holdLease(id);
  expect(inventory({}, true)[path].reasons.join(" ")).toContain(id);
});

test("a live session in a custom session file owns the checkouts it names", async () => {
  const path = linkedWorktree("wt-custom-file");
  const file = join(fixture.dir, "elsewhere", "work");
  mkdirSync(dirname(file));
  writeFileSync(file, `${JSON.stringify({ type: "session", version: 3, id: "custom-session", cwd: path })}\n`);
  const registry = join(fixture.home, ".omp", "agent", "custom-session-files");
  mkdirSync(registry, { recursive: true });
  writeFileSync(join(registry, "marker"), file);
  writeFileSync(join(registry, "gone"), join(fixture.dir, "gone.jsonl"));
  expect(inventory()[path]).toMatchObject({ verdict: "unused" });
  await holdLease("custom-session");
  expect(inventory()[path]).toMatchObject({ verdict: "owned", owners: [{ type: "session", id: "custom-session", file }] });
});

test.each(["{ broken json\n", ""])("a live session whose archive header is %j protects every unowned checkout until its lease ends", async (content) => {
  const id = "019abcde-1234-7abc-8def-000000000002";
  const path = linkedWorktree("wt-broken-header");
  const file = session(id, path, `-broken/2026-10-21T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(file, content);
  expect(inventory()[path]).toMatchObject({ verdict: "unused", automatic: true });
  const holder = await holdLease(id);
  const c = inventory({}, true)[path];
  expect(c).toMatchObject({ verdict: "uncertain", outcome: "protected", fingerprint: "" });
  expect(c.reasons.join(" ")).toContain(id);
  holder.kill();
  await holder.exited;
  expect(inventory()[path]).toMatchObject({ verdict: "unused", automatic: true });
});

test.skipIf(process.platform === "linux")("a session that omp reports as live after its session file was deleted still protects every unowned checkout", async () => {
  const id = "019abcde-1234-7abc-8def-000000000001";
  const path = linkedWorktree("wt-deleted-session");
  const file = session(id, fixture.repo, `-deleted/2026-10-21T00-00-00-000Z_${id}.jsonl`);
  await holdLease(id, file);
  rmSync(file);
  const c = inventory({}, true)[path];
  expect(c).toMatchObject({ verdict: "uncertain", fingerprint: "" });
  expect(c.reasons.join(" ")).toContain(id);
});

test("an ignored link counts as preserved only when it resolves to the same target", () => {
  mkdirSync(join(fixture.repo, "local-cache", "pkg"), { recursive: true });
  writeFileSync(join(fixture.repo, "local-cache", "pkg", "cli.js"), "x\n");
  mkdirSync(join(fixture.repo, "local-cache", ".bin"));
  symlinkSync("../pkg/cli.js", join(fixture.repo, "local-cache", ".bin", "cli"));
  symlinkSync("../../repo-notes", join(fixture.repo, "local-cache", "notes"));
  const path = linkedWorktree("wt-links");
  mkdirSync(join(path, "local-cache", "pkg"), { recursive: true });
  writeFileSync(join(path, "local-cache", "pkg", "cli.js"), "x\n");
  mkdirSync(join(path, "local-cache", ".bin"));
  symlinkSync("../pkg/cli.js", join(path, "local-cache", ".bin", "cli"));
  // The same link text leaves each checkout, so it points at two different dirs.
  symlinkSync("../../repo-notes", join(path, "local-cache", "notes"));
  const c = inventory()[path];
  expect(c.changes.ignored_unique).toEqual(["local-cache/notes"]);
});

test.skipIf(process.platform === "linux")("a held lease's session file outside the session dirs is found through the process that holds it", async () => {
  const path = linkedWorktree("wt-elsewhere");
  const file = join(fixture.dir, "other-agent-dir", "sessions", "x", "2026-10-21T00-00-00-000Z_far-session-1.jsonl");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ type: "session", version: 3, id: "far-session-1", cwd: path })}\n`);
  await holdLease("far-session-1", file);
  expect(inventory()[path]).toMatchObject({ verdict: "owned", reasons: [], owners: [{ type: "session", id: "far-session-1", file }] });
});

test.skipIf(process.platform === "linux")("saved leased child headers are recovered beside an open external verifier session", async () => {
  const path = linkedWorktree("wt-saved-child");
  const unused = linkedWorktree("wt-unrelated");
  const external = join(fixture.dir, "verifier-run", "sessions");
  const parentFile = join(external, "verifier.jsonl");
  const childFile = join(external, "verifier", "saved-child.jsonl");
  mkdirSync(dirname(childFile), { recursive: true });
  writeFileSync(parentFile, `${JSON.stringify({ type: "session", version: 3, id: "external-verifier", cwd: fixture.repo })}\n`);
  writeFileSync(childFile, `${JSON.stringify({ type: "session", version: 3, id: "saved-child", cwd: path })}\n`);
  writeFileSync(join(external, "archived.jsonl"), `${JSON.stringify({ type: "session", version: 3, id: "archived-child", cwd: unused })}\n`);
  await holdLease("external-verifier", parentFile);
  await holdLease("saved-child");
  const inv = inventory();
  expect(inv[path]).toMatchObject({ verdict: "owned", state: "not checked", owners: [{ type: "session", id: "saved-child", file: childFile }] });
  expect(inv[unused]).toMatchObject({ verdict: "unused", state: "clean" });
});

test.skipIf(process.platform === "linux")("an external current-session header is recovered, while an unreadable header still protects checkouts", async () => {
  const path = linkedWorktree("wt-external-current");
  for (const holder of fixture.holders) holder.kill();
  await Promise.all(fixture.holders.map(holder => holder.exited));
  fixture.holders = [];
  rmSync(fixture.sessions, { recursive: true });
  mkdirSync(fixture.sessions);
  const file = join(fixture.dir, "external-current", "current.jsonl");
  mkdirSync(dirname(file));
  writeFileSync(file, `${JSON.stringify({ type: "session", version: 3, id: OWN, cwd: path })}\n`);
  await holdLease(OWN, file);
  expect(inventory()[path]).toMatchObject({ verdict: "owned", state: "not checked", owners: [{ type: "session", id: OWN, file }] });
  chmodSync(file, 0);
  try {
    const protectedCheckout = inventory({}, true)[path];
    expect(protectedCheckout).toMatchObject({ verdict: "uncertain", state: "not checked", fingerprint: "" });
    expect(protectedCheckout.reasons.join(" ")).toContain("--sessions");
  } finally {
    chmodSync(file, 0o600);
  }
});

test("a sandbox with both an m and a merged checkout is uncertain, so removing one never deletes the other", () => {
  const dead = Bun.spawnSync(["true"]).pid;
  const sandbox = taskSandbox("t-two", { pid: dead, id: "Two1" });
  const m = join(sandbox, "m");
  const merged = join(sandbox, "merged");
  git(fixture.dir, "clone", "-q", "--shared", fixture.repo, merged);
  git(merged, "checkout", "-q", "-b", "task/only-here");
  git(merged, "commit", "-q", "--allow-empty", "-m", "only in merged");
  const inv = inventory();
  for (const path of [m, merged]) {
    expect(inv[path].verdict).toBe("uncertain");
    expect(inv[path].reasons.join(" ")).toContain("both m and merged");
  }
  const r = remove(`${m}=v1:discovery:${"0".repeat(64)}`);
  expect(r.removed).toEqual([]);
  expect(existsSync(merged)).toBe(true);
});

test("uncertain ownership leaves contents uninspected, just like a live owner", () => {
  const path = linkedWorktree("wt-uncertain");
  writeFileSync(join(path, "private-draft.txt"), "not inspected\n");
  const c = inventory({ PI_SESSION_ID: undefined }, true)[path];
  expect(c).toMatchObject({ verdict: "uncertain", state: "not checked", changes: {}, fingerprint: "" });
});

test("remove inspects only requested targets even when an unrelated checkout cannot be read", () => {
  const path = linkedWorktree("wt-target");
  const c = inventory()[path];
  const unrelated = linkedWorktree("wt-unrelated");
  const privateFiles = join(unrelated, ".git");
  chmodSync(privateFiles, 0);
  try {
    const r = cleanWt(["remove", `${path}=${c.fingerprint}`]);
    expect(r.code).toBe(0);
    expect(r.json.removed.map((c: { path: string }) => c.path)).toEqual([path]);
    expect(existsSync(unrelated)).toBe(true);
  } finally {
    chmodSync(privateFiles, 0o700);
  }
});
