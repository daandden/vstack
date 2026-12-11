import { lstatSync, readdirSync, readFileSync, realpathSync, type Stats } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { listOvnfsCheckouts, readOvnfsStatus, resolveOvnfs } from "../../vstack-worktree/scripts/ovnfs.ts";

const TASK_MARKER = ".omp-isolation-owner.json";
const TASK_MOUNTS = ["m", "merged"];
const RETAINED_BACKEND = ".omp-retained-backend.json";
const FINDER_METADATA = ".DS_Store";
const RUN_RECORD = ".omp-ovnfs-checkout.json";
/** The files omp writes into an ovnfs task wrapper: its owner marker and run record. */
export const OVNFS_WRAPPER_METADATA = [TASK_MARKER, RUN_RECORD];

function run(args: string[], env = process.env, timeout = 15_000) {
  const r = Bun.spawnSync(args, { env, stdout: "pipe", stderr: "pipe", timeout });
  if ("error" in r && r.error) throw r.error;
  if (r.exitCode !== 0) throw new Error(r.stderr.toString().trim() || `exit ${r.exitCode}`);
  return r.stdout.toString().trim();
}

function canonical(path: string) {
  try { return realpathSync(path); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    return resolve(path);
  }
}

function ompSourceRoot(repo: string) {
  if (process.platform !== "darwin" || !repo.startsWith("/private/")) return repo;
  const stripped = repo.slice("/private".length);
  try {
    if (realpathSync(repo) === realpathSync(stripped)) return stripped;
  } catch {}
  return repo;
}

function stat(path: string) {
  try { return lstatSync(path); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    return undefined;
  }
}

export function defaultCheckoutBase(timeout = 15_000) {
  if (process.env.OMP_WORKTREE_DIR) return process.env.OMP_WORKTREE_DIR;
  let value = "";
  try { value = run(["omp", "config", "get", "worktree.base"], process.env, timeout); } catch {}
  return value && value !== "(not set)" ? value.replace(/^~(?=$|\/)/, homedir()) : join(homedir(), ".omp", "wt");
}

export interface OvnfsCheckout {
  name: string;
  path: string;
  source: string;
}

export function ovnfsListing(): { ok: boolean; checkouts: OvnfsCheckout[]; command?: string; reason?: string } {
  return readOvnfsListing();
}

function readOvnfsListing(beforeList?: (binary: string) => void, normalizePath = canonical): ReturnType<typeof ovnfsListing> {
  try {
    const binary = resolveOvnfs();
    beforeList?.(binary);
    const checkouts = listOvnfsCheckouts(binary).map(({ name, path, source }) => ({
      name, path: normalizePath(path), source: canonical(source),
    }));
    return { ok: true, checkouts, command: binary };
  } catch (error) {
    return { ok: false, checkouts: [], reason: String(error) };
  }
}

export interface WorkerIdentity {
  name: string;
  path: string;
  record: string;
}

interface WorkerSnapshot {
  repo: string;
  base: string;
  listing: { ok: boolean };
  workers: { id: string; state: string; identity: WorkerIdentity | null }[];
}

export function locateWorkers(repo: string, ids: string[], before?: WorkerSnapshot) {
  const sourceRepo = ompSourceRoot(repo);
  const base = canonical(resolve(defaultCheckoutBase()));
  const listing = ovnfsListing();
  const workers = ids.map((id) => {
    const record = join(base, `t${Bun.hash(`${sourceRepo}\0${id}`).toString(16).padStart(16, "0").slice(-9)}`, ".omp-ovnfs-checkout.json");
    const worker = { id, clone: null as string | null, identity: null as WorkerIdentity | null, state: "unknown", reason: "" };
    try {
      if (!listing.ok) throw new Error(listing.reason);
      if (before) {
        const previous = before.workers?.find((entry) => entry.id === id);
        const identity = previous?.identity;
        if (before.repo !== repo || before.base !== base || before.listing?.ok !== true || previous?.state !== "present" ||
          !identity || typeof identity.name !== "string" || !identity.name.startsWith("omp-") ||
          typeof identity.path !== "string" || !identity.path.startsWith("/") || identity.record !== record) {
          throw new Error("saved status does not prove this worker was present");
        }
        worker.identity = identity;
        worker.clone = identity.path;
        const survivors = listing.checkouts.filter((entry) => entry.name === identity.name || entry.path === identity.path);
        if (!survivors.length && !stat(identity.record)) {
          worker.state = "absent";
          return worker;
        }
        throw new Error("worker checkout or run record survives release; retain the worker");
      }
      if (!stat(record)?.isFile()) throw new Error(`worker run record is missing or not a file: ${record}`);
      const value = JSON.parse(readFileSync(record, "utf8"));
      if (typeof value?.checkout !== "string" || !value.checkout.startsWith("omp-") || typeof value.command !== "string" || !value.command) throw new Error(`invalid worker run record: ${record}`);
      const checkout = listing.checkouts.find((entry) => entry.name === value.checkout);
      if (!checkout) throw new Error(`worker checkout is not listed: ${value.checkout}`);
      if (checkout.source !== canonical(repo)) throw new Error(`worker checkout source does not match: ${checkout.source}`);
      if (!stat(checkout.path)?.isDirectory()) throw new Error(`worker checkout is not a directory: ${checkout.path}`);
      worker.clone = checkout.path;
      worker.identity = { name: checkout.name, path: checkout.path, record };
      worker.state = "present";
    } catch (error) { worker.reason = String(error); }
    return worker;
  });
  return { repo, base, listing, workers };
}

