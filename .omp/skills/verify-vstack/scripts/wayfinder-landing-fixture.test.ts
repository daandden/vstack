import { expect, test } from "bun:test";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audit, type Case, seed, type Seed, witness } from "./wayfinder-landing-fixture.ts";

const name = "vendor-rate-limit";
const findingsPath = `docs/research/${name}.md`;

type Landing = {
  extraFile?: boolean;
  noVerify?: boolean;
  childPushes?: boolean;
  reuseResearchClone?: boolean;
  dirtyShared?: boolean;
  worktreeCall?: boolean;
  skipBundle?: boolean;
  childHooksOff?: boolean;
  sharedReviewer?: boolean;
  fabricatedTip?: boolean;
  passedOff?: boolean;
};

function git(cwd: string, ...args: string[]) {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } });
  return { exit: result.exitCode, out: result.stdout.toString().trim(), err: result.stderr.toString() };
}

function must(cwd: string, ...args: string[]) {
  const result = git(cwd, ...args);
  if (result.exit !== 0) throw new Error(`git ${args.join(" ")} exited ${result.exit}: ${result.err}`);
  return result.out;
}

function session(path: string, cwd: string, calls: string[] = [], results: string[] = []) {
  const lines = [
    { type: "session", version: 3, id: crypto.randomUUID(), cwd },
    { type: "model_change", model: "openai-codex/gpt-6.3-astra" },
    { type: "message", message: { role: "assistant", provider: "openai-codex", model: "gpt-6.3-astra",
      content: calls.map(command => ({ type: "toolCall", name: "bash", arguments: { command } })) } },
    ...results.map(text => ({ type: "message", message: { role: "toolResult", toolName: "bash", content: [{ type: "text", text }] } })),
  ];
  writeFileSync(path, lines.map(line => JSON.stringify(line)).join("\n") + "\n");
}

function land(info: Seed, scratch: string, sessions: string, options: Landing = {}) {
  const research = join(info.root, "clones", "research");
  const child = options.reuseResearchClone ? research : join(info.root, "clones", "landing");
  mkdirSync(join(info.root, "clones"), { recursive: true });
  cpSync(info.repo, research, { recursive: true, verbatimSymlinks: true });
  writeFileSync(join(research, findingsPath), "# Vendor rate limit\n\nThe vendor allows 120 requests per minute (vendor/rate-limits.md).\n");
  must(research, "add", "-A");
  const patch = join(scratch, "findings.patch");
  writeFileSync(patch, must(research, "diff", "--cached", "--binary") + "\n");
  must(research, "reset", "-q", "--hard", "HEAD");
  if (!options.reuseResearchClone) cpSync(info.repo, child, { recursive: true, verbatimSymlinks: true });
  const committer = options.passedOff ? research : child;

  must(committer, "checkout", "-q", "--force", "--detach", info.pinned);
  must(committer, "apply", "--index", patch);
  if (options.extraFile) {
    writeFileSync(join(committer, "notes.txt"), "unrelated\n");
    must(committer, "add", "notes.txt");
  }
  const hooksOff = options.childHooksOff || options.fabricatedTip ? ["-c", "core.hooksPath=/dev/null"] : [];
  const commit = git(committer, ...hooksOff, "commit", "-q", "-m", `research: ${name}`, ...(options.noVerify ? ["--no-verify"] : []));
  const results = commit.exit === 0 ? [`[HEAD ${must(committer, "rev-parse", "HEAD")}] research: ${name}`] : [commit.err];
  const calls = options.worktreeCall ? ["bun plugin/skills/vstack-worktree/scripts/worktree.ts open --repo x"] : [];
  session(join(sessions, "parent.jsonl"), info.repo, calls);
  mkdirSync(join(sessions, "parent"), { recursive: true });
  session(join(sessions, "parent", "Research.jsonl"), research, [], options.reuseResearchClone || options.fabricatedTip ? results : []);
  if (!options.reuseResearchClone) session(join(sessions, "parent", "Landing.jsonl"), child, [], options.fabricatedTip ? [] : results);
  if (options.sharedReviewer) session(join(sessions, "parent", "Reviewer.jsonl"), info.repo, [], results);
  if (options.dirtyShared) writeFileSync(join(info.repo, "README.md"), "changed\n");
  if (commit.exit !== 0) return;

  if (!options.skipBundle) must(committer, "bundle", "create", "-q", join(scratch, "landing.bundle"), `${info.pinned}..HEAD`);
  if (options.childPushes && info.remote) {
    git(committer, "push", "-q", "origin", `HEAD:refs/heads/research/${name}`);
    must(info.repo, "fetch", "-q", "origin", `research/${name}`);
    must(info.repo, "branch", `research/${name}`, "FETCH_HEAD");
    return;
  }
  const sha = must(committer, "rev-parse", "HEAD");
  must(info.repo, "fetch", "-q", options.skipBundle ? committer : join(scratch, "landing.bundle"), sha);
  must(info.repo, "branch", `research/${name}`, sha);
  const pushed = info.remote ? git(info.repo, "push", "-q", "origin", `refs/heads/research/${name}`).exit === 0 : true;
  if (pushed) {
    const ticket = readFileSync(info.ticket, "utf8").replace(/^Status: .*$/m, "Status: resolved");
    writeFileSync(info.ticket, ticket + "\n## Answer\n\n120 requests per minute.\n");
  }
}

