import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { git } from "./support/fixture.ts";
import { cleanWtFixture, type Checkout } from "./support/clean-wt-fixture.ts";

const fixture = cleanWtFixture();
const { cleanWt, inventory, linkedWorktree, taskSandbox } = fixture;
const DAY = 86_400_000;

function write(root: string, rel: string, text: string | Buffer) {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
}

function commit(repo: string, files: Record<string, string>, message: string) {
  for (const [rel, text] of Object.entries(files)) write(repo, rel, text);
  git(repo, "add", ...Object.keys(files));
  git(repo, "commit", "-q", "-m", message);
  return git(repo, "rev-parse", "HEAD");
}

function compare(path: string, source: string): Checkout {
  const r = cleanWt(["inventory", "--target", path, "--source", `${path}=${source}`]);
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  expect(r.json.evidence_gaps).toEqual([]);
  return r.json.checkouts[0];
}

function partlyDeleted(name: string, marker: unknown = { pid: Bun.spawnSync(["true"]).pid, id: name }) {
  const entry = taskSandbox(name, marker);
  rmSync(join(entry, "m", ".git"), { recursive: true });
  return { entry, path: join(entry, "m") };
}

test("plain inventory reports a task copy without .git as partly deleted, with its size and owner marker age", () => {
  const { entry, path } = partlyDeleted("t-partly");
  writeFileSync(join(path, "payload.bin"), Buffer.alloc(2 * 1024 * 1024, 7));
  const modified = new Date(Math.floor((Date.now() - 34 * DAY - 3_600_000) / 1000) * 1000);
  utimesSync(join(entry, ".omp-isolation-owner.json"), modified, modified);

  const c = inventory()[path];

  expect(c).toMatchObject({
    entry, kind: "task-isolation", outcome: "partly deleted", verdict: "uncertain", owners: [],
    state: "not checked", fingerprint: "", automatic: false,
  });
  expect(c.failure).toBeUndefined();
  expect(c.reasons).toEqual([expect.stringContaining("cannot establish source repository")]);
  expect(c.partly_deleted?.size_bytes).toBeGreaterThanOrEqual(2 * 1024 * 1024);
  expect(c.partly_deleted?.owner_marker).toEqual({ modified: modified.toISOString(), age_days: 34 });
});

test("a live task still owns a partly deleted copy", () => {
  const sleeper = Bun.spawn(["sleep", "600"]);
  fixture.holders.push(sleeper);
  const { entry, path } = partlyDeleted("t-partly-live", { pid: sleeper.pid, id: "Live1" });

  expect(inventory()[path]).toMatchObject({
    entry, outcome: "partly deleted", verdict: "owned", owners: [{ type: "task", id: "Live1", pid: sleeper.pid }], fingerprint: "",
  });
});

test("a Finder .DS_Store beside the mount protects only a normal task copy", () => {
  const partly = partlyDeleted("t-partly-finder");
  writeFileSync(join(partly.entry, ".DS_Store"), "finder\n");
  const normal = taskSandbox("t-normal-finder", { pid: Bun.spawnSync(["true"]).pid });
  writeFileSync(join(normal, ".DS_Store"), "finder\n");
  const other = partlyDeleted("t-partly-notes");
  writeFileSync(join(other.entry, ".DS_Store"), "finder\n");
  mkdirSync(join(other.entry, "notes"));

  const inv = inventory();

  expect(inv[partly.path].reasons.join(" ")).not.toContain("unverified files outside its checkout");
  expect(inv[join(normal, "m")].reasons).toEqual([expect.stringContaining("unverified files outside its checkout (.DS_Store)")]);
  expect(inv[other.path].reasons).toContainEqual(expect.stringContaining("unverified files outside its checkout (notes)"));
});