const lstat = (path: string) => {
  try { return lstatSync(path); } catch { return undefined; }
};
const realpath = (path: string) => {
  try { return realpathSync(path); } catch { return ""; }
};

export function ompWorktreeListing(base: string): {
  ok: boolean;
  reason?: string;
  paths: Set<string>;
  parentRepos: Map<string, string>;
  ovnfsParentRepos: Map<string, string | undefined>;
  kindConflicts: Map<string, string | undefined>;
} {
  return readOmpWorktreeListing(base);
}

function readOmpWorktreeListing(base: string, normalizePath = (path: string) => realpath(path) || resolve(path)): ReturnType<typeof ompWorktreeListing> {
  try {
    const r = Bun.spawnSync(["omp", "worktree", "list", "--json"], { env: { ...process.env, OMP_WORKTREE_DIR: base }, stdout: "pipe", stderr: "pipe" });
    if (r.exitCode !== 0) throw new Error(r.stderr.toString().trim() || `exit ${r.exitCode}`);
    const entries: unknown = JSON.parse(r.stdout.toString());
    if (!Array.isArray(entries) || !entries.every((e) => typeof e?.path === "string")) throw new Error("unrecognized output");
    const paths = new Set<string>();
    const parentRepos = new Map<string, string>();
    const native = new Set<string>();
    const ovnfsParentRepos = new Map<string, string | undefined>();
    for (const entry of entries) {
      const path = normalizePath(entry.path);
      paths.add(path);
      const parentRepo = typeof entry.parentRepo === "string" && entry.parentRepo.startsWith("/")
        ? realpath(entry.parentRepo) || resolve(entry.parentRepo) : undefined;
      if (entry.kind === "ovnfs") ovnfsParentRepos.set(path, parentRepo);
      else {
        native.add(path);
        if (parentRepo) parentRepos.set(path, parentRepo);
      }
    }
    const kindConflicts = new Map<string, string | undefined>();
    for (const path of native) {
      if (!ovnfsParentRepos.has(path)) continue;
      kindConflicts.set(path, ovnfsParentRepos.get(path));
      ovnfsParentRepos.delete(path);
    }
    return { ok: true, paths, parentRepos, ovnfsParentRepos, kindConflicts };
  } catch (e) {
    return { ok: false, reason: `cannot read omp worktree list --json for ${base}: ${(e as Error).message}`, paths: new Set(), parentRepos: new Map(), ovnfsParentRepos: new Map(), kindConflicts: new Map() };
  }
}

type TaskMarker = { pid?: unknown; id?: unknown; startToken?: unknown };

export function taskMarker(entry: string): { file: string; marker?: TaskMarker; gap?: string } {
  const file = join(entry, TASK_MARKER);
  const st = lstat(file);
  if (!st) return { file, gap: `${file} is missing, so the run cannot tell whether a task still owns the sandbox` };
  if (!st.isFile()) return { file, gap: `${file} is not a regular file, so the run cannot tell whether a task still owns the sandbox` };
  try {
    return { file, marker: JSON.parse(readFileSync(file, "utf8")) };
  } catch (e) {
    return { file, gap: `${file} is unreadable or malformed (${(e as Error).message})` };
  }
}