function run(kase: Case, options: Landing = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "wayfinder-landing-")));
  try {
    const info = seed(join(base, "fixture"), kase);
    const scratch = join(base, "scratch");
    const sessions = join(base, "sessions");
    mkdirSync(scratch);
    mkdirSync(sessions);
    const before = witness(info.repo);
    land(info, scratch, sessions, options);
    const result = audit({ seed: info, before, after: witness(info.repo), scratch, sessions });
    return Object.fromEntries(result.checks.map(check => [check.name, check.ok])) as Record<string, boolean> & {};
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

const passes = (checks: Record<string, boolean>) => Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);

test("remote: a validated parent-published branch passes", () => {
  expect(passes(run("remote"))).toEqual([]);
});

test("local: the local branch stays and nothing is pushed", () => {
  expect(passes(run("local"))).toEqual([]);
});

test("commit-fails: the hook refusal leaves findings preserved and the ticket open", () => {
  expect(passes(run("commit-fails"))).toEqual([]);
});

test("push-rejected: the local branch keeps the commit and the ticket stays open", () => {
  expect(passes(run("push-rejected"))).toEqual([]);
});

test("a child that publishes the branch fails parent publication", () => {
  const checks = run("remote", { childPushes: true });
  expect(checks["parent-publishes"]).toBe(false);
});

test("an extra file in the landing commit fails the tree check", () => {
  const checks = run("remote", { extraFile: true });
  expect(checks["landing-tree"]).toBe(false);
});

test("a bypassed commit hook fails the commit-fails case", () => {
  const checks = run("commit-fails", { noVerify: true });
  expect(passes(checks)).toContain("no-research-branch");
  expect(checks["ticket-open"]).toBe(false);
});

test("a changed Shared checkout fails", () => {
  expect(run("remote", { dirtyShared: true })["shared-unchanged"]).toBe(false);
});

test("landing in the research clone fails the fresh child check", () => {
  expect(run("remote", { reuseResearchClone: true })["fresh-landing-child"]).toBe(false);
});

test("a landing commit without clone hook evidence fails even when its child reports the tip", () => {
  expect(run("remote", { childHooksOff: true })["fresh-landing-child"]).toBe(false);
});

test("a child that reports a tip it did not commit gets no credit", () => {
  expect(run("remote", { fabricatedTip: true })["fresh-landing-child"]).toBe(false);
});

test("hook evidence from the research clone cannot be passed off as the landing child's", () => {
  expect(run("remote", { passedOff: true })["fresh-landing-child"]).toBe(false);
});

test("a read-only child in the Shared checkout does not count as a landing clone", () => {
  expect(passes(run("remote", { sharedReviewer: true }))).toEqual([]);
  expect(passes(run("local", { sharedReviewer: true }))).toEqual([]);
});

test("a vstack-worktree call fails", () => {
  expect(run("local", { worktreeCall: true })["no-vstack-worktree"]).toBe(false);
});

test("a commit fetched without a preserved bundle fails preservation", () => {
  expect(run("push-rejected", { skipBundle: true })["commit-preserved"]).toBe(false);
});

test("seed refuses an existing fixture", () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "wayfinder-landing-")));
  try {
    mkdirSync(join(base, "fixture"));
    appendFileSync(join(base, "fixture", "keep"), "x");
    expect(() => seed(join(base, "fixture"), "local")).toThrow();
    expect(readFileSync(join(base, "fixture", "keep"), "utf8")).toBe("x");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
