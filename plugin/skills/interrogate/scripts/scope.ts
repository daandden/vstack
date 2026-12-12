import { createHash } from "node:crypto";
import { chmodSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, sep } from "node:path";

type FileState = { kind: "file" | "link"; mode: number; oid: string };
type Entry = { path: string; state: FileState | null; inHead?: true };
type Snapshot = { shared: string; head: string; index: string; patch: string; untracked: string[]; entries: Entry[] };
type Topology = { paths: ReadonlySet<string>; directories: ReadonlySet<string> };

const sameFileState = (a: FileState | null, b: FileState | null) =>
  a?.kind === b?.kind && a?.mode === b?.mode && a?.oid === b?.oid;

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
Object.assign(env, { GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1", GIT_TERMINAL_PROMPT: "0" });
const decode = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const validOid = (oid: string, length: number) => typeof oid === "string" && oid.length === length && /^[a-f0-9]+$/.test(oid);

function git(repo: string, args: string[], stdin?: Uint8Array) {
  const result = Bun.spawnSync(["git", "-C", repo, ...args], { env, stdin, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString().trim() || `git ${args[0]} failed`);
  return result.stdout;
}

function gitLine(repo: string, ...args: string[]) { return decode(git(repo, args)).replace(/\n$/, ""); }

function toplevel(path: string) {
  if (!isAbsolute(path)) throw new Error("An absolute Git toplevel is required.");
  const root = realpathSync(path);
  if (realpathSync(gitLine(root, "rev-parse", "--show-toplevel")) !== root) throw new Error("The path must name its Git toplevel.");
  return root;
}

const inside = (path: string, root: string) => path === root || path.startsWith(root + sep);
const overlaps = (a: string, b: string) => inside(a, b) || inside(b, a);

function safeParts(path: string) {
  if (typeof path !== "string" || isAbsolute(path) || path.includes("\0") ||
      path.split("/").some(part => !part || part === "." || part === ".." || part.toLowerCase() === ".git")) {
    throw new Error(`Unsafe scope path ${JSON.stringify(path)}`);
  }
  return path.split("/");
}

function scopeTopology(paths: ReadonlySet<string>): Topology {
  const directories = new Set<string>();
  for (const path of paths) {
    for (let parent = dirname(path); parent !== "." && !directories.has(parent); parent = dirname(parent)) {
      directories.add(parent);
    }
  }
  return { paths, directories };
}

function scopeFile(repo: string, path: string, topology: Topology, createParents = false) {
  const parts = safeParts(path);
  let ancestor = "";
  for (const part of parts.slice(0, -1)) {
    ancestor = ancestor ? `${ancestor}/${part}` : part;
    const parent = join(repo, ancestor);
    const stat = lstatSync(parent, { throwIfNoEntry: false });
    if (!stat) {
      if (!createParents) return null;
      mkdirSync(parent);
    } else if (!stat.isDirectory()) {
      if (!createParents && topology.paths.has(ancestor) && (stat.isFile() || stat.isSymbolicLink())) return null;
      throw new Error(`Unsafe scope parent for ${JSON.stringify(path)}`);
    }
  }
  return join(repo, path);
}

function blobOid(bytes: Uint8Array, head: string) {
  return createHash(head.length === 40 ? "sha1" : "sha256").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

function observe(repo: string, path: string, head: string, topology: Topology) {
  const full = scopeFile(repo, path, topology);
  if (!full) return null;
  const stat = lstatSync(full, { throwIfNoEntry: false });
  if (!stat || (stat.isDirectory() && topology.directories.has(path))) return null;
  if (!stat.isFile() && !stat.isSymbolicLink()) throw new Error(`Unsupported scope file type at ${JSON.stringify(path)}`);
  const kind = stat.isSymbolicLink() ? "link" : "file";
  const bytes = kind === "link" ? readlinkSync(full, { encoding: "buffer" }) : readFileSync(full);
  const state: FileState = { kind, mode: kind === "link" ? 0 : stat.mode & 0o777, oid: blobOid(bytes, head) };
  return { state, bytes };
}

function indexed(repo: string, head: string) {
  const records = decode(git(repo, ["ls-files", "--stage", "-v", "-z"]));
  const paths = records.split("\0").filter(Boolean).map(entry => {
    const match = /^([HhSs]) (100644|100755|120000) [a-f0-9]+ 0\t([\s\S]+)$/.exec(entry);
    if (!match) throw new Error("Scope cannot represent an unmerged index or a gitlink.");
    if (match[1] !== "H") {
      const flag = match[1] === "h" ? "assume-unchanged" : "skip-worktree";
      throw new Error(`Scope cannot represent ${flag} at ${JSON.stringify(match[3])}.`);
    }
    return match[3];
  });
  const staged = (visibility: "visible" | "invisible") =>
    git(repo, ["diff-index", "--cached", "--raw", "-z", "--no-renames", `--ita-${visibility}-in-index`, head, "--"]);
  if (!staged("visible").equals(staged("invisible"))) throw new Error("Scope cannot represent intent-to-add.");
  return { digest: hash(records), paths };
}

function untracked(repo: string) {
  return decode(git(repo, ["ls-files", "--others", "--exclude-standard", "-z"])).split("\0").filter(Boolean);
}

function inspect(repo: string, snapshot: Snapshot, topology: Topology) {
  const differences: string[] = [];
  const head = gitLine(repo, "rev-parse", "HEAD");
  if (head !== snapshot.head) differences.push("HEAD");
  if (indexed(repo, head).digest !== snapshot.index) differences.push("index");
  for (const { path, state } of snapshot.entries) {
    const actual = observe(repo, path, snapshot.head, topology)?.state ?? null;
    if (!sameFileState(actual, state)) differences.push(path);
  }
  const expectedUntracked = new Set(snapshot.untracked);
  for (const path of untracked(repo)) if (!expectedUntracked.has(path)) differences.push(path);
  return differences;
}

function capture(repo: string, out: string, inputs: string) {
  const head = gitLine(repo, "rev-parse", "--verify", "HEAD^{commit}");
  const index = indexed(repo, head);
  const named: unknown = JSON.parse(readFileSync(inputs, "utf8"));
  if (!Array.isArray(named) || named.some(path => typeof path !== "string")) throw new Error("Expected a JSON array of named untracked files.");
  const headPaths = new Map<string, string>();
  for (const entry of decode(git(repo, ["ls-tree", "--full-tree", "-r", "-z", head])).split("\0").filter(Boolean)) {
    const match = /^(?:100644|100755|120000) blob ([a-f0-9]+)\t([\s\S]+)$/.exec(entry);
    if (!match) throw new Error("Scope cannot represent a gitlink.");
    headPaths.set(match[2], match[1]);
  }
  const paths = new Set([...headPaths.keys(), ...index.paths]);
  const namedPaths = new Set<string>(named);
  for (const path of named) {
    safeParts(path);
    if (paths.has(path)) throw new Error(`Named untracked file overlaps tracked scope: ${JSON.stringify(path)}`);
    paths.add(path);
  }
  const topology = scopeTopology(paths);
  const patch = git(repo, ["diff", "--cached", "--binary", "--full-index", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", head, "--"]);
  const bytesDir = join(out, "bytes");
  mkdirSync(out, { mode: 0o700 });
  mkdirSync(bytesDir, { mode: 0o700 });
  const entries: Entry[] = [];
  const stored = new Set<string>();
  for (const path of paths) {
    const found = observe(repo, path, head, topology);
    if (!found && namedPaths.has(path)) throw new Error(`Missing named untracked file ${JSON.stringify(path)}`);
    const state = found?.state ?? null;
    const inHead = state && headPaths.get(path) === state.oid;
    if (state && found && !inHead && !stored.has(state.oid)) {
      writeFileSync(join(bytesDir, state.oid), found.bytes, { flag: "wx", mode: 0o600 });
      stored.add(state.oid);
    }
    entries.push({ path, state, ...(inHead ? { inHead: true } : {}) });
  }
  const snapshot = { shared: repo, head, index: index.digest, patch: hash(patch), untracked: untracked(repo), entries };
  const differences = inspect(repo, snapshot, topology);
  if (differences.length) throw new Error(`Scope changed during capture: ${differences.join(", ")}`);
  writeFileSync(join(out, "index.patch"), patch, { flag: "wx", mode: 0o600 });
  writeFileSync(join(out, "scope.json"), JSON.stringify(snapshot) + "\n", { flag: "wx", mode: 0o600 });
  return head;
}

function readSnapshot(dir: string): Snapshot {
  const snapshot: Snapshot = JSON.parse(readFileSync(join(dir, "scope.json"), "utf8"));
  if (!isAbsolute(snapshot.shared) || (!validOid(snapshot.head, 40) && !validOid(snapshot.head, 64)) ||
      !validOid(snapshot.index, 64) || !validOid(snapshot.patch, 64) || !Array.isArray(snapshot.entries) ||
      !Array.isArray(snapshot.untracked)) throw new Error("Invalid starting scope record.");
  for (const { path, state } of snapshot.entries) {
    safeParts(path);
    if (state !== null && (!validOid(state.oid, snapshot.head.length) || !["file", "link"].includes(state.kind) ||
        !Number.isInteger(state.mode) || state.mode < 0 || state.mode > 0o777)) throw new Error(`Invalid starting state at ${JSON.stringify(path)}`);
  }
  return snapshot;
}

function removeScopeDirectory(full: string, path: string, topology: Topology) {
  if (!lstatSync(full, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const name of readdirSync(full, { encoding: "buffer" })) {
    const part = decode(name);
    const child = `${path}/${part}`;
    if (topology.directories.has(child)) removeScopeDirectory(join(full, part), child, topology);
  }
  rmdirSync(full);
}

function restore(repo: string, dir: string, snapshot: Snapshot) {
  if (gitLine(repo, "rev-parse", "HEAD") !== snapshot.head) throw new Error("Replacement did not start at the recorded HEAD.");
  const index = indexed(repo, snapshot.head);
  const scopePaths = new Set(snapshot.entries.map(entry => entry.path));
  const topology = scopeTopology(scopePaths);
  if (index.paths.some(path => !scopePaths.has(path))) throw new Error("Replacement has indexed paths outside the recorded scope.");
  const allowedUntracked = new Set([...snapshot.untracked, ...scopePaths]);
  if (untracked(repo).some(path => !allowedUntracked.has(path))) throw new Error("Replacement has untracked paths outside the recorded scope.");
  const patch = readFileSync(join(dir, "index.patch"));
  if (hash(patch) !== snapshot.patch) throw new Error("Recorded index patch failed its byte check.");
  function saved(entry: Entry, state: FileState) {
    const bytes = entry.inHead ? git(repo, ["cat-file", "blob", state.oid]) : readFileSync(join(dir, "bytes", state.oid));
    if (blobOid(bytes, snapshot.head) !== state.oid) throw new Error(`Recorded bytes failed their check at ${JSON.stringify(entry.path)}`);
    return bytes;
  }
  const changes: { entry: Entry; present: boolean }[] = [];
  for (const entry of snapshot.entries) {
    const actual = observe(repo, entry.path, snapshot.head, topology)?.state ?? null;
    const state = entry.state;
    if (!sameFileState(actual, state)) changes.push({ entry, present: actual !== null });
    if (state && (!entry.inHead || actual?.oid !== state.oid)) saved(entry, state);
  }
  if (index.digest !== snapshot.index) {
    git(repo, ["read-tree", "--reset", snapshot.head]);
    if (patch.length) git(repo, ["-c", "apply.ignoreWhitespace=no", "apply", "--cached", "--binary", "--whitespace=nowarn", "-"], patch);
  }
  for (const { entry, present } of changes) {
    if (present) unlinkSync(scopeFile(repo, entry.path, topology)!);
  }
  for (const { entry } of changes) {
    const { path, state } = entry;
    if (!state) continue;
    const full = scopeFile(repo, path, topology, true)!;
    if (topology.directories.has(path)) removeScopeDirectory(full, path, topology);
    const bytes = saved(entry, state);
    if (state.kind === "link") symlinkSync(decode(bytes), full);
    else {
      writeFileSync(full, bytes, { flag: "wx", mode: state.mode });
      chmodSync(full, state.mode);
    }
  }
  const differences = inspect(repo, snapshot, topology);
  if (differences.length) throw new Error(`Replacement scope still differs: ${differences.join(", ")}`);
}

try {
  const [command, path, record, inputs, ...extra] = Bun.argv.slice(2);
  if (!path || !record || !isAbsolute(record) || extra.length ||
      (command === "capture" ? !inputs || !isAbsolute(inputs) : !!inputs || !["check", "restore"].includes(command))) {
    throw new Error("Use scope.ts capture <Shared checkout> <new snapshot dir> <inputs.json>, or check|restore <checkout> <snapshot dir>. Use absolute paths.");
  }
  const repo = toplevel(path);
  if (command === "capture") {
    const dir = join(realpathSync(dirname(record)), record.split(sep).at(-1)!);
    if (overlaps(dir, repo)) throw new Error("Store starting scope outside the Shared checkout.");
    console.log(JSON.stringify({ state: "captured", repo, head: capture(repo, dir, inputs) }));
  } else {
    const dir = realpathSync(record);
    if (overlaps(dir, repo)) throw new Error("Starting scope must be outside the checkout.");
    const snapshot = readSnapshot(dir);
    if (command === "restore") {
      const shared = toplevel(snapshot.shared);
      if (overlaps(repo, shared)) throw new Error("Restoration may not touch the Shared checkout.");
      const common = realpathSync(gitLine(repo, "rev-parse", "--path-format=absolute", "--git-common-dir"));
      const gitDir = realpathSync(gitLine(repo, "rev-parse", "--absolute-git-dir"));
      const sharedCommon = realpathSync(gitLine(shared, "rev-parse", "--path-format=absolute", "--git-common-dir"));
      if (common !== gitDir || overlaps(common, sharedCommon) || inside(common, shared)) {
        throw new Error("Replacement must have a private Git directory separate from the Shared checkout.");
      }
      restore(repo, dir, snapshot);
      console.log(JSON.stringify({ state: "restored", repo, head: snapshot.head }));
    } else {
      const topology = scopeTopology(new Set(snapshot.entries.map(entry => entry.path)));
      const differences = inspect(repo, snapshot, topology);
      process.exitCode = differences.length ? 1 : 0;
      console.log(JSON.stringify({ state: differences.length ? "mismatch" : "match", repo, head: snapshot.head, differences }));
    }
  }
} catch (error) {
  console.log(JSON.stringify({ state: "unavailable", error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 2;
}