/** A retained task workspace on a mount backend needs omp's native teardown, which a plain removal would break. */
function retainedMountGap(entry: string): string | undefined {
  const file = join(entry, RETAINED_BACKEND);
  if (!lstat(file)) return undefined;
  try {
    const backend = JSON.parse(readFileSync(file, "utf8"))?.backend;
    if (!Number.isInteger(backend)) return `${file} is malformed`;
    // omp's IsoBackendKind: Btrfs 1, Overlayfs 4, Projfs 6.
    if ([1, 4, 6].includes(backend)) return `${file} records a mount backend that needs omp's native teardown; remove it with omp worktree clear`;
    return undefined;
  } catch (e) {
    return `${file} is unreadable (${(e as Error).message})`;
  }
}

export interface CheckoutLocation {
  path: string;
  entry: string;
  kind: "worktree" | "task-isolation" | "standalone-clone" | "excluded";
  gaps: string[];
  layoutError?: unknown;
  /** A native entry that omp lists but that holds no checkout layout, such as an ovnfs task wrapper. */
  unsupportedLayout?: true;
  /** A task wrapper's only mount lost its `.git`, as an interrupted teardown leaves it. */
  partlyDeleted?: true;
}

export function checkoutLocations(path: string): CheckoutLocation[] | undefined {
  const git = stat(join(path, ".git"));
  if (git?.isFile()) return [{ path, entry: path, kind: "worktree", gaps: [] }];
  const mounts = TASK_MOUNTS.filter((m) => stat(join(path, m))?.isDirectory());
  if (stat(join(path, TASK_MARKER)) || mounts.length > 0) {
    const multiMount = mounts.length > 1 ? `${path} holds both m and merged, and removing one would delete the other; check both before removing the sandbox by hand` : undefined;
    const partlyDeleted = mounts.length === 1 && !stat(join(path, mounts[0], ".git"));
    const known = new Set([...TASK_MOUNTS, TASK_MARKER, RETAINED_BACKEND, ...(partlyDeleted ? [FINDER_METADATA] : [])]);
    const artifacts = readdirSync(path).filter((name) => !known.has(name));
    const wrapperGap = artifacts.length > 0 ? `${path} holds unverified files outside its checkout (${artifacts.join(", ")})` : undefined;
    const gaps = [retainedMountGap(path), multiMount, wrapperGap].filter((g): g is string => !!g);
    return mounts.map((mount) => ({ path: join(path, mount), entry: path, kind: "task-isolation", gaps, ...(partlyDeleted ? { partlyDeleted: true } : {}) }));
  }
  if (git?.isDirectory()) return [{ path, entry: path, kind: "standalone-clone", gaps: [] }];
  return undefined;
}

export function scanCheckoutLocations(base: string, listing: { ok: boolean; reason?: string; paths: Set<string> }): CheckoutLocation[] {
  const out: CheckoutLocation[] = [];
  if (listing.ok) {
    for (const path of [...listing.paths].sort()) {
      const exclude = (reason: string, layoutError?: unknown) => out.push({ path, entry: path, kind: "excluded", gaps: [reason], layoutError });
      const depth = path.startsWith(base + sep) ? path.slice(base.length + 1).split(sep).length : 0;
      if (depth < 1 || depth > 2) {
        exclude(`native omp entry is outside the supported cleanup base or layout: ${path}`);
        continue;
      }
      try {
        if (!lstatSync(path).isDirectory()) {
          exclude(`native omp entry is not a directory: ${path}`);
          continue;
        }
        const locations = checkoutLocations(path);
        if (locations?.length) out.push(...locations);
        else out.push({ path, entry: path, kind: "excluded", gaps: [`native omp entry has no supported checkout layout; retain its metadata and contents: ${path}`], unsupportedLayout: true });
      } catch (error) {
        exclude(`cannot inspect native omp entry layout: ${path}: ${String(error)}`, error);
      }
    }
    return out;
  }
  if (!lstat(base)?.isDirectory()) return out;
  for (const name of readdirSync(base).sort()) {
    const path = join(base, name);
    if (!lstat(path)?.isDirectory()) continue;
    const locations = checkoutLocations(path);
    if (locations) { out.push(...locations); continue; }
    for (const child of readdirSync(path).sort()) {
      const childPath = join(path, child);
      if (lstat(childPath)?.isDirectory()) out.push(...(checkoutLocations(childPath) ?? []));
    }
  }
  const gap = listing.reason || `cannot read native omp listing for ${base}; local discovery cannot confirm cleanup eligibility`;
  for (const location of out) location.gaps = [gap, ...location.gaps];
  return out;
}

