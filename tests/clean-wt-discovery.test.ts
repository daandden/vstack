import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./support/fixture.ts";
import { cleanWtFixture, type Checkout } from "./support/clean-wt-fixture.ts";

const fixture = cleanWtFixture();
const { cleanWt, linkedWorktree, verificationInput, integratedDraft, ovnfsCheckout } = fixture;

test("the read-only pass refuses indirect input even when it names a valid inventory", () => {
  const file = join(fixture.dir, "inventory.json");
  writeFileSync(file, cleanWt(["inventory"]).stdout);
  const indirect = join(fixture.dir, "indirect.json");
  writeFileSync(indirect, JSON.stringify({ version: 2, inventory: { file, exit_code: 0 } }));
  const result = cleanWt(["inventory", "--verify", indirect]);
  expect(result.code).not.toBe(0);
  expect(result.stderr).toContain("expected a discovery checkouts array");
});

test("machine-wide inventory resolves two repositories equally from Git and non-Git directories", () => {
  const first = linkedWorktree("wt-first");
  const other = join(fixture.dir, "other");
  git(fixture.dir, "clone", "-q", fixture.repo, other);
  const second = join(fixture.base, "wt-second");
  git(other, "worktree", "add", "-q", "-b", "other-work", second);
  const child = ovnfsCheckout("omp-other", second);
  const nested = ovnfsCheckout("omp-other-nested", child);
  const unknown = ovnfsCheckout("omp-unknown", join(fixture.dir, "missing-source"));
  const standalone = join(fixture.base, "pr-copy");
  git(fixture.dir, "clone", "-q", fixture.repo, standalone);
  const env = { FAKE_OMP_LISTING: JSON.stringify([
    { path: first, parentRepo: fixture.repo },
    { path: second, parentRepo: other },
    { path: standalone, parentRepo: fixture.repo },
  ]) };
  const inventories = [fixture.repo, other, fixture.dir].map((cwd) => {
    const result = cleanWt(["inventory", "--progress"], env, cwd);
    expect(result.code).toBe(0);
    expect(result.json.evidence_gaps).toEqual([]);
    const records = result.json.checkouts as Checkout[];
    expect(records.map((record) => record.path).sort()).toEqual([first, second, standalone, child, nested, unknown].sort());
    expect(records.find((record) => record.path === standalone)).toMatchObject({ source_git_dir: join(fixture.repo, ".git"), automatic: true });
    expect(records.find((record) => record.path === child)).toMatchObject({ verdict: "uncertain" });
    expect(records.find((record) => record.path === nested)).toMatchObject({ source_git_dir: join(other, ".git"), automatic: true });
    expect(records.find((record) => record.path === second)?.reasons.join(" ")).toContain("omp-other");
    expect(records.find((record) => record.path === child)?.reasons.join(" ")).toContain("omp-other-nested");
    expect(records.find((record) => record.path === unknown)).toMatchObject({ verdict: "uncertain", state: "not checked" });
    expect(records.find((record) => record.path === unknown)?.reasons.join(" ")).toContain("missing-source");
    const progress = result.stderr.trim().split("\n").map((line) => JSON.parse(line));
    expect(progress.filter((event) => event.stage === "native listing")).toHaveLength(1);
    expect(progress.filter((event) => event.stage === "ovnfs listing")).toHaveLength(1);
    expect(progress.filter((event) => event.phase === "checkout" && event.stage === "ownership").map((event) => event.path).sort()).toEqual(records.map((record) => record.path).sort());
    expect(progress.filter(event => event.phase === "scan")).toEqual(
      Array.from({ length: 7 }, (_, done) => ({ phase: "scan", unit: "checkouts", done, total: 6 })),
    );
    expect(progress.findIndex(event => event.done === 1)).toBeLessThan(progress.findLastIndex(event => event.stage === "ownership"));
    return records;
  });
  expect(inventories[1]).toEqual(inventories[0]);
  expect(inventories[2]).toEqual(inventories[0]);
  const prepared = cleanWt(["inventory", "--prepare-source", join(fixture.repo, ".git"), "--prepare-source", join(other, ".git")], env, fixture.dir);
  expect(prepared.code).toBe(0);
  expect(prepared.json.source_facts.map((fact: { source_git_dir: string }) => fact.source_git_dir).sort()).toEqual([join(fixture.repo, ".git"), join(other, ".git")].sort());
  const candidate = inventories[0]!.find((record) => record.path === standalone)!;
  const removed = cleanWt(["remove", `${standalone}=${candidate.fingerprint}`], env, fixture.dir);
  expect(removed.code).toBe(0);
  expect(removed.json.removed).toEqual([{ path: standalone, method: "rm -r" }]);
  expect(existsSync(standalone)).toBe(false);
  expect(git(other, "worktree", "list", "--porcelain")).toContain(second);
});

