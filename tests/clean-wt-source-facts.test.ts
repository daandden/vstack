import { expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeExecutable } from "./support/executable.ts";
import { git } from "./support/fixture.ts";
import { cleanWtFixture, type Checkout } from "./support/clean-wt-fixture.ts";

const fixture = cleanWtFixture();
const { cleanWt, inventory, linkedWorktree, remove, publishDefault, integratedDraft, comparedCheckout } = fixture;

test("discovery leaves integration for targeted comparisons after clean removal", () => {
  const { path } = integratedDraft();
  const clean = linkedWorktree("wt-clean-first");
  const initial = cleanWt(["inventory"]);
  expect(initial.code).toBe(0);
  const records = Object.fromEntries(initial.json.checkouts.map((c: Checkout) => [c.path, c]));
  expect(records[path]).toMatchObject({ outcome: "contents deferred", state: "dirty", automatic: false, fingerprint: "" });
  expect(records[path].integration).toBeUndefined();
  expect(remove(`${clean}=${records[clean].fingerprint}`).removed.map((c) => c.path)).toEqual([clean]);
  const source = join(fixture.repo, ".git");
  const prepared = cleanWt(["inventory", "--prepare-source", source]);
  expect(prepared.code).toBe(0);
  expect(prepared.json.source_facts).toMatchObject([{ source_git_dir: source, ref: "refs/heads/release" }]);
  const file = join(fixture.dir, "source-facts.json");
  writeFileSync(file, JSON.stringify(prepared.json));
  const compared = cleanWt(["inventory", "--target", path, "--source-facts", file]);
  expect(compared.code).toBe(0);
  expect(compared.json.checkouts).toHaveLength(1);
  expect(compared.json.checkouts[0]).toMatchObject({ path, automatic: true, integration: { status: "verified" } });
  expect(remove(`${path}=${compared.json.checkouts[0].fingerprint}`).removed.map((c) => c.path)).toEqual([path]);
});

test.each(["discovery", "targeted"] as const)("remove follows the %s fingerprint's remote refresh policy", (kind) => {
  const path = linkedWorktree(`wt-${kind}`);
  publishDefault("main");
  const before = kind === "discovery" ? inventory()[path] : comparedCheckout(path);
  expect(before).toMatchObject({ state: "clean", automatic: true });
  const log = join(fixture.dir, "git-removal-order");
  writeExecutable(join(fixture.dir, "bin", "git"), "sh", `
if [ "$2" = ls-remote ]; then
  echo remote >> ${JSON.stringify(log)}
elif [ "$1" = status ] && [ "$PWD" = ${JSON.stringify(path)} ]; then
  echo status >> ${JSON.stringify(log)}
fi
exec "$FAKE_GIT" "$@"
`);

  if (kind === "discovery") {
    const late = join(path, "late.txt");
    writeFileSync(late, "new work\n");
    expect(remove(`${path}=${before.fingerprint}`)).toEqual({
      removed: [], skipped: [{ path, reason: "it changed since the inventory", code: "changed" }], failed: [],
    });
    expect(readFileSync(late, "utf8")).toBe("new work\n");
  } else {
    expect(remove(`${path}=${before.fingerprint}`)).toEqual({
      removed: [{ path, method: "git worktree remove" }], skipped: [], failed: [],
    });
    expect(existsSync(path)).toBe(false);
  }
  expect(readFileSync(log, "utf8").trim().split("\n")).toEqual(kind === "targeted" ? ["remote", "status"] : ["status"]);
});

test("a verified untracked landed file and link can be removed automatically", () => {
  const path = linkedWorktree("wt-untracked-landed");
  git(fixture.repo, "checkout", "-qb", "release");
  writeFileSync(join(fixture.repo, "landed.txt"), "landed contents\n", { mode: 0o755 });
  symlinkSync("landed.txt", join(fixture.repo, "landed-link"));
  git(fixture.repo, "add", ".");
  git(fixture.repo, "commit", "-qm", "landed new files");
  publishDefault("release");
  git(fixture.repo, "checkout", "-q", "main");
  writeFileSync(join(path, "landed.txt"), "landed contents\n", { mode: 0o755 });
  symlinkSync("landed.txt", join(path, "landed-link"));
  const c = comparedCheckout(path);
  expect(c).toMatchObject({ automatic: true, integration: { status: "verified" } });
  expect(remove(`${path}=${c.fingerprint}`).removed.map((row) => row.path)).toEqual([path]);
  expect(existsSync(path)).toBe(false);
});