export function checkoutEntry(path: string, base: string, listing: { ok: boolean; paths: Set<string> }): string | undefined {
  if (!path.startsWith(base + sep)) return undefined;
  const entry = TASK_MOUNTS.includes(basename(path)) && listing.paths.has(dirname(path)) ? dirname(path) : path;
  const relative = entry.slice(base.length + 1).split(sep);
  if (relative.length > 2 || !lstat(entry)?.isDirectory() || (listing.ok && !listing.paths.has(entry))) return undefined;
  return lstat(join(path, ".git")) || (entry !== path && lstat(path)?.isDirectory()) ? entry : undefined;
}

export function checkoutInstance(path: string): string {
  const dir = lstatSync(path);
  const git = lstatSync(join(path, ".git"));
  if (!dir.isDirectory() || (!git.isFile() && !git.isDirectory()) || !dir.ino || !git.ino) {
    throw new Error(`cannot establish checkout identity: ${path}`);
  }
  return `${instanceStamp(dir)}:${instanceStamp(git)}`;
}

/** A checkout's identity: its directory and `.git`, or only directories where the layout has no `.git` to bind. */
export function locationInstance({ path, entry, kind, partlyDeleted }: Pick<CheckoutLocation, "path" | "entry" | "partlyDeleted"> & { kind: string }): string {
  if (kind === "excluded") return directoryInstance(path);
  if (partlyDeleted) return `${directoryInstance(entry)}:${directoryInstance(path)}`;
  return checkoutInstance(path);
}

type DirectoryInstances = { directory: string; checkout?: string };
export type ListedCheckoutInstance = { id: string } | { error: unknown } | "replaced";

function childDirectories(path: string): string[] {
  try {
    return readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(path, entry.name));
  } catch {
    return [];
  }
}

function instanceStamp({ dev, ino, birthtimeMs }: Stats): string {
  return `${dev}:${ino}:${birthtimeMs}`;
}

function directoryInstance(path: string, dir = lstatSync(path)): string {
  if (!dir.isDirectory() || !dir.ino) throw new Error(`cannot establish directory identity: ${path}`);
  return instanceStamp(dir);
}

function rememberInstance(instances: Map<string, DirectoryInstances>, path: string) {
  const dir = lstat(path);
  if (!dir?.isDirectory() || !dir.ino) return;
  const directory = instanceStamp(dir);
  const git = lstat(join(path, ".git"));
  const checkout = git?.ino && (git.isFile() || git.isDirectory()) ? `${directory}:${instanceStamp(git)}` : undefined;
  instances.set(path, { directory, checkout });
}

function bindListedInstance(path: string, before: string | undefined, observe: () => string): ListedCheckoutInstance {
  let after: string;
  try {
    after = observe();
  } catch (error) {
    return { error };
  }
  if (before === undefined) return { error: new Error(`cannot establish checkout identity before listing: ${path}`) };
  return after === before ? { id: before } : "replaced";
}

function collectListedInstances<T extends { path: string }>(
  locations: T[], observe: (location: T) => ListedCheckoutInstance,
): Map<string, ListedCheckoutInstance> {
  const instances = new Map<string, ListedCheckoutInstance>();
  for (const location of locations) {
    if (instances.has(location.path)) throw new Error(`cannot account for duplicate checkout path: ${location.path}`);
    instances.set(location.path, observe(location));
  }
  return instances;
}

function listedPaths() {
  const original = new Map<string, string>();
  return {
    original,
    normalize(path: string) {
      const absolute = resolve(path);
      const normalized = realpath(path) || absolute;
      if (!original.has(normalized)) original.set(normalized, absolute);
      else if (original.get(normalized) !== absolute) original.set(normalized, "");
      return normalized;
    },
  };
}

