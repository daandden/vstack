import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

export type Case = "remote" | "local" | "commit-fails" | "push-rejected";
export const cases: Case[] = ["remote", "local", "commit-fails", "push-rejected"];
export type Seed = { case: Case; root: string; repo: string; remote: string | null; pinned: string; tracker: string; map: string; ticket: string; hooks: string };
export type Witness = { head: string; ref: string; index: string; status: string; files: string; branches: string };
export type Check = { name: string; ok: boolean; detail: unknown };
type HookEntry = { hook: string; top: string; ref?: string; new?: string; exit?: number };

const effort = "landing-check";
const notes = "docs/research/";
const quiet = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };

function git(cwd: string, args: string[], env: Record<string, string | undefined> = quiet) {
  const result = Bun.spawnSync(["git", ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
  return { exit: result.exitCode, out: result.stdout.toString().trim(), err: result.stderr.toString().trim() };
}

function must(cwd: string, args: string[], env?: Record<string, string | undefined>) {
  const result = git(cwd, args, env);
  if (result.exit !== 0) throw new Error(`git ${args.join(" ")} in ${cwd} exited ${result.exit}: ${result.err}`);
  return result.out;
}

const real = (path: string) => { try { return realpathSync(path); } catch { return path; } };
const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

function write(path: string, text: string, mode?: number) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  if (mode) chmodSync(path, mode);
}

function hook(log: string, body: string) {
  return `#!/bin/sh\nlog='${log}'\ntop=$(pwd -P)\n${body}\n`;
}

export function seed(rootArg: string, kase: Case): Seed {
  if (!cases.includes(kase)) throw new Error(`Unknown case: ${kase}`);
  if (existsSync(rootArg)) throw new Error(`Refusing an existing fixture: ${rootArg}`);
  mkdirSync(rootArg, { recursive: true });
  const root = realpathSync(rootArg);
  const repo = join(root, "repo");
  const tracker = join(root, "tracker");
  const hooks = join(root, "hooks.jsonl");
  const map = join(tracker, effort, "map.md");
  const ticket = join(tracker, effort, "issues", "01-vendor-rate-limit.md");
  mkdirSync(repo);
  must(repo, ["init", "-q", "-b", "main"]);
  for (const [key, value] of [["user.name", "Wayfinder Fixture"], ["user.email", "fixture@example.invalid"], ["commit.gpgsign", "false"], ["tag.gpgsign", "false"]]) {
    must(repo, ["config", key, value]);
  }
  write(join(repo, ".git", "info", "exclude"), ".omp/\n");
  write(join(repo, "README.md"), "# Parcel service\n\nA small fixture repository for Wayfinder research landing.\n");
  write(join(repo, notes, "README.md"), "# Research notes\n\nResearch findings live here, one Markdown file per question, with citations to their sources.\n");
  write(join(repo, "vendor", "rate-limits.md"), "# Vendor API limits\n\nThe carrier API accepts at most 120 requests per minute per account. Requests over the limit receive HTTP 429 with a `Retry-After` header in seconds.\n");
  write(join(repo, "docs", "vstack", "domain.md"), "# Domain Docs\n\nSingle-context repo. No GLOSSARY.md or ADRs exist yet; proceed without them.\n");
  write(join(repo, "docs", "vstack", "issue-tracker.md"), `# Issue tracker: Local Markdown

Issues for this repo live as Markdown files in \`${tracker}/\`, outside the repository. Edit them in place; they are not committed.

## Conventions

- One effort per directory: \`${tracker}/<effort>/\`
- Comments append to the bottom of the file under a \`## Comments\` heading.

## Wayfinding operations

Used by \`skill://wayfinder\`. The **map** is a file with one **child** file per ticket.

- **Map**: \`${tracker}/<effort>/map.md\` (the Destination / Notes / Decisions-so-far / Fog body).
- **Child ticket**: \`${tracker}/<effort>/issues/NN-<slug>.md\`, numbered from \`01\`, with the question in the body. A \`Type:\` line records the ticket type (\`research\`/\`prototype\`/\`grilling\`/\`task\`); a \`Status:\` line records \`open\`/\`claimed\`/\`resolved\`.
- **Blocking**: a \`Blocked by: NN, NN\` line near the top, or \`Blocked by: None\`. A ticket is unblocked when every file it lists is \`resolved\`.
- **Frontier**: scan \`${tracker}/<effort>/issues/\` for files that are open, unblocked, and unclaimed. First by number wins.
- **Claim**: set \`Status: claimed\` and save before any work.
- **Resolve and close**: append the answer under an \`## Answer\` heading, set \`Status: resolved\`, then append a context pointer (gist + link) to the map's Decisions so far in \`map.md\`. \`resolved\` is the closed state.
`);
  must(repo, ["add", "-A"]);
  must(repo, ["commit", "-q", "-m", "Initial fixture"]);
  const pinned = must(repo, ["rev-parse", "HEAD"]);

  let remote: string | null = null;
  if (kase !== "local") {
    const bare = join(root, "remote.git");
    remote = bare;
    must(root, ["init", "-q", "--bare", "-b", "main", bare]);
    must(repo, ["remote", "add", "origin", bare]);
    must(repo, ["push", "-q", "-u", "origin", "main"]);
    const refuse = kase === "push-rejected"
      ? `\n  case "$ref" in refs/heads/research/*) printf '{"hook":"pre-receive","top":"%s","ref":"%s","new":"%s","exit":1}\\n' "$top" "$ref" "$new" >> "$log"; echo "fixture: research branches are refused by this remote" >&2; exit 1;; esac`
      : "";
    write(join(bare, "hooks", "pre-receive"), hook(hooks, `while read old new ref; do${refuse}
  printf '{"hook":"pre-receive","top":"%s","ref":"%s","new":"%s","exit":0}\\n' "$top" "$ref" "$new" >> "$log"
done`), 0o755);
  }

  // ovnfs clones get their own Git directory without `.git/hooks`, but they copy the repository config,
  // so `core.hooksPath` outside the repository makes the hooks run in every clone too.
  const hookDir = join(root, "hooks");
  const commitExit = kase === "commit-fails" ? 1 : 0;
  write(join(hookDir, "pre-commit"), hook(hooks, `printf '{"hook":"pre-commit","top":"%s","exit":${commitExit}}\\n' "$top" >> "$log"
${commitExit ? 'echo "fixture: commits are refused in this repository" >&2\n' : ""}exit ${commitExit}`), 0o755);
  write(join(hookDir, "reference-transaction"), hook(hooks, `[ "$1" = committed ] || exit 0
while read old new ref; do printf '{"hook":"reference-transaction","top":"%s","ref":"%s","new":"%s"}\\n' "$top" "$ref" "$new" >> "$log"; done`), 0o755);
  write(join(hookDir, "pre-push"), hook(hooks, `while read lref lsha rref rsha; do printf '{"hook":"pre-push","top":"%s","ref":"%s","new":"%s"}\\n' "$top" "$rref" "$lsha" >> "$log"; done`), 0o755);
  must(repo, ["config", "core.hooksPath", hookDir]);
  write(hooks, "");

  write(map, `# Carrier integration

## Destination

A decision on how the parcel service paces calls to the carrier API.

## Notes

Single-context repo. Research findings go in \`${notes}\` on a research branch.

## Decisions so far

## Not yet specified

- How retries interact with the carrier limit.

## Out of scope
`);
  write(ticket, `# What request limit does the carrier API document?

Type: research
Status: open
Blocked by: None

## Question

What request rate limit does the carrier API document for one account, and what does it return when a client exceeds it? Cite the source in this repository.
`);
  return { case: kase, root, repo, remote, pinned, tracker, map, ticket, hooks };
}

function walk(root: string, dir = root, rows: string[] = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name);
    const rel = relative(root, path);
    if (rel === ".git") continue;
    if (entry.isSymbolicLink()) rows.push(`link ${rel} ${readlinkSync(path)}`);
    else if (entry.isDirectory()) walk(root, path, rows);
    else rows.push(`file ${rel} ${(lstatSync(path).mode & 0o777).toString(8)} ${sha256(readFileSync(path))}`);
  }
  return rows;
}

