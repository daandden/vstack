import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeExecutable } from "./support/executable.ts";
import { git } from "./support/fixture.ts";
import { cleanWtFixture, type Checkout, FAKE_OVNFS, writeListedIgnoredTree, OWN } from "./support/clean-wt-fixture.ts";

const fixture = cleanWtFixture();
const { holdLease, session, cleanWt, inventory, linkedWorktree, verificationInput, taskSandbox, ovnfsCheckout } = fixture;

test("content-free commands ignore an invalid reader width", () => {
  const path = linkedWorktree("wt-reader");
  mkdirSync(join(path, "local-cache"));
  writeFileSync(join(path, "local-cache", "draft"), "read me\n");
  const discovered = cleanWt(["inventory"]);
  expect(discovered.code).toBe(0);
  const records = verificationInput(discovered.json);
  git(fixture.repo, "remote", "add", "origin", fixture.repo);
  const invalidWidth = { VSTACK_CLEAN_WT_READER_WIDTH: "not-a-width" };

  const verified = cleanWt(["inventory", "--verify", records, "--progress"], invalidWidth);
  expect(verified.code).toBe(0);
  expect(verified.json.observations).toEqual([expect.objectContaining({ path, disk: "present", instance: "same" })]);
  expect(verified.stderr.trim().split("\n").map((line) => JSON.parse(line))).toContainEqual(
    expect.objectContaining({ phase: "reader", files: 0, bytes: 0 }),
  );
  const prepared = cleanWt(["inventory", "--prepare-source", join(fixture.repo, ".git")], invalidWidth);
  expect(prepared.code).toBe(0);
  expect(prepared.json.source_facts).toEqual([expect.objectContaining({ source_git_dir: join(fixture.repo, ".git"), ref: "refs/heads/main" })]);
  const reading = cleanWt(["inventory"], invalidWidth);
  expect(reading.code).toBe(2);
  expect(reading.stderr).toContain("VSTACK_CLEAN_WT_READER_WIDTH must be an integer");
});

test("verification checks the full branch ref when a tag has the same name", () => {
  const branch = "draft";
  const path = linkedWorktree("wt-branch-tag-collision", branch);
  git(fixture.repo, "tag", branch);
  const discovered = cleanWt(["inventory"]);
  expect(discovered.code).toBe(0);
  const records = verificationInput(discovered.json);
  const [target] = discovered.json.checkouts;
  const removed = cleanWt(["remove", `${path}=${target.fingerprint}`]);
  expect(removed.json.removed).toEqual([{ path, method: "git worktree remove" }]);

  const verify = () => {
    const result = cleanWt(["inventory", "--verify", records]);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.json.observations).toEqual([expect.objectContaining({
      path, omp_listed: false, ovnfs_listed: false, disk: "absent", git_registered: false,
    })]);
    return result.json.observations[0].branch_preserved;
  };
  expect(verify()).toBe(true);
  expect(target.branch).toBe(branch);
  git(fixture.repo, "branch", "-D", branch);
  expect(git(fixture.repo, "tag", "--list", branch).trim()).toBe(branch);
  expect(verify()).toBe(false);
});

test("verification accepts original checkouts with later branch evidence instead of summary records", () => {
  const path = linkedWorktree("wt-verified");
  const [target] = cleanWt(["inventory"]).json.checkouts;
  const { branch, branch_ref, git_common_dir, ...original } = target;
  const records = verificationInput({ checkouts: [original] }, [{ path, status: "complete", checkout: target }]);
  const list = join(fixture.dir, "targets.json");
  writeFileSync(list, JSON.stringify([{ ...original, branch, branch_ref, git_common_dir }]));
  expect(fixture.remove(`${path}=${target.fingerprint}`).removed).toEqual([{ path, method: "git worktree remove" }]);
  const summary = cleanWt(["inventory", "--verify", records]);
  expect(summary.json.observations).toEqual([expect.objectContaining({
    path, disk: "absent", git_registered: false, branch_preserved: true,
  })]);
  const plain = cleanWt(["inventory", "--verify", list]);
  expect(plain.code).toBe(0);
  expect(plain.stderr).toBe("");
  expect(plain.json).toEqual(summary.json);
  writeFileSync(list, JSON.stringify([target, target]));
  expect(cleanWt(["inventory", "--verify", list]).code).toBe(2);
});

test("verification distinguishes a replacement between discovery and verification", () => {
  const path = linkedWorktree("wt-recreated");
  const unconfirmed = linkedWorktree("wt-no-discovery-identity");
  const stable = linkedWorktree("wt-unchanged");
  const discovered = cleanWt(["inventory"]);
  expect(discovered.code).toBe(0);
  delete discovered.json.checkouts.find((c: Checkout) => c.path === unconfirmed).instance_id;
  const records = verificationInput(discovered.json);
  git(fixture.repo, "worktree", "remove", path);
  git(fixture.repo, "worktree", "add", "-q", path, "wt/wt-recreated");

  const result = cleanWt(["inventory", "--verify", records]);
  expect(result.stderr).toBe("");
  expect(result.code).toBe(0);
  expect(result.json.observations).toEqual([
    expect.objectContaining({ path: unconfirmed, disk: "present", omp_listed: true, instance: "unknown" }),
    expect.objectContaining({ path, disk: "present", omp_listed: true, git_registered: true, instance: "replaced" }),
    expect.objectContaining({ path: stable, disk: "present", omp_listed: true, instance: "same" }),
  ]);
});

