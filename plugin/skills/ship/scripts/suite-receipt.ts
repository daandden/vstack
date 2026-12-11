import { createHash, randomUUID } from "node:crypto";
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { readInputs, refuseCommittedOverlap } from "../../vstack-worktree/scripts/inputs.ts";

type Request = Record<string, unknown>;
type Reviewed = { from_tree: string; to_tree: string; typecheck: string; tests: string[] };
type Advance = { commit: string; kind: "scoped"; reviewed: Reviewed } | { commit: string; kind: "base-update"; base: string; evidence: string };
type Receipt = {
  version: 1;
  result: "passed" | "failed" | "unavailable";
  tested_tree: string;
  start_commit: string;
  local_branch?: string;
  lineage: { branch: string; pr?: string };
  command: string[];
  stdout: string;
  stderr: string;
  exit_code: number;
  bound_commit?: string;
  reviewed?: Reviewed;
  later_commits: Advance[];
};

const object = (value: unknown, field: string): Request => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Set ${field} to an object.`);
  return value as Request;
};
function text(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) throw new Error(`Set ${field} to a nonempty string.`);
  return value;
}
function absolute(value: unknown, field: string): string {
  const path = text(value, field);
  if (!isAbsolute(path)) throw new Error(`Set ${field} to an absolute path.`);
  return path;
}
function existingEvidence(value: unknown, field: string): string {
  const path = absolute(value, field);
  if (!existsSync(path) || !lstatSync(path).isFile()) throw new Error(`Missing ${field} evidence at ${path}.`);
  return path;
}
function argv(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`Set ${field} to a nonempty array.`);
  return value.map(item => text(item, field));
}
function oid(value: unknown, field: string): string {
  const id = text(value, field);
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(id)) throw new Error(`Set ${field} to a full Git object ID.`);
  return id;
}
function prId(value: unknown): string {
  const id = text(value, "pr");
  const parsed = new URL(id);
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash ||
      parsed.pathname.split("/").filter(Boolean).length < 3) throw new Error("Set pr to the full observed PR URL without credentials, query, or fragment.");
  return `${parsed.origin}${parsed.pathname.replace(/\/$/, "")}`;
}
function readJSON(path: string): Request {
  return object(JSON.parse(readFileSync(path, "utf8")), path);
}
function writeJSON(path: string, data: unknown, fresh = false) {
  mkdirSync(dirname(path), { recursive: true });
  const bytes = JSON.stringify(data, null, 2) + "\n";
  if (fresh) return writeFileSync(path, bytes, { flag: "wx", mode: 0o600 });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, bytes, { flag: "wx", mode: 0o600 });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

const gitEnv: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" };
const localEnv = Bun.spawnSync(["git", "rev-parse", "--local-env-vars"]);
if (localEnv.exitCode === 0) for (const key of localEnv.stdout.toString().trim().split("\n")) delete gitEnv[key];
function gitProcess(repo: string, args: string[], index?: string) {
  return Bun.spawnSync(["git", "-C", repo, ...args], { env: index ? { ...gitEnv, GIT_INDEX_FILE: index } : gitEnv });
}
function git(repo: string, args: string[], index?: string) {
  const p = gitProcess(repo, args, index);
  if (p.exitCode !== 0) throw new Error(`git ${args[0]}: ${p.stderr.toString().trim() || p.stdout.toString().trim() || `exit ${p.exitCode}`}`);
  return p.stdout.toString().trim();
}
function commit(repo: string, value: unknown, field: string): string {
  const sha = oid(value, field);
  if (git(repo, ["rev-parse", "--verify", `${sha}^{commit}`]) !== sha) throw new Error(`Fetch the exact ${field} commit ${sha}.`);
  return sha;
}
const tree = (repo: string, sha: string) => git(repo, ["rev-parse", `${sha}^{tree}`]);
function ancestor(repo: string, from: string, to: string) {
  const p = gitProcess(repo, ["merge-base", "--is-ancestor", from, to]);
  if (p.exitCode !== 0) throw new Error(p.exitCode === 1 ? `${from} is not an ancestor of ${to}.` : p.stderr.toString().trim());
}
const names = (output: string) => output ? output.slice(0, -1).split("\0") : [];
const inside = (parent: string, path: string) => path.startsWith(parent + sep);
function outside(repo: string, value: unknown, field: string) {
  const path = resolve(absolute(value, field));
  let parent = dirname(path);
  while (!existsSync(parent)) parent = dirname(parent);
  const existing = existsSync(path) ? realpathSync(path) : realpathSync(parent);
  if (path === repo || inside(repo, path) || existing === repo || inside(repo, existing)) {
    throw new Error(`Keep ${field} outside the checkout.`);
  }
  return path;
}
function snapshot(repo: string, scratch: string, inputs: string[], exact = false) {
  const work = mkdtempSync(join(scratch, ".suite-index-"));
  const index = join(work, "index");
  try {
    const indexed = git(repo, ["write-tree"]);
    refuseCommittedOverlap(names(git(repo, ["ls-tree", "-rz", "--name-only", indexed])), inputs);
    const exclusions = inputs.map(input => `:(top,exclude,literal)${input}`);
    const unignored = inputs.filter(input => {
      const check = gitProcess(repo, ["check-ignore", "-q", "--", `./${input}`]);
      if (check.exitCode !== 0 && check.exitCode !== 1) throw new Error(`git check-ignore ${input}: ${check.stderr.toString().trim()}`);
      return check.exitCode === 1;
    });
    git(repo, ["read-tree", indexed], index);
    git(repo, ["add", "-A", "--", ".", ...unignored.map(input => `:(top,exclude,literal)${input}`)], index);
    const tested = git(repo, ["write-tree"], index);
    const paths = names(git(repo, ["ls-tree", "-rz", tested]));
    const source = new Set(paths.map(row => row.slice(row.indexOf("\t") + 1)));
    for (const row of paths) {
      const path = row.slice(row.indexOf("\t") + 1);
      if (row.startsWith("160000 ")) throw new Error(`Cannot attest nested Git source at ${path}.`);
      if (!row.startsWith("120000 ")) continue;
      const target = realpathSync(join(repo, path));
      const relative = target.slice(repo.length + 1);
      if (!inside(repo, target) || (!source.has(relative) && !paths.some(entry => entry.slice(entry.indexOf("\t") + 1).startsWith(`${relative}/`)))) {
        throw new Error(`Source link ${path} does not resolve to the tested tree.`);
      }
    }
    function inspectInput(path: string) {
      const stat = lstatSync(path);
      if (stat.isSymbolicLink() && !inside(repo, realpathSync(path))) throw new Error(`Runtime input link escapes the suite checkout: ${path}.`);
      if (stat.isDirectory()) for (const entry of readdirSync(path)) inspectInput(join(path, entry));
    }
    for (const input of inputs) {
      const path = join(repo, input);
      if (exact) inspectInput(path);
      else lstatSync(path);
    }
    const ignored = names(git(repo, ["ls-files", "--others", "--ignored", "--exclude-standard", "-z", "--", ".", ...exclusions]));
    if (ignored.length) throw new Error(`Undeclared ignored input ${ignored[0]} could change suite behavior.`);
    return tested;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function passing(path: string): Receipt {
  const data = readJSON(path);
  if (data.version !== 1 || data.result !== "passed" || data.exit_code !== 0) throw new Error("Suite receipt did not pass.");
  oid(data.tested_tree, "tested_tree");
  oid(data.start_commit, "start_commit");
  const lineage = object(data.lineage, "lineage");
  text(lineage.branch, "lineage.branch");
  existingEvidence(data.stdout, "suite stdout");
  existingEvidence(data.stderr, "suite stderr");
  if (!Array.isArray(data.later_commits)) throw new Error("Missing suite receipt commit history.");
  return data as unknown as Receipt;
}
function review(value: unknown, from: string, to: string): Reviewed {
  const r = object(value, "reviewed");
  if (r.from_tree !== from || r.to_tree !== to) throw new Error("Scoped checks must cover the change from the tested tree to the committed tree.");
  return { from_tree: from, to_tree: to, typecheck: existingEvidence(r.typecheck, "typecheck"),
    tests: argv(r.tests, "covering tests").map(path => existingEvidence(path, "covering test")) };
}
function validateBinding(repo: string, receipt: Receipt) {
  const bound = commit(repo, receipt.bound_commit, "bound_commit");
  ancestor(repo, commit(repo, receipt.start_commit, "start_commit"), bound);
  const boundTree = tree(repo, bound);
  if (boundTree !== receipt.tested_tree) review(receipt.reviewed, receipt.tested_tree, boundTree);
  return bound;
}

async function runSuite(repo: string, path: string, request: Request, head?: string) {
  if (existsSync(path)) throw new Error(`Suite receipt already exists at ${path}. Use a fresh attempt path.`);
  const command = argv(request.command, "command argv");
  const branch = text(request.branch, "branch");
  const localBranch = head ? undefined : text(request.local_branch ?? branch, "local_branch");
  const inputs = request.inputs === undefined ? [] : readInputs(absolute(request.inputs, "inputs"));
  if (localBranch && git(repo, ["symbolic-ref", "--short", "HEAD"]) !== localBranch) throw new Error(`Suite must run on the recorded branch ${localBranch}.`);
  const start = git(repo, ["rev-parse", "HEAD"]);
  mkdirSync(dirname(path), { recursive: true });
  const tested = snapshot(repo, dirname(path), inputs, head !== undefined);
  if (head && (start !== head || tested !== tree(repo, head))) throw new Error(`Suite inputs are not the observed PR head ${head}.`);
  const stdout = `${path}.stdout`, stderr = `${path}.stderr`;
  const out = openSync(stdout, "wx", 0o600);
  let exit_code: number;
  try {
    const err = openSync(stderr, "wx", 0o600);
    try {
      exit_code = await Bun.spawn(command, { cwd: repo, env: gitEnv, stdin: "ignore", stdout: out, stderr: err }).exited;
    } finally {
      closeSync(err);
    }
  } finally {
    closeSync(out);
  }
  let problem: string | undefined;
  try {
    if (git(repo, ["rev-parse", "HEAD"]) !== start ||
        (localBranch && git(repo, ["symbolic-ref", "--short", "HEAD"]) !== localBranch) ||
        snapshot(repo, dirname(path), inputs, head !== undefined) !== tested) problem = "Suite inputs changed during the run.";
  } catch (error) {
    problem = String(error);
  }
  const record: Receipt = {
    version: 1, result: problem ? "unavailable" : exit_code === 0 ? "passed" : "failed", tested_tree: tested,
    start_commit: start, lineage: { branch, ...(head ? { pr: prId(request.pr) } : {}) },
    ...(localBranch ? { local_branch: localBranch } : {}),
    command, stdout, stderr, exit_code, later_commits: [],
    ...(head && !problem && exit_code === 0 ? { bound_commit: head } : {}),
  };
  writeJSON(path, record, true);
  return { ok: record.result === "passed", receipt: path, record, ...(problem ? { error: problem } : {}) };
}

async function fallback(repo: string, path: string, request: Request) {
  const head = commit(repo, request.head, "head");
  const pr = prId(request.pr);
  const checkout = outside(repo, request.checkout, "checkout record");
  const inputs = absolute(request.inputs, "inputs");
  const tool = resolve(import.meta.dir, "../../vstack-worktree/scripts/worktree.ts");
  function view(operation: string, args: string[]) {
    const child = Bun.spawnSync([process.execPath, tool, operation, "--record", checkout, ...args],
      { cwd: repo, env: gitEnv, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    if (child.exitCode !== 0) throw new Error(child.stdout.toString().trim() || child.stderr.toString().trim() || `Could not ${operation} the suite checkout.`);
    return object(JSON.parse(child.stdout.toString()), "suite checkout record");
  }
  const opened = view("open", ["--repo", repo, "--purpose", "ship-suite", "--commit", head, "--inputs", inputs]);
  let suite: Awaited<ReturnType<typeof runSuite>>;
  let closed = opened;
  let cleanup_error: string | undefined;
  try {
    const clean = realpathSync(absolute(opened.path, "suite checkout path"));
    if (clean === repo || inside(repo, clean) || inside(clean, repo)) throw new Error("Suite checkout is not an independent exact-head view.");
    suite = await runSuite(clean, path, request, head);
  } finally {
    try {
      closed = view("remove", []);
    } catch (error) {
      cleanup_error = String(error);
      writeJSON(`${checkout}.cleanup-error.json`, { cleanup_error }, true);
    }
  }
  if (suite.ok) publish(repo, path, { ...request, pr, head });
  return { ...suite, checkout: closed, cleanup_error };
}

function indexedPath(request: Request, pr: string) {
  const index = request.index === undefined ? join(homedir(), ".vstack", "suite-receipts") : absolute(request.index, "index");
  return join(index, `${createHash("sha256").update(pr).digest("hex")}.json`);
}
function publish(repo: string, path: string, request: Request) {
  const pr = prId(request.pr);
  const branch = text(request.branch, "branch");
  const head = commit(repo, request.head, "head");
  const record = passing(path);
  if (record.lineage.pr && record.lineage.pr !== pr) throw new Error("Suite receipt belongs to another PR.");
  record.lineage.pr = pr;
  validateLineage(repo, record, pr, branch, head);
  const pointer = outside(repo, indexedPath(request, pr), "PR receipt index");
  writeJSON(path, record);
  writeJSON(pointer, { receipt: path });
  return { ok: true, receipt: path, record };
}

function validateLineage(repo: string, record: Receipt, pr: string | undefined, branch: string, head: string) {
  if (record.lineage.pr !== pr || record.lineage.branch !== branch) throw new Error("Suite receipt is for another PR or branch lineage.");
  const bound = validateBinding(repo, record);
  ancestor(repo, bound, head);
  if (head === bound) return;
  const advances = new Map(record.later_commits.map(event => [event.commit, event]));
  let current = head;
  while (current !== bound) {
    const event = advances.get(current);
    if (!event) throw new Error(`Unrecorded commit ${current} after the suite binding.`);
    current = validateAdvance(repo, event, current);
  }
}
function validateAdvance(repo: string, event: Advance, current: string): string {
  const [, parent, second, extra] = git(repo, ["rev-list", "--parents", "-n", "1", current]).split(" ");
  if (!parent || extra) throw new Error("Later suite receipt history requires a normal commit or a two-parent base update.");
  if (event.kind === "scoped" && !second) {
    review(event.reviewed, tree(repo, parent), tree(repo, current));
  } else if (event.kind === "base-update" && second && second === event.base) {
    existingEvidence(event.evidence, "conflict-free Code host update and readback");
    const merge = gitProcess(repo, ["merge-tree", "--write-tree", parent, second]);
    if (merge.exitCode !== 0 || merge.stdout.toString().trim() !== tree(repo, current)) {
      throw new Error("Base update is not the conflict-free merge of the recorded head and base.");
    }
  } else throw new Error("Later change is neither a scoped-checked commit nor a conflict-free base update.");
  return parent;
}

try {
  const [operation, requestPath, ...extra] = process.argv.slice(2);
  if (!operation || !requestPath || extra.length) throw new Error("Use suite-receipt.ts <run|bind|publish|advance|check|fallback> <request.json>.");
  const request = readJSON(requestPath);
  const repo = realpathSync(absolute(request.repo, "repo"));
  if (realpathSync(git(repo, ["rev-parse", "--show-toplevel"])) !== repo) throw new Error("Set repo to the Shared Git toplevel.");
  const path = () => outside(repo, request.receipt, "receipt");
  let result;
  if (operation === "run") result = await runSuite(repo, path(), request);
  else if (operation === "fallback") result = await fallback(repo, path(), request);
  else if (operation === "bind") {
    const receipt = path();
    const record = passing(receipt);
    const bound = commit(repo, request.commit, "commit");
    if (record.bound_commit && record.bound_commit !== bound) throw new Error("Suite receipt is already bound to another commit.");
    if (git(repo, ["rev-parse", `refs/heads/${record.local_branch ?? record.lineage.branch}`]) !== bound) throw new Error("Bind to the recorded branch tip.");
    const boundTree = tree(repo, bound);
    if (boundTree !== record.tested_tree) {
      if (request.reviewed === undefined) throw new Error("Commit differs from the tested tree. Supply scoped-check evidence or bind the exact tested tree.");
      record.reviewed = review(request.reviewed, record.tested_tree, boundTree);
    }
    record.bound_commit = bound;
    validateBinding(repo, record);
    writeJSON(receipt, record);
    result = { ok: true, receipt, record };
  } else if (operation === "publish") result = publish(repo, path(), request);
  else if (operation === "check" || operation === "advance") {
    const pr = operation === "advance" && request.pr === undefined ? undefined : prId(request.pr);
    if (!pr && request.receipt === undefined) throw new Error("Set receipt when recording a commit before the PR opens.");
    const receipt = request.receipt === undefined
      ? outside(repo, readJSON(indexedPath(request, pr!)).receipt, "indexed receipt") : path();
    const record = passing(receipt);
    const branch = text(request.branch, "branch");
    const head = commit(repo, request.head, "head");
    if (operation === "advance") {
      const previous = commit(repo, request.previous, "previous");
      if (request.kind !== "base-update" && request.kind !== "scoped") throw new Error("Set kind to scoped or base-update.");
      validateLineage(repo, record, pr, branch, previous);
      const event: Advance = request.kind === "base-update"
        ? { commit: head, kind: "base-update", base: commit(repo, request.base, "base"), evidence: existingEvidence(request.evidence, "Code host update and readback") }
        : { commit: head, kind: "scoped", reviewed: review(request.reviewed, tree(repo, previous), tree(repo, head)) };
      if (validateAdvance(repo, event, head) !== previous) throw new Error("Change does not extend the previously observed PR head.");
      if (record.later_commits.some(change => change.commit === head)) throw new Error("Suite receipt already records this later commit.");
      record.later_commits.push(event);
      writeJSON(receipt, record);
    }
    validateLineage(repo, record, pr, branch, head);
    result = { ok: true, author_suite: { receipt, tested_tree: record.tested_tree }, record };
  } else throw new Error(`Unknown suite receipt command: ${operation}.`);
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 2;
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 2;
}