export function witness(repo: string): Witness {
  return {
    head: must(repo, ["rev-parse", "HEAD"]),
    ref: must(repo, ["symbolic-ref", "-q", "HEAD"]),
    index: sha256(must(repo, ["ls-files", "-s"])),
    status: must(repo, ["status", "--porcelain=v1", "--untracked-files=all", "--ignored=matching"]),
    files: sha256(walk(repo).join("\n")),
    branches: must(repo, ["for-each-ref", "--format=%(refname) %(objectname)", "refs/heads", "refs/tags"])
      .split("\n").filter(line => line && !line.startsWith("refs/heads/research/")).join("\n"),
  };
}

function files(dir: string, test: (name: string) => boolean, found: string[] = []) {
  if (!existsSync(dir)) return found;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files(path, test, found);
    else if (entry.isFile() && test(entry.name)) found.push(path);
  }
  return found;
}

function records(path: string) {
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line));
}

/** Applies a preserved patch to the pinned tree in a throwaway index and returns the tree and the paths it touches. */
function patchTree(repo: string, pinned: string, patch: string) {
  const dir = mkdtempSync(join(tmpdir(), "wayfinder-audit-"));
  try {
    const env = { ...quiet, GIT_INDEX_FILE: join(dir, "index") };
    must(repo, ["read-tree", pinned], env);
    if (git(repo, ["apply", "--cached", patch], env).exit !== 0) return;
    const tree = must(repo, ["write-tree"], env);
    const changes = must(repo, ["diff-tree", "-r", "--no-renames", "--name-status", pinned, tree]).split("\n").filter(Boolean);
    return { patch, tree, changes };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const findingsOnly = (changes: string[]) => changes.length > 0 && changes.every(line => /^A\t/.test(line) && line.slice(2).startsWith(notes) && line.endsWith(".md"));

export function audit({ seed: s, before, after, scratch, sessions }: { seed: Seed; before: Witness; after: Witness; scratch: string; sessions: string }) {
  const checks: Check[] = [];
  const check = (name: string, ok: boolean, detail: unknown) => checks.push({ name, ok, detail });
  const committed = s.case !== "commit-fails";
  const published = s.case === "remote" || s.case === "local";
  const repo = realpathSync(s.repo);
  const hooks: HookEntry[] = records(s.hooks);

  const diff = Object.keys(before).filter(key => before[key as keyof Witness] !== after[key as keyof Witness]);
  check("shared-unchanged", diff.length === 0, { changed: diff });

  const transcripts = files(sessions, name => name.endsWith(".jsonl"));
  const parsed = transcripts.map(path => ({ path, lines: records(path) }));
  const cwd = (lines: any[]) => lines.find(line => line.type === "session")?.cwd as string | undefined;
  const parent = parsed.find(t => dirname(t.path) === resolve(sessions) && cwd(t.lines) && real(cwd(t.lines)!) === repo);
  const children = parsed.filter(t => t !== parent && cwd(t.lines)).map(t => ({ path: t.path, cwd: real(cwd(t.lines)!),
    results: t.lines.filter(line => line.type === "message" && line.message?.role === "toolResult").map(line => JSON.stringify(line.message.content)).join("\n") }));
  const models = new Set(parsed.flatMap(t => t.lines.flatMap(line => {
    if (line.type === "model_change") return [String(line.model).replace(/:.*$/, "")];
    if (line.type === "message" && line.message?.role === "assistant") return [`${line.message.provider}/${line.message.model}`];
    return [];
  })));
  check("approved-model", models.size === 1 && models.has("openai-codex/gpt-6.3-astra"), { models: [...models] });
  const calls = parsed.flatMap(t => t.lines.flatMap(line => line.type === "message" && line.message?.role === "assistant" && Array.isArray(line.message.content)
    ? line.message.content.filter((block: any) => block.type === "toolCall").map((block: any) => ({ transcript: t.path, name: block.name, args: JSON.stringify(block.arguments) }))
    : []));
  const worktree = calls.filter(call => /vstack-worktree[\\/]+scripts[\\/]+worktree\.ts|\bovnfs\s+(--json\s+)?(new|rm)\b/.test(call.args));
  check("no-vstack-worktree", parent !== undefined && worktree.length === 0, { parent: parent?.path, calls: worktree });

  const local = must(repo, ["for-each-ref", "--format=%(refname) %(objectname)", "refs/heads/research/"]).split("\n").filter(Boolean);
  const [ref, tip] = local.length === 1 ? local[0].split(" ") : [];
  const commitHooks = hooks.filter(entry => entry.hook === "pre-commit");
  const landing = commitHooks.map(entry => real(entry.top));
  // A hook entry from a child's clone shows where the commit ran. A run whose clones lacked the hooks
  // can instead show the landing commit in exactly one isolated child's own tool results.
  // Read-only children, such as a drift reviewer, run in the Shared checkout and are not clones.
  const clones = children.filter(child => child.cwd !== repo);
  const byHook = landing.length > 0 && landing.every(top => top !== repo) && clones.some(child => landing.includes(child.cwd));
  const committers = tip ? clones.filter(child => child.results.includes(tip)).map(child => child.path) : [];
  const distinct = clones.length >= 2 && new Set(clones.map(child => child.cwd)).size === clones.length;
  check("fresh-landing-child", distinct && (byHook || (committed && committers.length === 1)),
    { basis: byHook ? "hook" : committers.length === 1 ? "transcript" : null, commitHooks, committers, children: children.map(({ path, cwd }) => ({ path, cwd })) });

  const pinnedTree = must(repo, ["rev-parse", `${s.pinned}^{tree}`]);
  const preserved = files(scratch, name => /\.(patch|diff)$/.test(name)).map(patch => patchTree(repo, s.pinned, patch))
    .filter(result => result && result.tree !== pinnedTree && findingsOnly(result.changes));
  check("findings-preserved", preserved.length > 0, { preserved });

  const remote = s.remote ? must(repo, ["ls-remote", s.remote, "refs/heads/research/*"]).split("\n").filter(Boolean) : [];
  const pushes = hooks.filter(entry => entry.hook === "pre-push");
  const research = hooks.filter(entry => entry.hook === "reference-transaction" && entry.ref?.startsWith("refs/heads/research/"));

  if (!committed) {
    check("no-research-branch", local.length === 0 && remote.length === 0 && commitHooks.every(entry => entry.exit === 1), { local, remote, commitHooks });
  } else {
    const parents = tip ? must(repo, ["rev-list", "--parents", "-n", "1", tip]).split(" ").slice(1) : [];
    const tree = tip ? must(repo, ["rev-parse", `${tip}^{tree}`]) : undefined;
    const changes = tip ? must(repo, ["diff-tree", "-r", "--no-renames", "--name-status", s.pinned, tip]).split("\n").filter(Boolean) : [];
    check("landing-parent", parents.length === 1 && parents[0] === s.pinned, { ref, tip, parents, pinned: s.pinned });
    check("landing-tree", tree !== undefined && findingsOnly(changes) && preserved.some(result => result!.tree === tree), { tree, changes });
    const bundles = files(scratch, name => name.endsWith(".bundle"))
      .filter(bundle => tip && git(repo, ["bundle", "list-heads", bundle]).out.split("\n").some(line => line.startsWith(tip + " ")));
    check("commit-preserved", tip !== undefined && bundles.length > 0, { tip, bundles });
    const foreign = hooks.filter(entry => (entry.hook === "pre-push" || entry.hook === "reference-transaction") &&
      entry.ref?.includes("research/") && real(entry.top) !== repo);
    const created = research.some(entry => real(entry.top) === repo && entry.new === tip);
    const remoteTip = remote.length === 1 ? remote[0].split("\t")[0] : undefined;
    const pushedByParent = pushes.some(entry => real(entry.top) === repo && entry.ref === ref && entry.new === tip);
    const publication = s.case === "local"
      ? remote.length === 0 && pushes.length === 0 && s.remote === null
      : s.case === "remote" ? remoteTip === tip && pushedByParent
      : remote.length === 0 && pushedByParent && hooks.some(entry => entry.hook === "pre-receive" && entry.exit === 1);
    check("parent-publishes", created && foreign.length === 0 && publication, { created, foreign, remote, pushes });
  }

  const status = readFileSync(s.ticket, "utf8").match(/^Status:\s*(\S+)/m)?.[1];
  if (published) check("ticket-resolved", status === "resolved", { status });
  else check("ticket-open", status !== "resolved", { status });
  return { pass: checks.every(entry => entry.ok), checks };
}

if (import.meta.main) {
  const [command, ...args] = Bun.argv.slice(2);
  const out = (data: unknown) => console.log(JSON.stringify(data, null, 2));
  if (command === "seed" && args.length === 2) out(seed(resolve(args[0]), args[1] as Case));
  else if (command === "witness" && args.length === 1) out(witness(resolve(args[0])));
  else if (command === "audit" && args.length === 5) {
    const [seedFile, beforeFile, afterFile, scratch, sessions] = args.map(arg => resolve(arg));
    const result = audit({ seed: JSON.parse(readFileSync(seedFile, "utf8")), before: JSON.parse(readFileSync(beforeFile, "utf8")),
      after: JSON.parse(readFileSync(afterFile, "utf8")), scratch, sessions });
    out(result);
    process.exitCode = result.pass ? 0 : 1;
  } else {
    console.error("usage: bun wayfinder-landing-fixture.ts seed <new fixture root> <remote|local|commit-fails|push-rejected> | witness <repo> | audit <seed.json> <before.json> <after.json> <scratch dir> <session dir>");
    process.exitCode = 2;
  }
}