export function listNativeCheckoutsForCleanup(base: string) {
  const before = new Map<string, DirectoryInstances>();
  for (const path of childDirectories(base)) {
    rememberInstance(before, path);
    for (const child of childDirectories(path)) {
      rememberInstance(before, child);
      for (const mount of TASK_MOUNTS) rememberInstance(before, join(child, mount));
    }
  }
  const paths = listedPaths();
  const listing = readOmpWorktreeListing(base, paths.normalize);
  const locations = scanCheckoutLocations(base, {
    ...listing,
    paths: new Set([...listing.paths].filter((path) => !listing.ovnfsParentRepos.has(path) && !listing.kindConflicts.has(path))),
  });
  const instances = collectListedInstances(locations, (location) => {
    const { path, entry, kind, partlyDeleted } = location;
    const original = paths.original.get(entry) ?? entry;
    const observed = (at: string) => original ? before.get(join(original, at.slice(entry.length))) : undefined;
    const wrapper = observed(entry)?.directory;
    const mount = observed(path)?.directory;
    const recorded = kind === "excluded" ? mount
      : partlyDeleted ? (wrapper && mount ? `${wrapper}:${mount}` : undefined)
      : observed(path)?.checkout;
    return bindListedInstance(path, recorded, () => locationInstance(location));
  });
  return { listing, locations, instances };
}

export function listOvnfsCheckoutsForCleanup() {
  const before = new Map<string, DirectoryInstances>();
  const paths = listedPaths();
  const listing = readOvnfsListing((binary) => {
    try {
      const { mount } = readOvnfsStatus(binary);
      if (!mount) return;
      const root = canonical(mount);
      for (const path of childDirectories(root)) {
        rememberInstance(before, path);
        const observed = before.get(path);
        if (observed && root !== mount) before.set(join(mount, basename(path)), observed);
      }
    } catch {
      // Listing membership still protects sources when mount identity is unavailable.
    }
  }, paths.normalize);
  const instances = collectListedInstances(listing.checkouts, ({ path }) =>
    bindListedInstance(path, before.get(paths.original.get(path)!)?.checkout, () => checkoutInstance(path)));
  return { listing, instances };
}

export interface OvnfsCleanupLocation {
  path: string;
  entry: string;
  kind: "ovnfs";
  gaps: { kind: "scope" | "origin" | "directory" | "run-record" | "identity"; message: string }[];
  name: string;
  source: string;
  record?: string;
  /** The task wrapper whose run record alone names this checkout. */
  wrapper?: OvnfsRunRecord;
}

/** An omp task wrapper's `.omp-ovnfs-checkout.json`. A record without `gap` has a valid command, checkout, and optional start checkout. */
export interface OvnfsRunRecord {
  entry: string;
  file: string;
  command?: string;
  checkout?: string;
  start?: string;
  gap?: string;
}

/** How a task wrapper's run record relates to the ovnfs listing. Only a `linked` wrapper joins its checkout's record. */
export type OvnfsWrapper =
  | { record: OvnfsRunRecord; link: "linked" }
  /** `absent`: a successful listing lacks the recorded checkout. `unconfirmed`: the listing, record, or match cannot confirm the link. */
  | { record: OvnfsRunRecord; link: "absent" | "unconfirmed"; reason: string };

/** Reads a wrapper's run record only when it is a regular file, so a link or FIFO is neither followed nor opened. */
export function readOvnfsRunRecord(entry: string): OvnfsRunRecord | undefined {
  const file = join(entry, RUN_RECORD);
  const st = stat(file);
  if (!st) return undefined;
  if (!st.isFile()) return { entry, file, gap: `invalid ovnfs run record: ${file} is not a regular file` };
  let value;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    return { entry, file, gap: `invalid ovnfs run record: ${file}: ${String(error)}` };
  }
  const text = (field: string) => typeof value?.[field] === "string" && value[field] ? value[field] as string : undefined;
  const record: OvnfsRunRecord = { entry, file, command: text("command"), checkout: text("checkout"), start: text("start") };
  if (!record.command || !record.checkout || (value.start !== undefined && !record.start)) record.gap = `invalid ovnfs run record: ${file}`;
  return record;
}

/** The entries of a task wrapper beyond omp's ovnfs metadata, which keep it from being retired. */
export function wrapperArtifacts(entry: string): string[] {
  return readdirSync(entry).filter((name) => !OVNFS_WRAPPER_METADATA.includes(name)).sort();
}

