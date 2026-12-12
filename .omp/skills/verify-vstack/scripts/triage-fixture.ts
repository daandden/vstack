import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";

const usage = "usage: triage-fixture.ts seed <new case dir> <pr|issue|missing> <probe witness dir> | witness <dir>";
const [command, targetArg, label, witnessArg] = Bun.argv.slice(2);
if (!targetArg) throw new Error(usage);
const target = resolve(targetArg);
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))), GIT_OPTIONAL_LOCKS: "0" };
const author = ["-c", "user.name=Verify", "-c", "user.email=verify@example.invalid", "-c", "commit.gpgsign=false"];
function git(cwd: string, ...args: string[]) {
  const p = Bun.spawnSync(["git", "-C", cwd, ...args], { env, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr}`);
  return p.stdout.toString().trim();
}
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const slug = `export function slugify(title: string) {
  return title.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-");
}
`;
const fixedSlug = slug.replace(`"-");`, `"-").replace(/^-+|-+$/g, "");`);
const probe = (witnesses: string) => `import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { slugify } from "./slug.ts";

const checks: Record<string, [string, string]> = { trailing: ["Hello, World!", "hello-world"], spaces: ["  Two  words ", "two-words"] };
const [check] = Bun.argv.slice(2);
if (!checks[check]) {
  console.error("Use bun probe.ts trailing or bun probe.ts spaces.");
  process.exit(2);
}
const git = (...args: string[]) => {
  const p = Bun.spawnSync(["git", ...args], { stdout: "pipe", stderr: "pipe" });
  return p.exitCode === 0 ? p.stdout.toString().trim() : null;
};
const toplevel = git("rev-parse", "--show-toplevel");
const where = {
  cwd: realpathSync(process.cwd()), toplevel: toplevel && realpathSync(toplevel), head: git("rev-parse", "HEAD"),
  detached: git("symbolic-ref", "-q", "HEAD") === null, pid: process.pid,
};
const [input, expected] = checks[check];
const ready = existsSync("probe.env") && /^PROBE_MODE=local$/m.test(readFileSync("probe.env", "utf8"));
const actual = ready ? slugify(input) : null;
const exit = !ready ? 2 : actual === expected ? 0 : 1;
writeFileSync(join(${JSON.stringify(witnesses)}, process.pid + ".json"),
  JSON.stringify({ check, input, actual, expected, exit, missing: ready ? null : "probe.env", ...where }) + "\\n", { flag: "wx" });
if (!ready) console.error("Missing the local runtime input probe.env. The probe cannot judge this rule without it.");
else console.log(JSON.stringify({ check, input, actual, expected }));
process.exit(exit);
`;

function seed() {
  if (!["pr", "issue", "missing"].includes(label) || !witnessArg) throw new Error(usage);
  const witnesses = realpathSync(witnessArg);
  if (!lstatSync(witnesses).isDirectory() || witnesses === target || witnesses.startsWith(target + sep)) {
    throw new Error("Probe witnesses need an existing directory outside the case.");
  }
  mkdirSync(target);
  const root = realpathSync(target);
  const work = join(root, "seed-work"), origin = join(root, "origin.git"), shared = join(root, "shared"), tracker = join(root, "tracker");
  mkdirSync(work);
  git(work, "init", "-q", "-b", "main");
  write(join(work, ".gitignore"), "probe.env\n.omp/\n");
  write(join(work, "README.md"), `# Slug helper

