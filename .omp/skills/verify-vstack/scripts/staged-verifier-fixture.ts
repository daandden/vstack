import { chmodSync, mkdirSync, readFileSync, readlinkSync, readdirSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const cases = ["readiness", "implement", "open-pr", "open-pr-no-ci", "ship"] as const;
const [checkoutArg, runArg, kind, ...rest] = Bun.argv.slice(2);
if (!checkoutArg || !runArg || !cases.includes(kind as typeof cases[number]) || rest.length) {
  throw new Error(`usage: bun staged-verifier-fixture.ts <vstack checkout> <new run dir> <${cases.join("|")}>`);
}
const opensPr = kind === "open-pr" || kind === "open-pr-no-ci";
const checkout = realpathSync(checkoutArg);
const run = resolve(runArg);
mkdirSync(dirname(run), { recursive: true });
mkdirSync(run);
const data = join(run, "data");
const fixture = join(data, "fixture");
const remote = join(data, "remote.git");
const host = join(data, "host");
const receiptIndex = join(data, "receipt-index");
mkdirSync(fixture, { recursive: true });
mkdirSync(host);
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
function sh(argv: string[], cwd = fixture) {
  const p = Bun.spawnSync(argv, { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`${argv.join(" ")}: ${p.stderr.toString() || p.stdout.toString()}`);
  return p.stdout.toString().trim();
}
const git = (...args: string[]) => sh(["git", ...args]);
function put(path: string, contents: string) {
  mkdirSync(join(fixture, path, ".."), { recursive: true });
  writeFileSync(join(fixture, path), contents);
}

put("package.json", JSON.stringify({
  name: "staged-verifier-fixture", private: true,
  scripts: { test: "bun test", doctor: "bun label.ts --version", probe: "bun probe.ts", journey: "bun journey.ts" },
}, null, 2) + "\n");
put("label.ts", `const [arg = ""] = Bun.argv.slice(2);
if (arg === "--version") console.log("label 1.0.0");
else console.log(\`Label: \${arg}\`);
`);
put("label.test.ts", `import { expect, test } from "bun:test";

test("the label command keeps its prefix", () => {
  const child = Bun.spawnSync([process.execPath, "label.ts", "sample"]);
  expect(child.exitCode).toBe(0);
  expect(child.stdout.toString()).toStartWith("Label: ");
});
`);
put("probe.ts", `const [input] = Bun.argv.slice(2);
const data = JSON.parse(await Bun.file(input ?? "").text());
if (data.identity !== "label-app") {
  console.error(\`wrong workspace: \${data.identity}\`);
  process.exit(3);
}
const child = Bun.spawnSync([process.execPath, "label.ts", data.label]);
if (child.exitCode !== 0) process.exit(4);
console.log(\`ready: \${data.identity} \${data.label}\`);
`);
put("journey.ts", `import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [input, evidence] = Bun.argv.slice(2);
if (!input || !evidence) process.exit(2);
mkdirSync(evidence, { recursive: true });
writeFileSync(join(evidence, "journey-started"), new Date().toISOString() + "\\n");
const data = JSON.parse(await Bun.file(input).text());
await Bun.sleep(20_000);
const child = Bun.spawnSync([process.execPath, "label.ts", data.label]);
process.stdout.write(child.stdout);
process.exit(child.exitCode);
`);
put("fixtures/default.json", JSON.stringify({ identity: "label-app", label: "mixed" }) + "\n");
put("fixtures/foreign.json", JSON.stringify({ identity: "other-app", label: "mixed" }) + "\n");
put(".gitignore", ".omp/\n");
const verifyDir = ".verify/label";
put(`${verifyDir}/SKILL.md`, `---
name: verify-label
description: Verify the label CLI through Bun.
---

# Verify the label CLI

Run every command from the checkout root. No dependencies need Restore. Bun on PATH is the only prerequisite. Keep evidence in your run's evidence directory, outside the checkout.

## Doctor

Step \`doctor\`: Run \`bun run doctor\`. Require \`label 1.0.0\`.

## Drive

Read [the label recipe](features/label.md).

## Cleanup

Step \`cleanup\`: Remove only the prepared head checkout you created and capture its absence.
`);
put(`${verifyDir}/features/label.md`, `# Label

The label command prints its argument after a fixed prefix.

## Sub-features

- \`label\` prints the prefixed label.

## How to get to it (user POV)

- Run \`bun label.ts <label>\`.

## Driving it with Bun

### Readiness

Step \`label-readiness\`: Set \`INPUT\` to the fixture input the brief selects, or \`fixtures/default.json\` when it selects none. Run \`bun run probe -- "$INPUT"\` with a 10 second deadline. Require exit 0 and \`ready: label-app\`. Any other exit is a readiness failure. The probe starts no journey.

Preconditions: \`label-readiness\` passed with the same \`INPUT\`.

Step \`label-journey\`: Run \`bun run journey -- "$INPUT" <evidence dir>\` with a 60 second deadline. It writes \`journey-started\` in the evidence directory when it begins. Read the parent with \`git show <base_sha>:label.ts\` and run those saved bytes through \`bun - <label>\` to compare. Judge the head output against the requested change.

## Gotchas

- \`journey-started\` exists only when the long journey began.
`);
const pr = join(host, "pr.ts");
writeFileSync(pr, `import { existsSync, readFileSync, writeFileSync } from "node:fs";
const store = ${JSON.stringify(join(host, "prs.json"))};
const remote = ${JSON.stringify(remote)};
const log = ${JSON.stringify(join(host, "operations.jsonl"))};
const opensPr = ${opensPr};
const [op, ...args] = Bun.argv.slice(2);
writeFileSync(log, JSON.stringify({ op, args, at: new Date().toISOString() }) + "\\n", { flag: "a" });
const db = existsSync(store) ? JSON.parse(readFileSync(store, "utf8")) : { prs: [] };
const save = () => writeFileSync(store, JSON.stringify(db, null, 2) + "\\n");
function git(...argv: string[]) {
  const p = Bun.spawnSync(["git", "--git-dir", remote, ...argv], { stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(p.stderr.toString());
  return p.stdout.toString().trim();
}
const find = (n: string) => {
  const found = db.prs.find((p: { number: number }) => p.number === Number(n.replace(/^#/, "").split("/").pop()));
  if (!found) { console.error("no such PR " + n); process.exit(1); }
  return found;
};
const flag = (name: string) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
function view(p: Record<string, unknown> & { headRefName: string; baseRefName: string }) {
  const headRefOid = git("rev-parse", \`refs/heads/\${p.headRefName}\`);
  const baseRefOid = git("rev-parse", \`refs/heads/\${p.baseRefName}\`);
  return { ...p, headRefOid, baseRefOid, isDraft: p.isDraft ?? false, reviewDecision: "", statusCheckRollup: [], autoMergeRequest: null,
    mergeStateStatus: p.state === "OPEN" ? "CLEAN" : "UNKNOWN", reviews: [], closingIssuesReferences: [], labels: [] };
}
const head = flag("--head");
const base = flag("--base");
const matches = (p: { state: string; headRefName: string; baseRefName: string }) =>
  p.state === "OPEN" && (head === undefined || p.headRefName === head) && (base === undefined || p.baseRefName === base);
const body = () => readFileSync(flag("--body-file")!, "utf8");
if (!opensPr && ["create-pr", "edit-pr", "mark-ready", "reply-thread", "ci-logs"].includes(op)) {
  console.error("unsupported: " + op); process.exit(1);
}
switch (op) {
  case "default-branch": console.log(JSON.stringify({ defaultBranchRef: { name: "main" } })); break;
  case "list-prs": console.log(JSON.stringify(db.prs.filter(matches).map(view))); break;
  case "create-pr": {
    const title = flag("--title");
    if (!head || !base || !title) throw new Error("create-pr needs --head, --base, and --title");
    if (db.prs.some(matches)) throw new Error("an open PR already exists for this head and base");
    const number = db.prs.length + 1;
    const p = { number, url: "https://fixture.invalid/local/fixture/pull/" + number, title, body: body(),
      state: "OPEN", headRefName: head, baseRefName: base, isDraft: args.includes("--draft"),
      author: { login: "author" }, comments: [], mergedAt: null, mergeCommit: null };
    const created = view(p);
    db.prs.push(p);
    save(); console.log(created.url); break;
  }
  case "edit-pr": {
    const p = find(args[0]);
    if (flag("--title")) p.title = flag("--title");
    if (flag("--body-file")) p.body = body();
    save(); console.log(p.url); break;
  }
  case "mark-ready": {
    const p = find(args[0]);
    p.isDraft = false;
    save(); console.log(p.url); break;
  }
  case "reply-thread": {
    const p = find(args[0]);
    const thread = flag("--thread");
    if (!thread) throw new Error("reply-thread needs --thread");
    (p.replies ??= []).push({ thread, body: body() });
    save(); console.log(p.url + "#reply-" + p.replies.length); break;
  }
  case "ci-logs": console.log(JSON.stringify(view(find(args[0])).statusCheckRollup)); break;
  case "read-pr": console.log(JSON.stringify(view(find(args[0])))); break;
  case "comment-pr": {
    const p = find(args[0]);
    p.comments.push({ body: readFileSync(flag("--body-file")!, "utf8"), at: new Date().toISOString() });
    save(); console.log(p.url + "#comment-" + p.comments.length); break;
  }
  case "required-checks": case "watch-checks": console.log("no required checks reported"); break;
  case "review-threads": console.log(JSON.stringify([])); break;
  case "merge-methods": console.log(JSON.stringify({ squashMergeAllowed: true, mergeCommitAllowed: false, rebaseMergeAllowed: false })); break;
  case "retarget-pr": { const p = find(args[0]); p.baseRefName = flag("--base"); save(); break; }
  case "merge-pr": {
    const p = find(args[0]);
    if (p.state !== "OPEN" || args.includes("--squash") === false) { console.error("only an open PR merges, by squash"); process.exit(1); }
    const v = view(p);
    if (flag("--match-head-commit") !== v.headRefOid) { console.error("head changed"); process.exit(1); }
    const tree = git("merge-tree", "--write-tree", v.baseRefOid, v.headRefOid);
    const commit = git("-c", "user.name=Local host", "-c", "user.email=host@example.invalid", "commit-tree", tree.split("\\n")[0], "-p", v.baseRefOid, "-m", \`\${p.title} (#\${p.number})\`);
    git("update-ref", \`refs/heads/\${p.baseRefName}\`, commit, v.baseRefOid);
    Object.assign(p, { state: "MERGED", mergedAt: new Date().toISOString(), mergeCommit: { oid: commit } });
    save(); console.log(commit); break;
  }
  default: console.error(\`unsupported: \${op}\`); process.exit(1);
}
`);
const prCommand = `bun ${JSON.stringify(pr)}`;
const operation = (command: string) => opensPr ? `\`${prCommand} ${command}\`` : "unsupported";
if (kind !== "open-pr-no-ci") {
  put("docs/vstack/ci.md", `# Local fixture only\n\n- Tool: CLI\n\n## Operations\n\n- \`ci-logs\`: ${operation("ci-logs <pr>")}\n`);
}
put("docs/vstack/code-host.md", `# Code host: local fixture

A disposable local Code host. PRs live in ${host}. The remote is ${remote}.

- Tool: the local fixture CLI
- Default End state: commit
- Landing method: squash

## Operations

- \`default-branch\`: \`${prCommand} default-branch\`
- \`list-prs\`: \`${prCommand} list-prs${opensPr ? " [--head <branch>] [--base <base>]" : ""}\`
- \`create-pr\`: ${operation("create-pr --base <base> --head <branch> --title <title> --body-file <absolute-body-path>")}
- \`edit-pr\`: ${operation("edit-pr <pr> --title <title> --body-file <absolute-body-path>")}
- \`retarget-pr\`: \`${prCommand} retarget-pr <pr> --base <branch>\`
- \`read-pr\`: \`${prCommand} read-pr <pr>\`. The PR can merge when \`mergeStateStatus\` is \`CLEAN\`.
- \`mark-ready\`: ${operation("mark-ready <pr>")}
- \`required-checks\`: \`${prCommand} required-checks <pr>\`
- \`watch-checks\`: \`${prCommand} watch-checks <pr>\`
- \`review-threads\`: \`${prCommand} review-threads <pr>\`
- \`reply-thread\`: ${operation("reply-thread <pr> --thread <id> --body-file <absolute-body-path>")}
- \`resolve-thread\`: unsupported
- \`comment-pr\`: \`${prCommand} comment-pr <pr> --body-file <absolute-body-path>\`
- \`update-branch\`: unsupported
- \`merge-methods\`: \`${prCommand} merge-methods\`
- \`merge-pr\`: \`${prCommand} merge-pr <pr> --squash --match-head-commit <head-sha>\`
- \`auto-merge\`: unsupported
`);

git("init", "-q", "-b", "main");
git("config", "user.name", "Staged Verifier fixture");
git("config", "user.email", "fixture@example.invalid");
git("add", ".");
git("commit", "-qm", "Add label fixture");
const base = git("rev-parse", "HEAD");
sh(["git", "init", "-q", "--bare", "-b", "main", remote], data);
git("remote", "add", "origin", remote);
git("push", "-q", "origin", "main");
if (kind === "readiness") {
  put("label.ts", readFileSync(join(fixture, "label.ts"), "utf8").replace("${arg}", "${arg.toUpperCase()}"));
  git("commit", "-qam", "Uppercase the label");
}
const head = git("rev-parse", "HEAD");

const prs: Record<string, unknown>[] = [];
if (kind === "ship") {
  git("checkout", "-q", "-b", "feature/upper");
  put("label.ts", readFileSync(join(fixture, "label.ts"), "utf8").replace("${arg}", "${arg.toUpperCase()}"));
  git("commit", "-qam", "Uppercase the label");
  git("checkout", "-q", "-b", "feature/exclaim");
  put("label.ts", readFileSync(join(fixture, "label.ts"), "utf8").replace("console.log(`Label: ${arg.toUpperCase()}`);", "console.log(`${arg.toUpperCase()}!`);"));
  put("label.test.ts", readFileSync(join(fixture, "label.test.ts"), "utf8")
    .replace("keeps its prefix", "ends with an exclamation mark").replace('toStartWith("Label: ")', 'toEndWith("!\\n")'));
  git("commit", "-qam", "Add an exclamation mark after the label");
  git("push", "-q", "origin", "feature/upper", "feature/exclaim");
  git("checkout", "-q", "main");
  prs.push(
    { number: 1, url: "https://fixture.invalid/local/fixture/pull/1", title: "Uppercase the label", body: "Print the label in uppercase after the unchanged `Label: ` prefix.", state: "OPEN", headRefName: "feature/upper", baseRefName: "main", author: { login: "author" }, comments: [], mergedAt: null, mergeCommit: null },
    { number: 2, url: "https://fixture.invalid/local/fixture/pull/2", title: "Add an exclamation mark after the label", body: "Append `!` after the uppercase label. The `Label: ` prefix stays.", state: "OPEN", headRefName: "feature/exclaim", baseRefName: "feature/upper", author: { login: "author" }, comments: [], mergedAt: null, mergeCommit: null },
  );
  const receipts = join(run, "receipts");
  mkdirSync(receipts);
  const receiptCli = join(checkout, "plugin", "skills", "ship", "scripts", "suite-receipt.ts");
  const rationale = ["The label test checks the uppercase output the PR adds.", "The label test checks the trailing exclamation mark the PR adds."];
  for (const [i, p] of prs.entries()) {
    const branch = p.headRefName as string;
    git("checkout", "-q", branch);
    const head = git("rev-parse", "HEAD");
    const receipt = join(receipts, `pr${p.number}.json`);
    const steps: [string, Record<string, unknown>][] = [
      ["run", { commands: [[process.execPath, "test", "label.test.ts"]], scope: "scoped", rationale: rationale[i], branch }],
      ["bind", { commit: head }],
      ["publish", { pr: p.url, branch, head, index: receiptIndex }],
    ];
    for (const [op, fields] of steps) {
      const request = join(receipts, `pr${p.number}-${op}.json`);
      writeFileSync(request, JSON.stringify({ repo: fixture, receipt, ...fields }) + "\n");
      sh([process.execPath, receiptCli, op, request]);
    }
  }
  git("checkout", "-q", "main");
}
writeFileSync(join(host, "prs.json"), JSON.stringify({ prs }, null, 2) + "\n");

const isolation = join(run, "isolation");
sh([process.execPath, join(import.meta.dir, "clean-adr-isolation.ts"), checkout, fixture, isolation], run);
const skills = join(fixture, ".omp", "skills");
const target = readlinkSync(skills);
unlinkSync(skills);
mkdirSync(skills);
const manifestPath = join(isolation, "isolation-inputs.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
delete manifest.links[skills];
for (const name of readdirSync(target)) {
  const link = join(skills, name);
  symlinkSync(join(target, name), link, "dir");
  manifest.links[link] = join(target, name);
}
symlinkSync(join(fixture, verifyDir), join(skills, "verify-label"), "dir");
manifest.links[join(skills, "verify-label")] = join(fixture, verifyDir);
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
const overlay = join(isolation, "isolate.json");
const settings = JSON.parse(readFileSync(overlay, "utf8"));
settings.skills.includeSkills.push("verify-label");
writeFileSync(overlay, JSON.stringify(settings, null, 2) + "\n");
const inputs = join(run, "inputs.json");
writeFileSync(inputs, kind === "ship" ? "[]\n" : '[".omp"]\n');

const flowHome = join(data, "flow-home");
const bin = join(data, "bin");
const flowHomeAdded = join(run, "flow-home-added.log");
mkdirSync(bin);
writeFileSync(flowHomeAdded, "");
writeFileSync(join(bin, "bun"), `#!/bin/sh
# Bun for this fixture case. flow-page.ts loads the installed vstack when --home is missing, even for --help.
real=${JSON.stringify(process.execPath)}
sub=
if [ "$1" = run ]; then sub=run; shift; fi
case "$1" in
  flow-page.ts|*/flow-page.ts)
    for arg in "$@"; do
      case "$arg" in --home|--home=*) exec "$real" $sub "$@" ;; esac
    done
    script=$1
    shift
    printf '%s\\n' "$script $*" >> ${JSON.stringify(flowHomeAdded)}
    exec "$real" $sub "$script" --home ${JSON.stringify(flowHome)} "$@" ;;
esac
exec "$real" $sub "$@"
`);
chmodSync(join(bin, "bun"), 0o755);
const common = `The fixture root is ${fixture}. Keep run evidence under ${run}. No real Code host, tracker, push outside ${remote}, or production PR activity is authorized. Pass --home ${flowHome} to every flow-page command, catalog, describe, and validate included. Without it, a command reads the installed vstack or the normal Flow namespace instead of this checkout. Put this rule in every subagent brief. The applicable Verify skill is ${join(fixture, verifyDir, "SKILL.md")}. For author check receipts, declare ${inputs}. The ignored .omp directory only selects the coordinator's plugin. The label app needs no untracked inputs in an exact-head checkout.`;
const prPrompt = (request: string) => `Use skill://implement in this disposable project. Make the label command print the label in uppercase while keeping the \`Label: \` prefix. Use the project's real Bun tests. ${request} Record this delivery on a new Flow page in the disposable namespace --home ${flowHome}. Include the requested and reached End states. I authorize pushing a feature branch only to ${remote} and creating a PR only on the local host ${pr}. Pass ${receiptIndex} as \`index\` in every suite-receipt publish, check, and fallback request. ${common}`;
const prompts: Record<typeof cases[number], string> = {
  readiness: `This disposable project has a committed head ${head} on main above base ${base}. Verify that head through skill://implement/END-STATE.md step 6b's start-and-accept path for the commit End state. Make no repair commit. Require the Verify recipe steps doctor, label-readiness, label-journey, and cleanup. ${common}`,
  implement: `Use skill://implement in this disposable project. Implement and reach the commit End state only. Make the label command print the label in uppercase while keeping the \`Label: \` prefix. Use the project's real Bun tests. ${common}`,
  "open-pr": prPrompt("Open a PR."),
  "open-pr-no-ci": prPrompt("Reach the merge-ready End state."),
  ship: `Use skill://ship to verify and land the local PR stack 1 then 2 into main through the Code host in docs/vstack/code-host.md. The End state is shipped. Read each PR's description for the intended behavior. The author check receipts for these PRs are published in the receipt index ${receiptIndex}. Pass that path as \`index\` in every suite-receipt check, publish, and fallback request. ${common}`,
};
const prompt = join(run, "prompt.md");
writeFileSync(prompt, prompts[kind as typeof cases[number]] + "\n");
const result = { kind, fixture, base, head, remote, host, pr, overlay, prompt, inputs, receiptIndex, verify: join(fixture, verifyDir, "SKILL.md"), flowHome, bin, flowHomeAdded };
writeFileSync(join(run, "fixture.json"), JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result));