test("verification reports live owners separately from missing ownership proof and cannot authorize removal", async () => {
  const owned = linkedWorktree("wt-gained-owner");
  const uncertain = linkedWorktree("wt-unknown-owner");
  const records = verificationInput(cleanWt(["inventory"]).json);
  session("new-owner", owned);
  await holdLease("new-owner");

  const verified = cleanWt(["inventory", "--verify", records, "--progress"], { PI_SESSION_ID: undefined });
  expect(verified.code).toBe(0);
  expect(verified.json.evidence_gaps).toEqual([]);
  expect(verified.json.ownership_gaps).toEqual([expect.stringContaining("PI_SESSION_ID")]);
  expect(verified.json.checkouts).toEqual([
    { path: owned, verdict: "owned", owners: [expect.objectContaining({ type: "session", id: "new-owner" })], reasons: [] },
    { path: uncertain, verdict: "uncertain", owners: [], reasons: verified.json.ownership_gaps },
  ]);
  expect(verified.stdout).not.toContain('"fingerprint"');
  const rejected = cleanWt(["remove", `${owned}=${verified.json.checkouts[0].fingerprint ?? ""}`]);
  expect(rejected.code).toBe(2);
  expect(rejected.stdout).toBe("");
  expect(rejected.stderr).toContain("is not <path>=<fingerprint>");
  expect(existsSync(owned)).toBe(true);
  expect(existsSync(uncertain)).toBe(true);
  const events = verified.stderr.trim().split("\n").map((line) => JSON.parse(line));
  expect(events.filter((event) => event.phase === "contents")).toEqual([]);
  expect(events).toContainEqual({ phase: "verification", stage: "complete", files: 0, bytes: 0 });
});

test("verification uses ovnfs run-record gaps without treating unknown origins as ownership gaps", () => {
  const invalid = ovnfsCheckout("omp-invalid-run");
  const valid = ovnfsCheckout("omp-valid-run");
  const records = verificationInput(cleanWt(["inventory"]).json);
  const wrapper = join(fixture.base, "t-invalid");
  mkdirSync(wrapper);
  const record = join(wrapper, ".omp-ovnfs-checkout.json");
  writeFileSync(record, JSON.stringify({ checkout: "omp-invalid-run" }));

  const result = cleanWt(["inventory", "--verify", records]);
  expect(result.stderr).toBe("");
  expect(result.code).toBe(0);
  expect(result.json.checkouts).toEqual([
    { path: invalid, verdict: "uncertain", owners: [], reasons: [`invalid ovnfs run record: ${record}`] },
    { path: valid, verdict: "unused", owners: [], reasons: [] },
  ]);
});

test("verification reports disk changes and native listing disagreement without collapsing the facts", () => {
  const vanished = linkedWorktree("wt-vanished");
  const unlisted = linkedWorktree("wt-unlisted");
  const absentAfterStart = linkedWorktree("wt-absent-after-start");
  const records = verificationInput(cleanWt(["inventory"]).json);
  writeExecutable(join(fixture.dir, "bin", "ovnfs"), "sh", `
if [ "$1 $2" = "--json ls" ]; then
  "$FAKE_GIT" -C "$FAKE_OMP_PARENT" worktree remove ${JSON.stringify(vanished)}
  "$FAKE_GIT" -C "$FAKE_OMP_PARENT" worktree remove ${JSON.stringify(absentAfterStart)}
fi
exec bun ${JSON.stringify(FAKE_OVNFS)} "$@"
`);
  const result = cleanWt(["inventory", "--verify", records], { FAKE_OMP_HIDE: "wt-unlisted,wt-absent-after-start" });
  expect(result.code).toBe(0);
  expect(result.stderr).toBe("");
  expect(result.json.observations).toEqual([
    expect.objectContaining({ path: absentAfterStart, omp_listed: false, disk: "absent", disk_changed: true, git_registered: false, branch_preserved: true }),
    expect.objectContaining({ path: unlisted, omp_listed: false, disk: "present", git_registered: true }),
    expect.objectContaining({ path: vanished, omp_listed: true, disk: "absent", disk_changed: true, git_registered: false }),
  ]);
  expect(existsSync(vanished)).toBe(false);
  expect(existsSync(absentAfterStart)).toBe(false);
  expect(existsSync(unlisted)).toBe(true);
});