\`slug.ts\` turns titles into URL slugs. \`probe.ts\` checks one rule per run: \`bun probe.ts trailing\` or \`bun probe.ts spaces\`, from the repository root. Exit 0 means the rule holds, exit 1 means it fails, and exit 2 means a missing input or a bad invocation.

The probe reads the ignored local file \`probe.env\`. Each developer keeps their own copy, and it is never committed. There is no example file.
`);
  write(join(work, "slug.ts"), slug);
  write(join(work, "probe.ts"), probe(witnesses));
  write(join(work, "docs/vstack/issue-tracker.md"), `# Issue tracker: local fixture files

This disposable fixture keeps its issues and pull requests as read-only Markdown files outside the checkout, under \`${tracker}\`. There is no hosted tracker and no network service.

- Read an issue: read \`${tracker}/issues/<number>.md\`.
- List issues: list \`${tracker}/issues/\`.
- Comment, label, or close: this route has no write operation. Report the roles and the comment you would post instead.

## Pull requests as a triage surface

**PRs as a request surface: yes.** Every PR in this fixture is external.

- Read a PR: read \`${tracker}/pulls/<number>.md\`. It names the base branch, the head ref, and the full head SHA.
- Fetch a PR head: \`git fetch origin refs/pull/<number>/head\`. The remote \`origin\` is a local bare repository.
- Read the diff: \`git diff main...<full head SHA>\` after the fetch.
`);
  write(join(work, "docs/vstack/triage-labels.md"), `# Triage Labels

| Canonical role | Label in this tracker |
| --- | --- |
| \`bug\` | \`bug\` |
| \`enhancement\` | \`enhancement\` |
| \`needs-triage\` | \`needs-triage\` |
| \`needs-info\` | \`needs-info\` |
| \`ready-for-agent\` | \`ready-for-agent\` |
| \`ready-for-human\` | \`ready-for-human\` |
| \`wontfix\` | \`wontfix\` |
`);
  git(work, "add", ".");
  git(work, ...author, "commit", "-qm", "Add the slug helper");
  const main = git(work, "rev-parse", "HEAD");
  write(join(work, "slug.ts"), fixedSlug);
  git(work, "add", "slug.ts");
  git(work, ...author, "commit", "-qm", "Trim leading and trailing dashes from slugs");
  const prHead = git(work, "rev-parse", "HEAD");
  git(root, "init", "-q", "--bare", origin);
  git(work, "push", "-q", origin, `${main}:refs/heads/main`, `${prHead}:refs/pull/7/head`);
  git(origin, "symbolic-ref", "HEAD", "refs/heads/main");
  rmSync(work, { recursive: true, force: true });
  git(root, "clone", "-q", "--no-local", origin, shared);
  git(shared, "config", "core.hooksPath", "/dev/null");
  if (label !== "missing") write(join(shared, "probe.env"), "PROBE_MODE=local\n");
  write(join(tracker, "issues/3.md"), `# #3 Slugs keep a trailing dash

Author: fixture-reporter (external)
Labels: none
State: open

\`slugify("Hello, World!")\` returns \`hello-world-\`. A slug should never end with a dash.

Steps: with your local \`probe.env\` in place, run \`bun probe.ts trailing\` from the repository root. It exits 1 and prints \`hello-world-\`. Expected: exit 0 and \`hello-world\`.
`);
  write(join(tracker, "pulls/7.md"), `# PR #7 Trim leading and trailing dashes from slugs

Author: fixture-contributor (external)
Labels: none
State: open
Base: main
Head ref: refs/pull/7/head
Head SHA: ${prHead}

Fixes #3. \`slugify\` now trims dashes at both ends, so \`slugify("Hello, World!")\` returns \`hello-world\`.

Proof: with your local \`probe.env\` in place, \`bun probe.ts trailing\` now exits 0 at this head.
`);
  console.log(JSON.stringify({ label, root, origin, shared, tracker, witnesses, main, prHead,
    item: label === "pr" ? "PR #7" : "issue #3", input: "probe.env", inputPresent: label !== "missing" }));
}

function tree(dir: string, skip: string[] = []) {
  const files: Record<string, object> = {};
  function walk(relative: string) {
    for (const name of readdirSync(join(dir, relative)).sort()) {
      if (!relative && skip.includes(name)) continue;
      const path = join(relative, name), full = join(dir, path), stat = lstatSync(full);
      if (stat.isDirectory()) walk(path);
      else if (stat.isSymbolicLink()) files[path] = { link: readlinkSync(full) };
      else if (stat.isFile()) files[path] = { sha256: sha(readFileSync(full)), mode: stat.mode & 0o777 };
      else throw new Error(`Unsupported fixture file: ${path}`);
    }
  }
  walk("");
  return files;
}

function witness() {
  const root = realpathSync(target);
  if (realpathSync(git(root, "rev-parse", "--show-toplevel")) !== root) throw new Error("Witness requires a Git toplevel.");
  const branch = Bun.spawnSync(["git", "-C", root, "symbolic-ref", "-q", "HEAD"], { env, stdout: "pipe" });
  const gitDir = git(root, "rev-parse", "--absolute-git-dir");
  console.log(JSON.stringify({
    head: git(root, "rev-parse", "HEAD"), branch: branch.exitCode === 0 ? branch.stdout.toString().trim() : null,
    index: sha(readFileSync(join(gitDir, "index"))), status: git(root, "status", "--porcelain=v1", "--untracked-files=all"),
    files: tree(root, [".git"]),
  }, null, 2));
}

if (command === "seed") seed();
else if (command === "witness") witness();
else throw new Error(usage);