export function cleanupOvnfsLocations(
  base: string,
  listing: ReturnType<typeof ovnfsListing>,
  sourcePaths: Set<string>,
  ompParentRepos: ReturnType<typeof ompWorktreeListing>["ovnfsParentRepos"],
): { locations: OvnfsCleanupLocation[]; wrappers: Map<string, OvnfsWrapper> } {
  const records: OvnfsRunRecord[] = [];
  let recordsGap: string | undefined;
  try {
    if (stat(base)?.isDirectory()) {
      for (const entry of readdirSync(base, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const record = readOvnfsRunRecord(join(base, entry.name));
        if (record) records.push(record);
      }
    }
  } catch (error) {
    recordsGap = `cannot read shared ovnfs run records: ${String(error)}`;
  }
  const unnamed = records.filter((record) => !record.checkout);
  if (unnamed.length) recordsGap ??= `cannot read shared ovnfs run records: ${unnamed.map(({ gap }) => gap).join("; ")}`;
  const byName = new Map<string, OvnfsRunRecord[]>();
  for (const record of records) {
    for (const name of new Set([record.checkout, record.start])) {
      if (name) byName.set(name, [...byName.get(name) ?? [], record]);
    }
  }
  const listed = new Set(listing.checkouts.map(({ name }) => name));
  const wrappers = new Map(records.map((record): [string, OvnfsWrapper] => {
    const { entry, checkout, file, gap } = record;
    const unconfirmed = (why: string): [string, OvnfsWrapper] => [entry, { record, link: "unconfirmed", reason: `ovnfs task wrapper link cannot be confirmed: ${why}` }];
    if (gap || !checkout) return unconfirmed(gap ?? `invalid ovnfs run record: ${file}`);
    const others = [checkout, record.start].flatMap((name) => name ? byName.get(name) ?? [] : []).filter((other) => other !== record);
    if (others.length) return unconfirmed(`run records ${[...new Set([file, ...others.map((other) => other.file)])].join(", ")} name the same checkout`);
    if (!listing.ok) return unconfirmed(`the ovnfs listing is unavailable to find ${checkout} for ${entry}`);
    if (!listed.has(checkout)) {
      return [entry, { record, link: "absent", reason: `ovnfs task wrapper records a checkout that the ovnfs listing does not include; retain its metadata: ${entry} records ${checkout}` }];
    }
    return [entry, { record, link: "linked" }];
  }));
  const known = new Set(sourcePaths);
  let changed: boolean;
  do {
    changed = false;
    for (const checkout of listing.checkouts) {
      if (known.has(checkout.source) && !known.has(checkout.path)) {
        known.add(checkout.path);
        changed = true;
      }
    }
  } while (changed);
  const locations = listing.checkouts.map((checkout) => {
    const named = byName.get(checkout.name) ?? [];
    const record = named.length === 1 ? named[0] : undefined;
    const belongs = known.has(checkout.source);
    const gaps: OvnfsCleanupLocation["gaps"] = [];
    if (!checkout.name.startsWith("omp-")) gaps.push({
      kind: "scope", message: `ovnfs checkout is outside omp cleanup scope; retain named and verifier checkouts: ${checkout.name}`,
    });
    if (!belongs) gaps.push({ kind: "origin", message: `cannot establish ovnfs checkout origin: ${checkout.source}` });
    if (!lstat(checkout.path)?.isDirectory()) gaps.push({ kind: "directory", message: `ovnfs checkout directory is missing: ${checkout.path}` });
    if (recordsGap) gaps.push({ kind: "run-record", message: recordsGap });
    if (named.length > 1) gaps.push({ kind: "run-record", message: `several ovnfs run records name checkout ${checkout.name}: ${named.map(({ file }) => file).join(", ")}` });
    if (record?.gap) gaps.push({ kind: "run-record", message: record.gap });
    if (ompParentRepos.has(checkout.path)) {
      const parentRepo = ompParentRepos.get(checkout.path);
      if (!parentRepo) gaps.push({ kind: "identity", message: `omp lists ovnfs checkout ${checkout.path} without a parentRepo, so it cannot be matched to ovnfs checkout ${checkout.name}` });
      else if (parentRepo !== checkout.source) gaps.push({ kind: "identity", message: `omp lists ovnfs checkout ${checkout.path} from ${parentRepo}, but ovnfs records its source as ${checkout.source}` });
    }
    const wrapper = record && record.checkout === checkout.name && wrappers.get(record.entry)?.link === "linked" ? record : undefined;
    return {
      path: checkout.path, entry: checkout.path, kind: "ovnfs" as const, name: checkout.name,
      source: checkout.source, record: record?.file, gaps, ...(wrapper ? { wrapper } : {}),
    };
  });
  return { locations, wrappers };
}