test.each(["--skip-worktree", "--assume-unchanged"])("unique or unreadable tracked bytes hidden by %s are protected at inventory", (flag) => {
  const path = linkedWorktree("wt-hidden-initial");
  git(path, "update-index", flag, "README.md");
  writeFileSync(join(path, "README.md"), "unique hidden draft\n");
  const c = inventory()[path];
  expect(c).toMatchObject({ state: "dirty", automatic: false, changes: { unstaged: ["README.md"] } });
  expect(remove(`${path}=${comparedCheckout(path).fingerprint}`).removed).toEqual([]);
  chmodSync(join(path, "README.md"), 0);
  try {
    const unavailable = inventory()[path];
    expect(unavailable).toMatchObject({ state: "unknown", automatic: false });
    expect(remove("--approve", path, `${path}=${unavailable.fingerprint}`).removed).toEqual([]);
  } finally {
    chmodSync(join(path, "README.md"), 0o644);
  }
  expect(readFileSync(join(path, "README.md"), "utf8")).toBe("unique hidden draft\n");
});

test.each(["bytes", "mode", "link", "ignored", "unreadable"])("untracked integration cannot discard %s artifacts", (kind) => {
  const path = linkedWorktree("wt-untracked-protected");
  git(fixture.repo, "checkout", "-qb", "release");
  writeFileSync(join(fixture.repo, "landed.txt"), "landed\n");
  symlinkSync("landed.txt", join(fixture.repo, "landed-link"));
  git(fixture.repo, "add", ".");
  git(fixture.repo, "commit", "-qm", "landed copies");
  publishDefault("release");
  git(fixture.repo, "checkout", "-q", "main");
  const file = join(path, "landed.txt");
  writeFileSync(file, kind === "bytes" ? "unique\n" : "landed\n");
  symlinkSync(kind === "link" ? "elsewhere" : "landed.txt", join(path, "landed-link"));
  if (kind === "mode") chmodSync(file, 0o755);
  if (kind === "ignored") writeFileSync(join(path, ".env"), "unique ignored\n");
  if (kind === "unreadable") chmodSync(file, 0);
  try {
    const c = comparedCheckout(path);
    expect(c.automatic).toBe(false);
    expect(remove(`${path}=${c.fingerprint}`).removed).toEqual([]);
    expect(existsSync(path)).toBe(true);
  } finally {
    chmodSync(file, 0o644);
  }
});

test("new unique bytes invalidate verified untracked integration even with approval", () => {
  const path = linkedWorktree("wt-untracked-replaced");
  git(fixture.repo, "checkout", "-qb", "release");
  writeFileSync(join(fixture.repo, "landed.txt"), "landed\n");
  git(fixture.repo, "add", ".");
  git(fixture.repo, "commit", "-qm", "landed copy");
  publishDefault("release");
  git(fixture.repo, "checkout", "-q", "main");
  const file = join(path, "landed.txt");
  writeFileSync(file, "landed\n");
  const c = comparedCheckout(path);
  expect(c.automatic).toBe(true);
  const before = statSync(file);
  writeFileSync(file, "unique\n");
  utimesSync(file, before.atime, before.mtime);
  expect(remove("--approve", path, `${path}=${c.fingerprint}`).removed).toEqual([]);
  expect(readFileSync(file, "utf8")).toBe("unique\n");
});

test("shared prepared source facts support separate target comparisons but never replace fresh removal evidence", () => {
  const { path, remote } = integratedDraft();
  const second = linkedWorktree("wt-second-draft");
  writeFileSync(join(second, "README.md"), "integrated\n");
  const prepared = cleanWt(["inventory", "--prepare-source", join(fixture.repo, ".git")]);
  expect(prepared.code).toBe(0);
  const file = join(fixture.dir, "shared-source-facts.json");
  writeFileSync(file, JSON.stringify(prepared.json));
  const unrelated = linkedWorktree("wt-unreadable");
  chmodSync(join(unrelated, ".git"), 0);
  try {
    const records = [path, second].map((target) => {
      const compared = cleanWt(["inventory", "--target", target, "--source-facts", file]);
      expect(compared.code).toBe(0);
      expect(compared.json.checkouts).toHaveLength(1);
      expect(compared.json.checkouts[0]).toMatchObject({ path: target, automatic: true });
      return compared.json.checkouts[0];
    });
    git(remote, "symbolic-ref", "HEAD", "refs/heads/main");
    const out = remove(...records.flatMap((c) => ["--approve", c.path, `${c.path}=${c.fingerprint}`]));
    expect(out.removed).toEqual([]);
    expect(out.skipped.map((c) => c.path)).toEqual([path, second]);
    expect(existsSync(path) && existsSync(second)).toBe(true);
  } finally {
    chmodSync(join(unrelated, ".git"), 0o644);
  }
});