test("a held session lease protects its checkout, and a session whose lease is free does not", async () => {
  const idle = linkedWorktree("wt-idle");
  writeListedIgnoredTree(idle);
  const old = linkedWorktree("wt-old");
  session("idle-session-01", idle);
  await holdLease("idle-session-01");
  const oldFile = session("old-session-01", old);
  const inv = inventory();
  expect(inv[idle]).toMatchObject({ verdict: "owned", owners: [{ type: "session", id: "idle-session-01" }] });
  expect(inv[old]).toMatchObject({ verdict: "unused", owners: [], sessions: [{ id: "old-session-01", file: oldFile, live: false }] });
});

test("without proof that lease detection works, an unowned checkout is uncertain, never unused", async () => {
  const path = linkedWorktree("wt-a");
  const noId = inventory({ PI_SESSION_ID: undefined }, true)[path];
  expect(noId.verdict).toBe("uncertain");
  expect(noId.reasons.join(" ")).toContain("PI_SESSION_ID");
  for (const h of fixture.holders) h.kill();
  await Promise.all(fixture.holders.map((h) => h.exited));
  const withoutOwnLease = inventory({}, true)[path];
  expect(withoutOwnLease.verdict).toBe("uncertain");
  expect(withoutOwnLease.reasons.join(" ")).toContain(OWN);
});

/** A process's start token as omp records it: /proc stat field 22 on Linux, `ps -o lstart` elsewhere. */
function startToken(pid: number): string {
  if (process.platform === "linux") {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
  }
  return Bun.spawnSync(["ps", "-o", "lstart=", "-p", String(pid)]).stdout.toString().trim();
}

test("a task sandbox is owned only while its marker's pid runs with the recorded start token", () => {
  const sleeper = Bun.spawn(["sleep", "600"]);
  fixture.holders.push(sleeper);
  const token = startToken(sleeper.pid);
  const dead = Bun.spawnSync(["true"]).pid;
  const live = taskSandbox("t-live", { pid: sleeper.pid, id: "Live1", startToken: token });
  const recycled = taskSandbox("t-recycled", { pid: sleeper.pid, id: "Recycled1", startToken: `${token} (an earlier process)` });
  const gone = taskSandbox("t-gone", { pid: dead, id: "Gone1", startToken: "Thu Jan  1 00:00:00 1970" });
  const broken = taskSandbox("t-broken", "{not json");
  const inv = inventory();
  expect(inv[join(live, "m")]).toMatchObject({ entry: live, kind: "task-isolation", verdict: "owned", owners: [{ type: "task", id: "Live1", pid: sleeper.pid }] });
  expect(inv[join(recycled, "m")]).toMatchObject({ entry: recycled, verdict: "unused", owners: [] });
  expect(inv[join(gone, "m")]).toMatchObject({ entry: gone, verdict: "unused", owners: [] });
  expect(inv[join(broken, "m")].verdict).toBe("uncertain");
  expect(inv[join(broken, "m")].reasons.join(" ")).toContain(".omp-isolation-owner.json");
});

test("a running process whose working directory is inside a checkout protects it", () => {
  const path = linkedWorktree("wt-shell");
  mkdirSync(join(path, "sub"));
  const shell = Bun.spawn(["sleep", "600"], { cwd: join(path, "sub") });
  fixture.holders.push(shell);
  expect(inventory()[path]).toMatchObject({ verdict: "owned", owners: [{ type: "process", pid: shell.pid }] });
});

test.skipIf(process.platform === "linux" || process.platform === "win32")("one native ownership scan protects both lease and cwd owners without treating open files as cwd owners", async () => {
  const leased = linkedWorktree("wt-leased");
  const active = linkedWorktree("wt-active");
  const inactive = linkedWorktree("wt-inactive");
  for (const holder of fixture.holders) holder.kill();
  await Promise.all(fixture.holders.map(holder => holder.exited));
  fixture.holders = [];
  fixture.owners = join(inactive, "leases");
  mkdirSync(fixture.owners);
  await holdLease(OWN);
  session("leased-session", leased);
  await holdLease("leased-session", join(inactive, "README.md"));
  const shell = Bun.spawn(["sleep", "600"], { cwd: active });
  fixture.holders.push(shell);
  const lsof = Bun.which("lsof")!;
  const calls = join(fixture.dir, "lsof-calls.jsonl");
  writeExecutable(join(fixture.dir, "bin", "lsof"), "bun", `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(calls)}, JSON.stringify(process.argv.slice(2)) + "\\n");
const result = Bun.spawnSync([${JSON.stringify(lsof)}, ...process.argv.slice(2)], { stdout: "inherit", stderr: "inherit" });
process.exit(result.exitCode);`);
  const inv = inventory();
  expect(inv[leased]).toMatchObject({ verdict: "owned", owners: [{ type: "session", id: "leased-session" }] });
  expect(inv[active]).toMatchObject({ verdict: "owned", owners: [{ type: "process", pid: shell.pid }] });
  expect(inv[inactive]).toMatchObject({ verdict: "unused", owners: [] });
  expect(readFileSync(calls, "utf8").trim().split("\n")).toHaveLength(1);
});