test("targeted inventory with a source counts only path-and-blob or byte matches as preserved", () => {
  commit(fixture.repo, { "src/a.txt": "first version\n", "src/b.txt": "shipped\n" }, "add sources");
  commit(fixture.repo, { "src/a.txt": "second version\n" }, "rewrite a");
  git(fixture.repo, "checkout", "-q", "-b", "scratch");
  const ovnfsOnly = commit(fixture.repo, { "src/c.txt": "kept only by an ovnfs ref\n" }, "ovnfs work");
  git(fixture.repo, "checkout", "-q", "main");
  git(fixture.repo, "update-ref", "refs/remotes/ovnfs/omp-scratch", ovnfsOnly);
  git(fixture.repo, "branch", "-q", "-D", "scratch");
  write(fixture.repo, ".env", "TOKEN=1\n");
  const { path } = partlyDeleted("t-compare");
  write(path, "src/a.txt", "first version\n");
  write(path, "src/b.txt", "local edit\n");
  write(path, "src/c.txt", "kept only by an ovnfs ref\n");
  write(path, ".env", "TOKEN=1\n");
  write(path, "local-cache/draft", "unsaved notes\n");
  write(path, "node_modules/local-fix.js", "hand patch\n");
  write(path, "pkg/node_modules/dep/index.js", "generated\n");

  const c = compare(path, fixture.repo);

  expect(c).toMatchObject({
    outcome: "partly deleted", verdict: "unused", reasons: [], state: "dirty", automatic: false,
    source_git_dir: realpathSync(join(fixture.repo, ".git")),
    changes: { unmatched: ["src/b.txt", "src/c.txt"], ignored_unique: ["local-cache/draft"] },
  });
  expect(Object.keys(c.changes).sort()).toEqual(["ignored_unique", "unmatched"]);
  expect(c.fingerprint).toMatch(/^v1:targeted:[0-9a-f]{64}$/);
  expect(c.partly_deleted?.unverified_ignored).toEqual([
    { path: "node_modules", files: 1, bytes: "hand patch\n".length },
    { path: "pkg/node_modules", files: 1, bytes: "generated\n".length },
  ]);
});

