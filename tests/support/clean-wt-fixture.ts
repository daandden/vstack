import { afterAll, afterEach, beforeAll, beforeEach, expect } from "bun:test";
import type { Subprocess } from "bun";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { copyTree } from "./copy-tree.ts";
import { writeExecutable } from "./executable.ts";
import { ENV, git } from "./fixture.ts";
import { holdSessionLease, installFakeOmp, stopSessionLeaseHolders } from "./session-lease-holder.ts";

export const SCRIPT = join(import.meta.dir, "..", "..", "plugin", "skills", "clean-wt", "scripts", "clean-wt.ts");

export const FAKE_OVNFS = join(import.meta.dir, "fake-ovnfs.ts");

export const OWN = "own-session-0001";

export interface Checkout {
  path: string;
  entry: string;
  kind: string;
  verdict: string;
  reasons: string[];
  owners: { type: string; id?: string; pid?: number }[];
  state: string;
  changes: Record<string, string[]>;
  unique_history: { ref: string; sha: string }[];
  fingerprint: string;
  branch: string | null;
  sessions: { id: string; file: string; live: boolean }[];
  automatic?: boolean;
  integration?: { status: string; ref?: string; reason?: string };
  source_git_dir?: string;
  outcome?: string;
  failure?: { stage: string; error: string };
  wrapper?: { entry: string; reasons: string[] };
  partly_deleted?: {
    size_bytes: number | null;
    owner_marker: { modified: string; age_days: number } | null;
    unverified_ignored?: { path: string; files: number; bytes: number }[];
  };
}

export function writeListedIgnoredTree(path: string) {
  const tree = join(path, "node_modules");
  mkdirSync(tree);
  writeFileSync(join(tree, "local-patch.js"), "hand edit\n");
  return tree;
}