test("opt-in progress reports scan work and the actual ownership blocker without changing JSON stdout", () => {
  const path = linkedWorktree("wt-progress");
  for (const root of [fixture.repo, path]) {
    mkdirSync(join(root, "local-cache"));
    writeFileSync(join(root, "local-cache", "same.bin"), Buffer.alloc(4096, 7));
  }
  const scanned = cleanWt(["inventory", "--progress"]);
  expect(scanned.code).toBe(0);
  expect(scanned.json.checkouts.find((c: Checkout) => c.path === path)).toMatchObject({ verdict: "unused", state: "clean" });
  const events = scanned.stderr.trim().split("\n").map(line => JSON.parse(line));
  expect(events).toContainEqual({ phase: "evidence", stage: "native listing" });
  expect(events).toContainEqual({ phase: "checkout", stage: "contents", path });
  const contents = events.find(event => event.phase === "contents" && event.stage === "complete" && event.path === path);
  expect(contents.files).toBeGreaterThan(0);
  expect(contents.bytes).toBeGreaterThanOrEqual(8192);
  const blocked = cleanWt(["inventory", "--progress"], { PI_SESSION_ID: undefined });
  expect(blocked.code).toBe(0);
  const blockedEvents = blocked.stderr.trim().split("\n").map(line => JSON.parse(line));
  expect(blockedEvents).toContainEqual({ phase: "evidence", stage: "complete", blockers: blocked.json.evidence_gaps });
  expect(blockedEvents.find(event => event.phase === "checkout" && event.stage === "protected" && event.path === path).blockers.join(" ")).toContain("start /skill:vstack-clean from an omp session");
  expect(blockedEvents.some(event => event.phase === "contents")).toBe(false);
});