test("an unrelated source cannot make remaining files count as preserved", () => {
  const other = realpathSync(mkdtempSync(join(tmpdir(), "clean-wt-unrelated-")));
  try {
    git(other, "init", "-q", "-b", "main");
    commit(other, { ".gitignore": "node_modules/\n", "notes.md": "unrelated\n" }, "unrelated");
    const { path } = partlyDeleted("t-unrelated");
    write(path, "node_modules/local-fix.js", "hand patch\n");

    const c = compare(path, other);

    expect(c).toMatchObject({ outcome: "partly deleted", state: "dirty", automatic: false, changes: { unmatched: [".gitignore", "README.md"] } });
    expect(c.partly_deleted?.unverified_ignored).toEqual([{ path: "node_modules", files: 1, bytes: "hand patch\n".length }]);
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
});

test("targeted inventory without any source keeps a partly deleted copy protected", () => {
  const { path } = partlyDeleted("t-no-source");
  const facts = join(fixture.dir, "source-facts.json");
  writeFileSync(facts, JSON.stringify({ source_facts: [] }));

  const r = cleanWt(["inventory", "--target", path, "--source-facts", facts]);

  expect(r.code).toBe(0);
  expect(r.json.checkouts[0]).toMatchObject({ outcome: "partly deleted", verdict: "uncertain", state: "not checked", fingerprint: "" });
  expect(r.json.checkouts[0].reasons).toEqual([expect.stringContaining("cannot establish source repository")]);
});

test("--source is refused before inspection for any checkout that is not a partly deleted task copy", () => {
  const path = linkedWorktree("wt-has-git");

  const r = cleanWt(["inventory", "--target", path, "--source", `${path}=${fixture.repo}`]);

  expect(r.code).toBe(2);
  expect(r.stdout).toBe("");
  expect(r.stderr).toContain("--source applies only to a partly deleted task copy");
});

function remove(...args: string[]) {
  const r = cleanWt(["remove", ...args]);
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  return r.json as { removed: { path: string; method: string }[]; skipped: { path: string; reason: string; code?: string }[]; failed: { path: string; error: string }[] };
}

test("removal of a partly deleted copy needs --approve and its source, and deletes the wrapper", () => {
  const { entry, path } = partlyDeleted("t-remove");
  write(path, "notes/todo.md", "unshipped\n");
  const { fingerprint } = compare(path, fixture.repo);
  const source = `${path}=${fixture.repo}`;

  expect(remove("--source", source, `${path}=${fingerprint}`)).toEqual({
    removed: [], skipped: [{ path, reason: "it holds dirty work, and removing it needs --approve" }], failed: [],
  });
  const removed = remove("--approve", path, "--source", source, `${path}=${fingerprint}`);

  expect(removed).toEqual({ removed: [{ path, method: `rm -r ${entry}` }], skipped: [], failed: [] });
  expect(existsSync(entry)).toBe(false);
});

test.each([
  ["a changed remaining file", (path: string) => write(path, "notes/todo.md", "edited later\n")],
  ["a new unverified ignored file", (path: string) => write(path, "node_modules/late.js", "x\n")],
  ["a resized unverified ignored file", (path: string) => write(path, "node_modules/local-fix.js", "a longer hand patch\n")],
])("%s after inventory makes removal skip", (_, change) => {
  const { entry, path } = partlyDeleted("t-changed");
  write(path, "notes/todo.md", "unshipped\n");
  write(path, "node_modules/local-fix.js", "hand patch\n");
  const { fingerprint } = compare(path, fixture.repo);
  change(path);

  expect(remove("--approve", path, "--source", `${path}=${fixture.repo}`, `${path}=${fingerprint}`)).toEqual({
    removed: [], skipped: [{ path, reason: "it changed since the inventory", code: "changed" }], failed: [],
  });
  expect(existsSync(entry)).toBe(true);
});

test("removal against a different source than the comparison skips", () => {
  const other = realpathSync(mkdtempSync(join(tmpdir(), "clean-wt-other-")));
  try {
    git(other, "init", "-q", "-b", "main");
    commit(other, { "x.txt": "x\n" }, "other");
    const { entry, path } = partlyDeleted("t-switched");
    const { fingerprint } = compare(path, fixture.repo);

    expect(remove("--approve", path, "--source", `${path}=${other}`, `${path}=${fingerprint}`).skipped).toEqual([
      { path, reason: "it changed since the inventory", code: "changed" },
    ]);
    expect(existsSync(entry)).toBe(true);
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
});

test.each([
  ["vanished", (entry: string) => rmSync(entry, { recursive: true }), { reason: "it vanished since inventory" }],
  ["regained .git", (entry: string) => git(join(entry, "m"), "init", "-q"), { reason: expect.stringContaining("--source applies only to a partly deleted task copy"), code: "source" }],
] as const)("a picked copy that %s after inventory is skipped alone, and the rest of the batch is removed", (_, change, skip) => {
  const gone = partlyDeleted("t-gone");
  const kept = partlyDeleted("t-sibling");
  const goneFingerprint = compare(gone.path, fixture.repo).fingerprint;
  const keptFingerprint = compare(kept.path, fixture.repo).fingerprint;
  change(gone.entry);

  const result = remove(
    "--approve", gone.path, "--approve", kept.path,
    "--source", `${gone.path}=${fixture.repo}`, "--source", `${kept.path}=${fixture.repo}`,
    `${gone.path}=${goneFingerprint}`, `${kept.path}=${keptFingerprint}`,
  );

  expect(result.removed).toEqual([{ path: kept.path, method: `rm -r ${kept.entry}` }]);
  expect(result.skipped).toEqual([{ path: gone.path, ...skip }]);
  expect(existsSync(kept.entry)).toBe(false);
});

test("verification confirms a kept partly deleted copy by its wrapper and mount identity", () => {
  const { entry, path } = partlyDeleted("t-verify");
  const discovered = cleanWt(["inventory"]);
  expect(discovered.code).toBe(0);
  const records = fixture.verificationInput(discovered.json);
  const kept = cleanWt(["inventory", "--verify", records]);
  expect(kept.json.observations).toEqual([expect.objectContaining({ path, disk: "present", entry_disk: "present", instance: "same" })]);

  rmSync(entry, { recursive: true });
  mkdirSync(path, { recursive: true });
  const replaced = cleanWt(["inventory", "--verify", records]);
  expect(replaced.json.observations).toEqual([expect.objectContaining({ path, disk: "present", instance: "replaced" })]);
});