export function cleanWtFixture() {
  const fixture = {
    dir: "",
    base: "",
    sessions: "",
    owners: "",
    home: "",
    repo: "",
    holders: [] as Subprocess[],
    ovnfsRoot: "",
  };
  let seed: string;
  beforeAll(() => {
    seed = mkdtempSync(join(tmpdir(), "clean-wt-seed-"));
    git(seed, "init", "-q", "-b", "main");
    writeFileSync(join(seed, "README.md"), "hello\n");
    writeFileSync(join(seed, ".gitignore"), ".env\nnode_modules/\nbuild/\n*.tsbuildinfo\nlocal-cache/\n");
    git(seed, "add", ".");
    git(seed, "-c", "maintenance.auto=false", "commit", "-q", "-m", "init");
  });
  afterAll(() => { if (seed) rmSync(seed, { recursive: true, force: true }); });

  beforeEach(async () => {
    fixture.dir = realpathSync(mkdtempSync(join(tmpdir(), "clean-wt-test-")));
    fixture.base = join(fixture.dir, "wt");
    fixture.sessions = join(fixture.dir, "sessions");
    fixture.owners = join(fixture.dir, "owners");
    fixture.repo = join(fixture.dir, "repo");
    fixture.holders = [];
    mkdirSync(fixture.base);
    mkdirSync(fixture.sessions);
    mkdirSync(fixture.owners, { mode: 0o700 });
    copyTree(seed, fixture.repo);
    installFakeOmp(join(fixture.dir, "bin"));
    fixture.home = join(fixture.dir, "home");
    mkdirSync(fixture.home);
    // The real scan covers every session of the user who runs the tests, so keep only this fixture's session files.
    const lsof = Bun.which("lsof");
    if (lsof) writeExecutable(join(fixture.dir, "bin", "lsof"), "sh", `"${lsof}" "$@" | "${Bun.which("awk")}" -v dir="n${fixture.dir}/" '!/^n.*\\.jsonl$/ || index($0, dir) == 1'`);
    fixture.ovnfsRoot = join(fixture.dir, "checkouts");
    mkdirSync(fixture.ovnfsRoot);
    writeFileSync(join(fixture.ovnfsRoot, "checkouts.json"), "[]");
    writeExecutable(join(fixture.dir, "bin", "ovnfs"), "sh", `exec bun ${JSON.stringify(FAKE_OVNFS)} "$@"`);
    session(OWN, fixture.dir);
    await holdLease(OWN);
  });

  afterEach(async () => {
    await stopSessionLeaseHolders(fixture.holders);
    rmSync(fixture.dir, { recursive: true, force: true });
  });

  async function holdLease(id: string, sessionFile?: string) {
    const holder = await holdSessionLease(id, { ownersDir: fixture.owners, sessionFile });
    fixture.holders.push(holder);
    return holder;
  }

  function session(id: string, cwd: string, rel = `-${id}/2026-10-21T00-00-00-000Z_${id}.jsonl`, extra: Record<string, unknown> = {}) {
    const file = join(fixture.sessions, rel);
    mkdirSync(dirname(file), { recursive: true });
    const title = JSON.stringify({ type: "title", v: 1, title: `session ${id}` });
    const header = JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-10-21T00:00:00.000Z", cwd, ...extra });
    writeFileSync(file, `${title}\n${header}\n`);
    return file;
  }

  function cleanWt(args: string[], env: Record<string, string | undefined> = {}, cwd = fixture.repo, bunArgs: string[] = []) {
    const merged: Record<string, string> = { ...ENV, HOME: fixture.home, PI_SESSION_ID: OWN, PATH: `${join(fixture.dir, "bin")}:${ENV.PATH}`, FAKE_OMP_PARENT: fixture.repo, FAKE_OMP_LEASES: fixture.owners, FAKE_OVNFS_ROOT: fixture.ovnfsRoot, FAKE_GIT: Bun.which("git")! };
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete merged[k];
      else merged[k] = v;
    }
    const r = Bun.spawnSync(["bun", ...bunArgs, SCRIPT, ...args, "--base", fixture.base, "--sessions", fixture.sessions], {
      cwd,
      env: merged,
      stdout: "pipe",
      stderr: "pipe",
    });
    const stdout = r.stdout.toString();
    return { code: r.exitCode, stdout, stderr: r.stderr.toString(), json: r.exitCode === 0 ? JSON.parse(stdout) : undefined };
  }

  function inventory(env: Record<string, string | undefined> = {}, expectGaps = false): Record<string, Checkout> {
    const r = cleanWt(["inventory"], env);
    expect(r.stderr).toBe("");
    expect(r.code).toBe(0);
    if (expectGaps) expect(r.json.evidence_gaps).not.toEqual([]);
    else expect(r.json.evidence_gaps).toEqual([]);
    return Object.fromEntries((r.json.checkouts as Checkout[]).map((c) => [c.path, c]));
  }

  function linkedWorktree(name: string, branch = `wt/${name}`) {
    const path = join(fixture.base, name);
    git(fixture.repo, "worktree", "add", "-q", "-b", branch, path);
    return path;
  }

  function verificationInput(discovered: unknown, investigations: unknown[] = []) {
    const records = join(fixture.dir, "summary-records.json");
    writeFileSync(join(fixture.dir, "discovery.json"), JSON.stringify(discovered));
    writeFileSync(records, JSON.stringify({
      version: 2, inventory: { exit_code: 0, file: "discovery.json" }, investigations,
    }));
    return records;
  }

  /** A task-isolation sandbox: a wrapper dir with omp's owner marker and a clone of the repo in `m`. */
  function taskSandbox(name: string, marker: unknown) {
    const entry = join(fixture.base, name);
    mkdirSync(entry);
    writeFileSync(join(entry, ".omp-isolation-owner.json"), typeof marker === "string" ? marker : JSON.stringify(marker));
    git(fixture.dir, "clone", "-q", "--shared", fixture.repo, join(entry, "m"));
    return entry;
  }

  function remove(...args: string[]) {
    const r = cleanWt(["remove", ...args]);
    expect(r.stderr).toBe("");
    expect(r.code).toBe(0);
    return r.json as { removed: { path: string; method: string }[]; skipped: { path: string; reason: string }[]; failed: { path: string; error: string }[] };
  }

  function publishDefault(branch: string) {
    const remote = join(fixture.dir, "remote.git");
    git(fixture.dir, "clone", "-q", "--bare", fixture.repo, remote);
    git(remote, "symbolic-ref", "HEAD", `refs/heads/${branch}`);
    git(fixture.repo, "remote", "add", "origin", remote);
    return remote;
  }

  function integratedDraft() {
    const path = linkedWorktree("wt-draft");
    git(fixture.repo, "checkout", "-qb", "release");
    writeFileSync(join(fixture.repo, "README.md"), "integrated\n");
    git(fixture.repo, "commit", "-qam", "landed");
    const remote = publishDefault("release");
    git(fixture.repo, "checkout", "-q", "main");
    writeFileSync(join(path, "README.md"), "integrated\n");
    return { path, remote };
  }

  function comparedCheckout(path: string): Checkout {
    const discovered = inventory()[path];
    const prepared = cleanWt(["inventory", "--prepare-source", discovered.source_git_dir!]);
    expect(prepared.code).toBe(0);
    expect(prepared.json.evidence_gaps).toEqual([]);
    const file = join(fixture.dir, "source-facts.json");
    writeFileSync(file, JSON.stringify(prepared.json));
    const compared = cleanWt(["inventory", "--target", path, "--source-facts", file]);
    expect(compared.code).toBe(0);
    expect(compared.json.evidence_gaps).toEqual([]);
    return compared.json.checkouts[0];
  }

  function ovnfsCheckout(name: string, source = fixture.repo) {
    const path = join(fixture.ovnfsRoot, name);
    const gitDir = join(fixture.ovnfsRoot, `${name}.git-private`);
    git(fixture.dir, "clone", "-q", "--no-hardlinks", "--separate-git-dir", gitDir, fixture.repo, path);
    const file = join(fixture.ovnfsRoot, "checkouts.json");
    const entries = JSON.parse(readFileSync(file, "utf8"));
    entries.push({ name, path, source, created: new Date().toISOString(), dirty: false, git: gitDir });
    writeFileSync(file, JSON.stringify(entries));
    return path;
  }

  return Object.assign(fixture, {
    holdLease,
    session,
    cleanWt,
    inventory,
    linkedWorktree,
    verificationInput,
    taskSandbox,
    remove,
    publishDefault,
    integratedDraft,
    comparedCheckout,
    ovnfsCheckout,
  });
}