test("large ignored trees keep fresh cleanup guards within a bounded content-read workload", () => {
  const { path } = integratedDraft();
  const survivor = linkedWorktree("wt-verify-survivor");
  const groups = 64;
  const filesPerGroup = 32;
  const fileCount = groups * filesPerGroup;
  const fileBytes = 1024;
  const writeTree = (root: string) => {
    const contents = Buffer.alloc(fileBytes);
    for (let group = 0; group < groups; group++) {
      const folder = join(root, "local-cache", `package-${group}`);
      mkdirSync(folder, { recursive: true });
      for (let file = 0; file < filesPerGroup; file++) {
        writeFileSync(join(folder, `${file}.bin`), contents.fill(group + file));
      }
      const disposable = join(folder, "build");
      mkdirSync(disposable);
      writeFileSync(join(disposable, "generated.bin"), "not compared");
    }
  };
  for (const root of [fixture.repo, path, survivor]) writeTree(root);
  const measured: Record<string, number | string>[] = [];
  const measure = (operation: string, args: string[], width?: string) => {
    const started = performance.now();
    const result = cleanWt([...args, "--progress"], { VSTACK_CLEAN_WT_READER_WIDTH: width });
    expect(result.code).toBe(0);
    const events = result.stderr.trim().split("\n").map(line => JSON.parse(line));
    const reads = events.filter(event => event.phase === "contents" && event.stage === "complete");
    const reader = events.find(event => event.phase === "reader" && event.stage === "complete");
    expect(reader).toMatchObject({
      files: reads.reduce((sum, event) => sum + event.files, 0),
      bytes: reads.reduce((sum, event) => sum + event.bytes, 0),
    });
    expect(reader.open_file_limit).toBe(reader.width);
    expect(reader.buffer_byte_limit).toBe(reader.width * 64 * 1024);
    expect(reader.peak_open_files).toBeLessThanOrEqual(reader.open_file_limit);
    expect(reader.peak_buffer_bytes).toBeLessThanOrEqual(reader.buffer_byte_limit);
    measured.push({ operation, inspections: reads.length, elapsed_ms: Math.round(performance.now() - started), ...reader });
    return result.json;
  };
  const serial = measure("discovery width 1", ["inventory"], "1");
  const discovered = measure("discovery default", ["inventory"]);
  expect(discovered).toEqual(serial);
  const record = discovered.checkouts.find((c: Checkout) => c.path === path);
  expect(record).toMatchObject({ outcome: "contents deferred", state: "dirty", automatic: false, fingerprint: "" });
  expect(discovered.checkouts.find((c: Checkout) => c.path === survivor)).toMatchObject({
    outcome: "inspected", state: "clean", automatic: true, fingerprint: expect.stringMatching(/^v1:discovery:[a-f0-9]{64}$/),
  });
  const ignoredReads = { files: 2 * fileCount, bytes: 2 * fileCount * fileBytes };
  expect(measured[0]).toMatchObject({ ...ignoredReads, width: 1, peak_open_files: 1, peak_buffer_bytes: 64 * 1024 });
  expect(measured[1]).toMatchObject(ignoredReads);
  expect(measured[1].width).toBeGreaterThan(1);
  expect(measured[1].peak_open_files).toBeGreaterThan(1);
  const prepared = measure("prepare source", ["inventory", "--prepare-source", record.source_git_dir]);
  const facts = join(fixture.dir, "large-tree-source.json");
  writeFileSync(facts, JSON.stringify(prepared));
  const investigated = measure("investigation", ["inventory", "--target", path, "--source-facts", facts]).checkouts[0];
  expect(investigated).toMatchObject({ state: "dirty", automatic: true, integration: { status: "verified" } });
  const investigation = measured.find(item => item.operation === "investigation")!;
  expect(investigation).toMatchObject({ files: ignoredReads.files + 1, bytes: ignoredReads.bytes + Buffer.byteLength("integrated\n") });
  const removed = measure("removal", ["remove", `${path}=${investigated.fingerprint}`]);
  expect(removed).toEqual({ removed: [{ path, method: "git worktree remove --force" }], skipped: [], failed: [] });
  expect(measured.find(item => item.operation === "removal")).toMatchObject({
    inspections: 1, files: investigation.files, bytes: investigation.bytes,
  });
  const survivingFile = join(survivor, "local-cache", "package-0", "0.bin");
  const records = verificationInput({ checkouts: [investigated, ...discovered.checkouts.filter((c: Checkout) => c.path !== path)] });
  const verified = measure("final verification", ["inventory", "--verify", records]);
  expect(verified.checkouts).toEqual([{ path: survivor, verdict: "unused", owners: [], reasons: [] }]);
  expect(verified.observations).toEqual(expect.arrayContaining([
    expect.objectContaining({ path, omp_listed: false, ovnfs_listed: false, disk: "absent", git_registered: false, branch_preserved: true }),
    expect.objectContaining({ path: survivor, omp_listed: true, disk: "present" }),
  ]));
  expect(measured.at(-1)).toMatchObject({ inspections: 0, files: 0, bytes: 0, peak_open_files: 0, peak_buffer_bytes: 0 });
  expect(existsSync(path)).toBe(false);
  expect(readFileSync(survivingFile)).toEqual(Buffer.alloc(fileBytes));
  console.log(JSON.stringify({ workload: { files_per_tree: fileCount, bytes_per_tree: fileCount * fileBytes }, measured }));
}, 30000);
