import { accessSync, chmodSync, closeSync, constants, existsSync, lstatSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { createHash, randomBytes } from "node:crypto";
import { checkoutEntry, cleanupOvnfsLocations, defaultCheckoutBase, listNativeCheckoutsForCleanup, listOvnfsCheckoutsForCleanup, locationInstance, ompWorktreeListing, OVNFS_WRAPPER_METADATA, ovnfsListing, readOvnfsRunRecord, taskMarker, wrapperArtifacts, type CheckoutLocation, type ListedCheckoutInstance, type OvnfsCleanupLocation, type OvnfsRunRecord } from "../../vstack-fan-out/scripts/checkout-locator.ts";
import { isOvnfsRemote, removeOvnfsCheckoutForCleanup } from "../../vstack-worktree/scripts/ovnfs.ts";
import { recordResult, reportScan } from "../../vstack-tmp/scripts/cleanup-progress.ts";
import { archiveSessionId } from "../../vstack-tmp/scripts/session-archives.ts";
import { captureSessionLeases, listOpenFiles, parseOpenFiles } from "../../vstack-tmp/scripts/session-leases.ts";
import { fingerprintKind, makeFingerprint, type Fingerprint } from "./fingerprint.ts";
import NEVER_COMPARED from "../references/never-compared.json";

function usage(message: string): never {
  process.stderr.write(`checkout-cleaner: ${message}\n`);
  process.exit(2);
}

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      base: { type: "string" },
      sessions: { type: "string", multiple: true },
      approve: { type: "string", multiple: true },
      target: { type: "string", multiple: true },
      "prepare-source": { type: "string", multiple: true },
      "source-facts": { type: "string" },
      source: { type: "string", multiple: true },
      verify: { type: "string" },
      progress: { type: "boolean" },
      "await-save": { type: "boolean" },
    },
  });
} catch (e) {
  usage((e as Error).message);
}
const { values, positionals } = parsed;
const command = positionals[0];
if (command !== "inventory" && command !== "remove") usage("the first argument must be inventory or remove");
if (command === "inventory" && (positionals.length > 1 || values.approve)) usage("inventory takes only the evidence flags");
if (values.verify !== undefined && (command !== "inventory" || values.target || values["prepare-source"] || values["source-facts"] || values.source)) {
  usage("--verify requires inventory and cannot accompany integration evidence flags");
}
if (command === "remove" && (values.target || values["prepare-source"] || values["source-facts"])) usage("integration evidence options belong to inventory");
if (values.target && (!(values["source-facts"] || values.source) || values["prepare-source"])) usage("--target requires --source-facts or --source and cannot accompany --prepare-source");
if (values["source-facts"] && !values.target) usage("--source-facts requires --target");
if (values["await-save"] && command !== "remove") usage("--await-save requires remove");
if (values.source && command === "inventory" && !values.target) usage("--source requires --target or remove");

function run(cmd: string[], cwd?: string, env?: Record<string, string | undefined>): { code: number; out: string; err: string } {
  const r = Bun.spawnSync(cmd, { cwd, env, stdout: "pipe", stderr: "pipe" });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

function requireGit(result: ReturnType<typeof run>, operation: string): string {
  if (result.code !== 0) throw new Error(result.err.trim() || result.out.trim() || `git ${operation} exit ${result.code}`);
  return result.out;
}

function progress(phase: string, details: Record<string, unknown>) {
  if (values.progress) process.stderr.write(`${JSON.stringify({ phase, ...details })}\n`);
}

const DEFAULT_READER_WIDTH = 8;
const MAX_READER_WIDTH = 32;
const CONTENT_BUFFER_BYTES = 64 * 1024;
const readerWidth = values.verify !== undefined || values["prepare-source"] ? DEFAULT_READER_WIDTH : configuredReaderWidth();

function configuredReaderWidth(): number {
  const configured = process.env.VSTACK_CLEAN_WT_READER_WIDTH;
  if (configured === undefined) return DEFAULT_READER_WIDTH;
  const width = Number(configured);
  if (!/^[1-9][0-9]*$/.test(configured) || width > MAX_READER_WIDTH) {
    usage(`VSTACK_CLEAN_WT_READER_WIDTH must be an integer from 1 to ${MAX_READER_WIDTH}`);
  }
  return width;
}

const contentReads = { files: 0, bytes: 0 };
const contentBuffers: Buffer[] = [];
let openContentFiles = 0;
let peakOpenContentFiles = 0;
let reportedBytes = 0;
function countContentBytes(file: string, bytes: number) {
  contentReads.bytes += bytes;
  if (values.progress && contentReads.bytes - reportedBytes >= (1 << 26)) {
    progress("contents", { stage: "reading", path: file, ...contentReads });
    reportedBytes = contentReads.bytes;
  }
}

function reportReader() {
  progress("reader", {
    stage: "complete",
    width: readerWidth,
    open_file_limit: readerWidth,
    buffer_byte_limit: readerWidth * CONTENT_BUFFER_BYTES,
    peak_open_files: peakOpenContentFiles,
    peak_buffer_bytes: contentBuffers.length * CONTENT_BUFFER_BYTES,
    ...contentReads,
  });
}

async function readInOrder<T>(items: T[], read: (item: T, slot: number, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  async function worker(slot: number) {
    while (next < items.length) {
      const index = next++;
      await read(items[index], slot, index);
    }
  }
  const settled = await Promise.allSettled(Array.from({ length: Math.min(readerWidth, items.length) }, (_, slot) => worker(slot)));
  for (const result of settled) if (result.status === "rejected") throw result.reason;
}

const lstat = (p: string) => {
  try {
    return lstatSync(p);
  } catch {
    return undefined;
  }
};

const realpath = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return "";
  }
};



const requestedBase = resolve(values.base ?? defaultCheckoutBase(0));
const base = realpath(requestedBase) || requestedBase;
const home = homedir();
const sessionRoots = (values.sessions ?? [join(process.env.PI_CODING_AGENT_DIR ?? join(home, ".omp", "agent"), "sessions")]).map((p) => resolve(p));
const inside = (p: string, dir: string) => p === dir || p.startsWith(dir + sep);


interface SessionHeader {
  id: string;
  cwd: string;
  file: string;
  dirs: string[];
  previous: string[];
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function readHeader(p: string, buf: Buffer): SessionHeader | undefined {
  let n = 0;
  try {
    const fd = openSync(p, "r");
    n = readSync(fd, buf, 0, buf.length, 0);
    closeSync(fd);
  } catch {
    return undefined;
  }
  for (const line of buf.subarray(0, n).toString("utf8").split("\n").slice(0, 3)) {
    let rec: { type?: unknown; id?: unknown; cwd?: unknown; additionalDirectories?: unknown; previousSessionFiles?: unknown };
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    if (rec.type === "session" && typeof rec.id === "string" && typeof rec.cwd === "string") {
      const dirs = [rec.cwd, ...strings(rec.additionalDirectories)].flatMap((d) => [...new Set([d, realpath(d) || d])]);
      return { id: rec.id, cwd: realpath(rec.cwd) || rec.cwd, file: p, dirs, previous: strings(rec.previousSessionFiles) };
    }
  }
  return undefined;
}

/** Whether a file that should be a session archive does not even start with a JSON record. Tools keep other JSONL files beside archives. */
function isBrokenArchive(p: string, buf: Buffer): boolean {
  try {
    const fd = openSync(p, "r");
    const n = readSync(fd, buf, 0, buf.length, 0);
    closeSync(fd);
    JSON.parse(buf.subarray(0, n).toString("utf8").split("\n", 1)[0]);
    return false;
  } catch {
    return true;
  }
}

const sessionDirectories = new Map<string, { stamp: string; children: string[]; files: string[] }>();
const headersByFile = new Map<string, SessionHeader>();

function readSessions(): SessionHeader[] {
  const buf = Buffer.alloc(1 << 16);
  const update = (file: string) => {
    const header = readHeader(file, buf);
    if (header) headersByFile.set(file, header);
    else headersByFile.delete(file);
  };
  const walk = (dir: string) => {
    const st = lstat(dir);
    if (!st?.isDirectory()) {
      const old = sessionDirectories.get(dir);
      for (const file of old?.files ?? []) headersByFile.delete(file);
      for (const child of old?.children ?? []) walk(child);
      sessionDirectories.delete(dir);
      return;
    }
    const stamp = `${st.ino}:${st.mtimeMs}:${st.ctimeMs}`;
    let cached = sessionDirectories.get(dir);
    if (cached?.stamp !== stamp) {
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        return;
      }
      const children: string[] = [];
      const files: string[] = [];
      for (const name of names) {
        const file = join(dir, name);
        const stat = lstat(file);
        if (stat?.isDirectory()) children.push(file);
        else if (stat?.isFile() && /\.jsonl(\.gz)?$/.test(name)) {
          files.push(file);
          if (name.endsWith(".jsonl")) update(file);
        }
      }
      for (const file of cached?.files ?? []) if (!files.includes(file)) headersByFile.delete(file);
      for (const child of cached?.children ?? []) if (!children.includes(child)) walk(child);
      cached = { stamp, children, files };
      sessionDirectories.set(dir, cached);
    }
    for (const child of cached.children) walk(child);
  };
  for (const root of sessionRoots) walk(root);
  for (const file of registeredSessionFiles()) {
    if (!lstat(file)?.isFile()) headersByFile.delete(file);
    else if (!headersByFile.has(file)) update(file);
  }
  return [...headersByFile.values()];
}

let registered: { stamp: string; files: string[] } | undefined;

/** Session files outside omp's sessions dir, such as `--session <path>`. omp keeps one marker per file, which holds its path. */
function registeredSessionFiles(): string[] {
  const dir = join(process.env.PI_CODING_AGENT_DIR ?? join(home, ".omp", "agent"), "custom-session-files");
  const st = lstat(dir);
  if (!st?.isDirectory()) return [];
  const stamp = `${st.ino}:${st.mtimeMs}`;
  if (registered?.stamp !== stamp) registered = { stamp, files: readdirSync(dir).map((name) => readFileSync(join(dir, name), "utf8").trim()) };
  return registered.files;
}

interface Leases {
  gap?: string;
  held: Map<string, number | null>;
  unreadable: Map<string, number | null>;
}

const ownSession = process.env.PI_SESSION_ID;
let sessionHeaders: SessionHeader[] = [];
let leases: Leases = { held: new Map(), unreadable: new Map() };
let cwds: { ok: boolean; reason?: string; list: ProcessCwd[] } = { ok: false, list: [] };
let listing: ReturnType<typeof ompWorktreeListing> = { ok: false, paths: new Set(), parentRepos: new Map(), ovnfsParentRepos: new Map(), kindConflicts: new Map() };
let ovnfs: ReturnType<typeof ovnfsListing> = { ok: false, checkouts: [] };
let ovnfsLocations: OvnfsCleanupLocation[] = [];
/** The task wrapper identity and metadata digests each ovnfs checkout's fingerprint binds, by checkout path. */
const wrapperBindings = new Map<string, WrapperBinding>();
/** Reasons for each checkout that omp lists as ovnfs and ovnfs cannot confirm, by path. */
let unconfirmedOvnfs = new Map<string, string>();
let nativeLocations: NativeLocation[] = [];
const sources = new Map<string, Source | null | Error>();
const plainInventory = command === "inventory" && !values.target && !values["prepare-source"] && values.verify === undefined;
let listedInstances = new Map<string, ListedCheckoutInstance>();
let evidenceGaps: string[] = [];
let sourceOverrides = new Map<string, string>();

/** With `refusals`, a source that does not apply to its target's current state refuses that target alone. */
function parseSourceOverrides(targets: Set<string>, refusals?: Map<string, string>): Map<string, string> {
  const overrides = new Map<string, string>();
  for (const arg of values.source ?? []) {
    const at = arg.indexOf("=");
    if (at <= 0 || at === arg.length - 1) usage(`--source ${arg} is not <checkout>=<repository>`);
    const path = targetPath(arg.slice(0, at));
    const repository = realpath(arg.slice(at + 1)) || resolve(arg.slice(at + 1));
    if (!targets.has(path)) usage(`--source ${path} names no checkout in this command`);
    if (overrides.has(path) || refusals?.has(path)) usage(`--source names ${path} more than once`);
    const refuse = (message: string) => {
      if (!refusals) usage(message);
      refusals.set(path, message);
    };
    const location = nativeLocations.find((candidate) => candidate.path === path && candidate.partlyDeleted);
    if (!location) {
      refuse(`--source applies only to a partly deleted task copy: ${path}`);
      continue;
    }
    const source = sourceResult(repository);
    if (!source || source instanceof Error) refuse(`--source repository is not a readable Git repository: ${repository}${source instanceof Error ? ` (${source.message})` : ""}`);
    else if (inside(repository, location.entry) || inside(source.commonDir, location.entry)) refuse(`--source cannot name the task copy itself: ${repository}`);
    else overrides.set(path, repository);
  }
  return overrides;
}

function leaseDetectionGap(): string | undefined {
  if (!ownSession) return "PI_SESSION_ID is not set, so the run cannot prove it sees session leases; start /skill:vstack-clean from an omp session";
  if (leases.gap !== undefined) return leases.gap;
  if (!sessionHeaders.some((s) => s.id === ownSession)) return `the running session ${ownSession} has no session file under ${sessionRoots.join(", ")}, so other sessions may be missing too; supply its readable session directory with --sessions`;
  const missing = [...leases.held.keys()].filter((id) => !sessionHeaders.some((s) => s.id === id));
  if (missing.length > 0) return `live sessions have no readable current header (${missing.join(", ")}), so their checkouts are unknown; restore header access or supply their session directories with --sessions`;
  if (leases.unreadable.size > 0) return `live sessions have files that this run cannot read (${[...leases.unreadable].map(([file, pid]) => pid === null ? file : `${file} in process ${pid}`).join(", ")}), so their checkouts are unknown; restore those files`;
  return undefined;
}

function gatherOwnership(): string | undefined {
  try {
    progress("evidence", { stage: "session headers" });
    sessionHeaders = readSessions();
    progress("evidence", { stage: "live ownership" });
    // lsof unions its selections unless -a is supplied, so one scan covers every process's cwd and this user's open session files.
    const native = process.platform === "linux" || process.platform === "win32"
      ? undefined
      : run(["lsof", "-n", "-P", "-d", "cwd", "-u", String(process.getuid!()), "-Fpcfn"]);
    const buf = Buffer.alloc(1 << 16);
    const open = new Map<string, { file: string; pid: number }>();
    const headerless: string[] = [];
    const unreadable = new Map<string, number | null>();
    let discovered = false;
    const files = native ? parseOpenFiles(native.out) : process.platform === "linux" ? listOpenFiles() : new Map<string, number>();
    for (const [file, pid] of files) {
      if (!file.endsWith(".jsonl")) continue;
      try {
        accessSync(file, constants.R_OK);
      } catch {
        if (existsSync(file)) unreadable.set(file, pid);
        else {
          const id = archiveSessionId(basename(file));
          if (id) headerless.push(id);
        }
        continue;
      }
      const header = readHeader(file, buf);
      if (!header) {
        const id = archiveSessionId(basename(file));
        if (isBrokenArchive(file, buf)) unreadable.set(file, pid);
        else if (id) headerless.push(id);
        continue;
      }
      open.set(header.id, { file, pid });
      const root = dirname(file);
      if (sessionRoots.some((existing) => inside(root, existing))) continue;
      sessionRoots.push(root);
      discovered = true;
    }
    if (discovered) sessionHeaders = readSessions();
    const withoutHeader = [...sessionDirectories.values()].flatMap((dir) => dir.files).concat(registeredSessionFiles().filter((file) => existsSync(file)))
      .filter((file) => !headersByFile.has(file));
    headerless.push(...withoutHeader.flatMap((file) => archiveSessionId(basename(file)) ?? []));
    const ids = [...sessionHeaders.map((s) => s.id), ...open.keys(), ...headerless];
    const observed = captureSessionLeases(ownSession, home, ids, files).read(ids);
    const held = new Map<string, number | null>();
    for (const id of observed.held) held.set(id, open.get(id)?.pid ?? null);
    for (const [id, { file, pid }] of open) if (existsSync(file)) held.set(id, pid);
    const isHeldFolder = (dir: string) => held.has(archiveSessionId(basename(dir)) ?? "") || held.has(headersByFile.get(`${dir}.jsonl`)?.id ?? "");
    for (const file of withoutHeader) {
      if (archiveSessionId(basename(file))) continue;
      let dir = dirname(file);
      while (dir !== dirname(dir) && !isHeldFolder(dir)) dir = dirname(dir);
      if (dir !== dirname(dir) && isBrokenArchive(file, buf)) unreadable.set(file, null);
    }
    leases = { gap: observed.gap, held, unreadable };
    sessionHeaders = sessionHeaders.flatMap((header) => {
      if (!held.has(header.id)) return [header];
      const current = readHeader(header.file, buf);
      if (current) headersByFile.set(header.file, current);
      else headersByFile.delete(header.file);
      return current ? [current] : [];
    });
    cwds = processCwds(native);
    return undefined;
  } catch (error) {
    leases = { held: new Map(), unreadable: new Map() };
    cwds = { ok: false, list: [] };
    return `cannot establish shared ownership evidence: ${String(error)}`;
  }
}

function refreshLocalCheckoutEvidence() {
  progress("evidence", { stage: "native listing" });
  const native = listNativeCheckoutsForCleanup(base);
  listing = native.listing;
  if (command === "inventory") {
    for (const path of listing.kindConflicts.keys()) throw new Error(`cannot account for duplicate checkout path: ${path}`);
  }
  nativeLocations = native.locations;
  listedInstances = native.instances;
  const ownershipFailure = gatherOwnership();
  progress("evidence", { stage: "ovnfs listing" });
  const virtual = listOvnfsCheckoutsForCleanup();
  ovnfs = virtual.listing;
  for (const [path, instance] of virtual.instances) {
    if (listing.kindConflicts.has(path)) continue;
    if (listedInstances.has(path)) throw new Error(`cannot account for duplicate checkout path: ${path}`);
    listedInstances.set(path, instance);
  }
  sources.clear();
  const sourcePaths = new Set<string>();
  for (const { source } of ovnfs.checkouts) {
    const result = sourceResult(source);
    if (result && !(result instanceof Error)) sourcePaths.add(source);
  }
  const located = cleanupOvnfsLocations(base, ovnfs, sourcePaths, listing.ovnfsParentRepos);
  ovnfsLocations = located.locations;
  // A linked wrapper is accounted for by its checkout's record; another keeps its own record with the reason its link failed.
  nativeLocations = nativeLocations.flatMap((location) => {
    const wrapper = location.unsupportedLayout ? located.wrappers.get(location.entry) : undefined;
    if (!wrapper) return [location];
    return wrapper.link === "linked" ? [] : [{ ...location, gaps: [wrapper.reason], gapCode: wrapper.link === "absent" ? "record-without-checkout" : "record-unconfirmed" }];
  });
  const virtualPaths = new Set(ovnfs.checkouts.map(({ path }) => path));
  unconfirmedOvnfs = new Map([...listing.ovnfsParentRepos.keys()].filter((path) => !virtualPaths.has(path)).map((path) => [path, ovnfs.ok
    ? `omp lists ovnfs checkout ${path}, but ovnfs does not list it`
    : `omp lists ovnfs checkout ${path}, but the ovnfs listing is unavailable to confirm it`]));
  for (const path of unconfirmedOvnfs.keys()) {
    if (listedInstances.has(path)) throw new Error(`cannot account for duplicate checkout path: ${path}`);
  }
  evidenceGaps = [ownershipFailure, leaseDetectionGap(), cwds.ok ? undefined : cwds.reason, listing.ok ? undefined : listing.reason, ovnfs.ok ? undefined : ovnfs.reason].filter((g): g is string => !!g);
  progress("evidence", { stage: "complete", blockers: evidenceGaps });
}

interface Owner {
  type: "session" | "task" | "process";
  id?: string;
  pid?: number | null;
  file?: string;
  command?: string;
}

type Kind = "linked-worktree" | "orphaned-worktree" | "task-isolation" | "standalone-clone" | "ovnfs" | "excluded";
type Verdict = "owned" | "uncertain" | "unused";
type State = "clean" | "dirty" | "unknown" | "not checked";
type Outcome = "inspected" | "protected" | "contents deferred" | "inspection failed" | "vanished" | "replaced" | "partly deleted";
type Failure = { stage: "layout" | "source resolution" | "inspection"; error: string };
/** Callers sort by the code. The text is for people and can change. */
export type ReasonCode = "no-source" | "no-origin" | "source-of-others" | "record-without-checkout" | "record-unconfirmed" | "unknown-layout"
  | "out-of-scope" | "unlisted" | "evidence-gap" | "other";
export type SkipCode = "changed" | "source";
type Reason = { code: ReasonCode; text: string };
type NativeLocation = CheckoutLocation & { gapCode?: ReasonCode };
const uncoded = (text: string): Reason => ({ code: "other", text });

interface Checkout {
  path: string;
  entry: string;
  kind: Kind;
  outcome: Outcome;
  instance_id?: string;
  failure?: Failure;
  verdict: Verdict;
  reasons: string[];
  /** The code of each entry in `reasons`, in the same order. */
  reason_codes: ReasonCode[];
  owners: Owner[];
  state: State;
  changes: Record<string, string[]>;
  unique_history: Tip[];
  branch: string | null;
  fingerprint: "" | Fingerprint;
  sessions: SessionLink[];
  moved_sessions: SessionLink[];
  integration?: Integration;
  automatic?: boolean;
  source_git_dir?: string;
  git_common_dir?: string;
  branch_ref?: string;
  ovnfs?: { name: string; source: string; record?: string };
  /** The task wrapper of a linked ovnfs checkout, with the reasons it cannot be retired after the checkout's removal. */
  wrapper?: { entry: string; reasons: string[] };
  partly_deleted?: PartlyDeleted;
}

interface PartlyDeleted {
  size_bytes: number | null;
  owner_marker: { modified: string; age_days: number } | null;
  source_checkout?: string | null;
  unverified_ignored?: UnverifiedIgnored[];
}

/** An owner keeps a checkout. Without one, any missing evidence keeps it as uncertain. */
function verdictOf(owners: Owner[], gaps: Reason[]): Pick<Checkout, "verdict" | "reasons" | "reason_codes"> {
  if (owners.length > 0) return { verdict: "owned", reasons: [], reason_codes: [] };
  return { verdict: gaps.length > 0 ? "uncertain" : "unused", reasons: gaps.map(({ text }) => text), reason_codes: gaps.map(({ code }) => code) };
}

const sharedGaps = () => evidenceGaps.map((text): Reason => ({ code: "evidence-gap", text }));

interface ProcessCwd {
  pid: number;
  command: string;
  cwd: string;
}

function processCwds(native: ReturnType<typeof run> | undefined): { ok: boolean; reason?: string; list: ProcessCwd[] } {
  const list: ProcessCwd[] = [];
  if (process.platform === "linux") {
    for (const name of readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      try {
        const cwd = readlinkSync(`/proc/${name}/cwd`);
        const command = readFileSync(`/proc/${name}/comm`, "utf8").trim();
        list.push({ pid: Number(name), command, cwd });
      } catch {
      }
    }
    return { ok: true, list };
  }
  if (process.platform === "win32") return { ok: false, reason: "process working directories are not readable on Windows", list };
  const r = native!;
  if (!r.out && r.code !== 0) return { ok: false, reason: `lsof could not list process working directories: ${r.err.trim() || `exit ${r.code}`}`, list };
  let cur: Partial<ProcessCwd> = {};
  let descriptor = "";
  for (const line of r.out.split("\n")) {
    if (line.startsWith("p")) { cur = { pid: Number(line.slice(1)) }; descriptor = ""; }
    else if (line.startsWith("c")) cur.command = line.slice(1);
    else if (line.startsWith("f")) descriptor = line.slice(1);
    else if (line.startsWith("n") && descriptor === "cwd" && cur.pid) list.push({ pid: cur.pid, command: cur.command ?? "", cwd: line.slice(1) });
  }
  return { ok: true, list };
}


/** A process's start token, read the way omp records it in a task marker, or null when the OS cannot report it. */
function processStartToken(pid: number): string | null {
  if (process.platform === "linux") {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const token = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
      return token || null;
    } catch {
      return null;
    }
  }
  const r = run(["ps", "-o", "lstart=", "-p", String(pid)]);
  return r.code === 0 && r.out.trim() ? r.out.trim() : null;
}

/** Only "no such process" counts as dead: EPERM means a live process this user cannot signal. */
function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

/** The live task that owns a sandbox, as omp's marker records it. A pid wearing a different start token is recycled. */
function taskOwner(entry: string): { owner?: Owner; gap?: string } {
  const { file, marker, gap } = taskMarker(entry);
  if (gap) return { gap };
  const { pid, id, startToken } = marker ?? {};
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return { gap: `${file} names no valid pid` };
  if (!pidAlive(pid)) return {};
  if (typeof startToken === "string" && startToken.length > 0) {
    const current = processStartToken(pid);
    if (current !== null && current !== startToken) return {};
  }
  return { owner: { type: "task", id: typeof id === "string" ? id : undefined, pid } };
}

interface Source {
  commonDir: string;
  checkout: string | null;
}

function mainCheckout(commonDir: string): string | null {
  const lines = requireGit(run(["git", `--git-dir=${commonDir}`, "worktree", "list", "--porcelain"]), "worktree list").split("\n");
  return lines[0]?.startsWith("worktree ") && !lines.includes("bare") ? lines[0].slice("worktree ".length) : null;
}

function sourceOf(path: string, entry: string, kind: Kind, visiting: Set<string>): Source | null {
  const parent = listing.parentRepos.get(entry);
  if (parent && !inside(parent, entry)) return sourceRepository(parent, visiting);
  if (kind === "linked-worktree") {
    const commonDir = requireGit(run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], path), "rev-parse --git-common-dir").trim();
    const main = commonDir ? mainCheckout(commonDir) : null;
    return commonDir && lstat(commonDir)?.isDirectory() && !inside(commonDir, entry)
      ? { commonDir, checkout: main === path ? null : main } : null;
  }
  if (kind === "task-isolation") {
    for (const s of sessionHeaders.filter((h) => inside(h.cwd, entry))) {
      let parent: SessionHeader | undefined = s;
      while (parent && inside(parent.cwd, entry)) {
        const file: string = `${parent.file.slice(0, parent.file.lastIndexOf(sep))}.jsonl`;
        parent = sessionHeaders.find((h): boolean => h.file === file);
      }
      if (!parent || !existsSync(parent.cwd)) continue;
      const top = requireGit(run(["git", "rev-parse", "--show-toplevel"], parent.cwd), "rev-parse --show-toplevel").trim();
      if (!top) continue;
      const source = sourceRepository(top, visiting);
      return source ? { commonDir: source.commonDir, checkout: top } : null;
    }
  }
  let objects: string;
  try {
    objects = readFileSync(join(path, ".git", "objects", "info", "alternates"), "utf8").split("\n")[0].trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  if (!objects) return null;
  const commonDir = resolve(join(path, ".git", "objects"), objects, "..");
  if (!lstat(commonDir)?.isDirectory() || inside(commonDir, entry)) return null;
  const sourceGitDir = realpath(commonDir);
  if (!sourceGitDir) return null;
  const checkout = [...ovnfs.checkouts, ...nativeLocations].find(({ path }) => {
    try {
      const git = join(path, ".git");
      const metadata = lstat(git);
      const gitdir = metadata?.isDirectory() ? git : metadata?.isFile() ? registeredGitDir(path).gitdir : "";
      return !!gitdir && realpath(gitdir) === sourceGitDir;
    } catch {
      return false;
    }
  })?.path ?? mainCheckout(commonDir);
  if (!checkout) return null;
  const top = requireGit(run(["git", "rev-parse", "--show-toplevel"], checkout), "rev-parse --show-toplevel").trim();
  if (!top) return null;
  const source = sourceRepository(top, visiting);
  return source ? { commonDir: source.commonDir, checkout: top } : null;
}

function sourceRepository(path: string, visiting = new Set<string>()): Source | null {
  const result = sourceResult(path, visiting);
  if (result instanceof Error) throw result;
  return result;
}

function sourceResult(path: string, visiting = new Set<string>()): Source | null | Error {
  path = realpath(path) || resolve(path);
  const previous = sources.get(path);
  if (previous !== undefined) return previous;
  if (visiting.has(path)) return null;
  visiting.add(path);
  try {
    const source = resolveSource(path, visiting);
    sources.set(path, source);
    return source;
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    sources.set(path, failure);
    return failure;
  } finally {
    visiting.delete(path);
  }
}

function resolveSource(path: string, visiting: Set<string>): Source | null {
  let source: Source | null = null;
  const mounted = ovnfs.checkouts.find((checkout) => inside(path, checkout.path));
  const native = nativeLocations.find((location) => inside(path, location.path));
  if (mounted) source = sourceRepository(mounted.source, visiting);
  else if (native) {
    if (native.layoutError) throw native.layoutError;
    if (native.kind !== "excluded") {
      source = sourceOf(native.path, native.entry, native.kind === "worktree" ? "linked-worktree" : native.kind, visiting);
    }
  } else if (lstat(path)?.isDirectory()) {
    const result = run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir", "--is-bare-repository"], path);
    const [commonDir, bare] = requireGit(result, "rev-parse --git-common-dir").trim().split("\n");
    const checkout = bare === "true" ? null
      : requireGit(run(["git", "rev-parse", "--show-toplevel"], path), "rev-parse --show-toplevel").trim();
    source = { commonDir, checkout };
  }
  if (!source) {
    for (const header of sessionHeaders.filter((header) => header.cwd === path)) {
      const parent = sessionHeaders.find((candidate) => candidate.file === `${dirname(header.file)}.jsonl`);
      if (parent) source = sourceRepository(parent.cwd, visiting);
      if (source) break;
    }
  }
  return source;
}

const neverComparedNames = new Set(NEVER_COMPARED.names);

function isDisposableIgnoredName(name: string): boolean {
  return neverComparedNames.has(name) || NEVER_COMPARED.suffixes.some((suffix) => name.endsWith(suffix));
}

function expandIgnored(root: string, rel: string, paths: string[]) {
  if (lstat(join(root, rel))?.isDirectory()) {
    let names: string[];
    try {
      names = readdirSync(join(root, rel)).sort();
    } catch {
      paths.push(rel);
      return;
    }
    for (const name of names) {
      if (!isDisposableIgnoredName(name)) expandIgnored(root, `${rel}/${name}`, paths);
    }
  } else paths.push(rel);
}


/** Where a link points: its path inside its own checkout when it stays inside, else its absolute target. */
function linkTarget(root: string, rel: string, text: string): string {
  const target = resolve(dirname(join(root, rel)), text);
  return inside(target, root) ? `checkout:${target.slice(root.length)}` : target;
}

type IgnoredPreservation = readonly [result: "same" | "unique" | "unverified", source?: string];

async function compareIgnored(path: string, ref: string | null, rel: string, target: ReturnType<typeof lstat>, content: string, slot: number): Promise<IgnoredPreservation> {
  if (!ref || !target || content === "missing" || content === "unverified") return ["unverified"];
  try {
    const file = join(ref, rel);
    const source = lstat(file);
    if (target.isSymbolicLink()) {
      if (!source?.isSymbolicLink()) return ["unique"];
      const preserved = linkTarget(ref, rel, readlinkSync(file));
      return [linkTarget(path, rel, content.slice("link:".length)) === preserved ? "same" : "unique", preserved];
    }
    if (!target.isFile()) return ["unverified"];
    if (!source?.isFile() || target.size !== source.size) return ["unique"];
    const preserved = await contentStamp(file, source, slot);
    if (preserved === "missing" || preserved === "unverified") return ["unverified"];
    return [content === preserved ? "same" : "unique", preserved];
  } catch {
    return ["unverified"];
  }
}

interface WorkState {
  state: "clean" | "dirty" | "unknown";
  changes: Record<string, string[]>;
  stamp: unknown[] | null;
}

/** Streams one regular file into `hash` through the shared content buffers and counters; throws when it cannot be read. */
async function hashFile(file: string, hash: ReturnType<typeof createHash>, slot: number): Promise<string> {
  let handle: FileHandle | undefined;
  try {
    handle = await open(file, "r");
    contentReads.files++;
    peakOpenContentFiles = Math.max(peakOpenContentFiles, ++openContentFiles);
    const buf = contentBuffers[slot] ??= Buffer.allocUnsafe(CONTENT_BUFFER_BYTES);
    for (;;) {
      const { bytesRead } = await handle.read(buf, 0, buf.length, null);
      if (bytesRead === 0) break;
      countContentBytes(file, bytesRead);
      hash.update(buf.subarray(0, bytesRead));
    }
    return hash.digest("hex");
  } finally {
    if (handle) {
      try {
        await handle.close();
      } finally {
        openContentFiles--;
      }
    }
  }
}

async function contentStamp(file: string, st: ReturnType<typeof lstat>, slot: number): Promise<string> {
  try {
    if (!st) return "missing";
    if (st.isSymbolicLink()) return `link:${readlinkSync(file)}`;
    if (!st.isFile()) return "unverified";
    return await hashFile(file, createHash("sha256"), slot);
  } catch {
    return "unverified";
  }
}

function workingEntry(path: string, rel: string): string | undefined {
  try {
    const st = lstatSync(join(path, rel));
    if (!st.isFile() && !st.isSymbolicLink()) return undefined;
    const hash = st.isSymbolicLink()
      ? Bun.spawnSync(["git", "hash-object", "--stdin"], { cwd: path, stdin: Buffer.from(readlinkSync(join(path, rel))), stdout: "pipe", stderr: "pipe" })
      : Bun.spawnSync(["git", "--literal-pathspecs", "hash-object", "--no-filters", "--", rel], { cwd: path, stdout: "pipe", stderr: "pipe" });
    if (hash.exitCode !== 0) return undefined;
    const mode = st.isSymbolicLink() ? "120000" : st.mode & 0o111 ? "100755" : "100644";
    return `${mode} ${hash.stdout.toString().trim()}`;
  } catch {
    return undefined;
  }
}

async function workState(path: string, ref: string | null): Promise<WorkState> {
  const status = requireGit(run(["git", "status", "--porcelain=v2", "-z", "--untracked-files=all", "--ignored"], path), "status");
  const changes: Record<string, string[]> = { staged: [], unstaged: [], unmerged: [], untracked: [], ignored_unique: [], ignored_unverified: [] };
  const ignoredTokens: number[] = [];
  const tokens = status.split("\0");
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.startsWith("! ")) ignoredTokens.push(i);
    else if (t.startsWith("? ")) changes.untracked.push(t.slice(2));
    else if (t.startsWith("1 ") || t.startsWith("2 ")) {
      const fields = t.split(" ");
      const file = fields.slice(t.startsWith("1 ") ? 8 : 9).join(" ");
      if (fields[1][0] !== ".") changes.staged.push(file);
      if (fields[1][1] !== ".") changes.unstaged.push(file);
      if (t.startsWith("2 ")) {
        const original = tokens[++i];
        if (fields[1][0] !== ".") changes.staged.push(original);
        if (fields[1][1] !== ".") changes.unstaged.push(original);
      }
    } else if (t.startsWith("u ")) changes.unmerged.push(t.split(" ").slice(10).join(" "));
  }
  if (plainInventory && (changes.staged.length || changes.unstaged.length || changes.unmerged.length || changes.untracked.length)) {
    for (const key of Object.keys(changes)) if (changes[key].length === 0) delete changes[key];
    return { state: "dirty", changes, stamp: null };
  }
  const ignored: string[] = [];
  const discarded = new Set<number>();
  for (const i of ignoredTokens) {
    const rel = tokens[i].slice(2).replace(/\/$/, "");
    const before = ignored.length;
    if (!rel.split("/").some(isDisposableIgnoredName)) expandIgnored(path, rel, ignored);
    if (ignored.length === before) discarded.add(i);
  }
  const stampedStatus = discarded.size ? tokens.filter((_, i) => !discarded.has(i)).join("\0") : status;
  const flags = requireGit(run(["git", "ls-files", "-v", "-z"], path), "ls-files");
  const hidden = flags.split("\0").filter((line) => line[0] === "S" || /^[a-z]/.test(line)).map((line) => line.slice(2));
  let hiddenUnknown = false;
  if (hidden.length > 0) {
    const index = requireGit(run(["git", "--literal-pathspecs", "ls-files", "--stage", "-z", "--", ...hidden], path), "ls-files --stage");
    const entries = new Map(index.split("\0").filter(Boolean).map((line) => {
      const at = line.indexOf("\t");
      const [mode, sha, stage] = line.slice(0, at).split(" ");
      return [line.slice(at + 1), stage === "0" ? `${mode} ${sha}` : "unmerged"];
    }));
    for (const rel of hidden) {
      const actual = workingEntry(path, rel);
      if (!actual || !entries.has(rel)) {
        (changes.unreadable ??= []).push(rel);
        hiddenUnknown = true;
      } else if (actual !== entries.get(rel) && !changes.unstaged.includes(rel)) changes.unstaged.push(rel);
    }
  }
  const ignoredPaths = new Set(ignored);
  const paths = [...new Set([...Object.values(changes).flat(), ...ignored, ...hidden])];
  const evidence = {
    stamps: new Array<unknown>(paths.length + 2),
    preservation: new Array<IgnoredPreservation | undefined>(paths.length),
  };
  evidence.stamps[0] = stampedStatus;
  evidence.stamps[1] = flags;
  await readInOrder(paths, async (rel, slot, index) => {
    const file = join(path, rel);
    const st = lstat(file);
    const content = await contentStamp(file, st, slot);
    const preservation = ignoredPaths.has(rel) ? await compareIgnored(path, ref, rel, st, content, slot) : undefined;
    evidence.stamps[index + 2] = st ? [rel, st.size, st.mtimeMs, st.ctimeMs, st.ino, st.mode, content, preservation] : [rel, preservation];
    evidence.preservation[index] = preservation;
  });
  for (let index = 0; index < paths.length; index++) {
    const preservation = evidence.preservation[index];
    if (!preservation) continue;
    const [result] = preservation;
    if (result === "unique") changes.ignored_unique.push(paths[index]);
    else if (result === "unverified") changes.ignored_unverified.push(paths[index]);
  }
  const listed = Object.values(changes).flat();
  for (const k of Object.keys(changes)) if (changes[k].length === 0) delete changes[k];
  return { state: hiddenUnknown ? "unknown" : listed.length > 0 ? "dirty" : "clean", changes, stamp: evidence.stamps };
}

interface Tip {
  ref: string;
  sha: string;
}

/** The ids among `ids` that name an object of `type` in the repository `gitArgs` selects. */
function presentObjects(gitArgs: string[], ids: string[], type: "commit" | "blob"): Set<string> {
  const check = Bun.spawnSync(["git", ...gitArgs, "cat-file", "--batch-check=%(objectname) %(objecttype)"], { stdin: Buffer.from(`${ids.join("\n")}\n`), stdout: "pipe", stderr: "pipe" });
  if (check.exitCode !== 0) throw new Error(check.stderr.toString().trim() || `git cat-file exit ${check.exitCode}`);
  return new Set(check.stdout.toString().split("\n").filter((line) => line.endsWith(` ${type}`)).map((line) => line.split(" ")[0]));
}

function unreached(gitArgs: string[], tips: Tip[], not: string[]): Set<string> {
  const shas = [...new Set(tips.map((t) => t.sha))];
  if (shas.length === 0) return new Set();
  const found = presentObjects(gitArgs, shas, "commit");
  const present = shas.filter((s) => found.has(s));
  const missing = shas.filter((s) => !found.has(s));
  if (present.length === 0) return new Set(missing);
  const listed = new Set(requireGit(run(["git", ...gitArgs, "rev-list", ...present, "--not", ...not]), "rev-list").split("\n"));
  return new Set([...missing, ...present.filter((s) => listed.has(s))]);
}

// git matches `--exclude` before `--remotes` against the name below `refs/remotes/`, and before `--all` against the full ref.
const REMOTES_EXCEPT_OVNFS = ["--exclude=ovnfs/*", "--remotes"];
const ALL_REFS_EXCEPT_OVNFS = ["--exclude=refs/remotes/ovnfs/*", "--all"];

function uniqueHistory(path: string, kind: Kind, source: Source, head: string, detached: boolean): Tip[] {
  if (kind === "linked-worktree") {
    if (!detached) return [];
    const tips = [{ ref: "HEAD", sha: head }];
    const lost = unreached(["-C", path], tips, ["--branches", "--tags", ...REMOTES_EXCEPT_OVNFS, ...stashShas(["-C", path])]);
    return tips.filter((t) => lost.has(t.sha));
  }
  const tips: Tip[] = requireGit(run(["git", "for-each-ref", "--format=%(if)%(*objectname)%(then)%(*objectname)%(else)%(objectname)%(end) %(refname)", "refs/heads", "refs/tags"], path), "for-each-ref")
    .split("\n")
    .filter(Boolean)
    .map((l) => ({ sha: l.slice(0, l.indexOf(" ")), ref: l.slice(l.indexOf(" ") + 1) }));
  if (detached) tips.push({ ref: "HEAD", sha: head });
  stashShas(["-C", path]).forEach((sha, i) => tips.push({ ref: `stash@{${i}}`, sha }));
  const lost = unreached(["-C", path], tips, REMOTES_EXCEPT_OVNFS);
  const inSource = unreached([`--git-dir=${source.commonDir}`], tips.filter((t) => lost.has(t.sha)), ALL_REFS_EXCEPT_OVNFS);
  const sourceStashes = new Set(stashShas([`--git-dir=${source.commonDir}`]));
  return tips.filter((t) => inSource.has(t.sha) && !sourceStashes.has(t.sha));
}

function stashShas(gitArgs: string[]): string[] {
  // An exact glob expands to no revisions when the stash ref is absent.
  return requireGit(run(["git", ...gitArgs, "log", "-g", "--format=%H", "--glob=refs/stas[h]", "--"]), "log refs/stash").split("\n").filter(Boolean);
}

function treeStamp(root: string, rel = ""): unknown[] {
  const st = lstat(join(root, rel));
  if (!st) return [];
  const own = [rel, st.size, st.mtimeMs, st.mode];
  if (!st.isDirectory()) return [own];
  return [own, ...readdirSync(join(root, rel)).sort().flatMap((n) => treeStamp(root, rel ? `${rel}/${n}` : n))];
}

function registeredGitDir(path: string): { gitdir: string; exists: boolean } {
  const text = readFileSync(join(path, ".git"), "utf8");
  const m = /^gitdir:\s*(.+?)\s*$/m.exec(text);
  const gitdir = m ? resolve(path, m[1]) : "";
  return { gitdir, exists: !!gitdir && !!lstat(gitdir)?.isDirectory() };
}

/** The session dir names omp gives a cwd: home-relative, temp-relative, or absolute. */
function sessionDirNames(path: string): string[] {
  const enc = (s: string) => s.replace(/[/\\:]/g, "-");
  const names = [`--${enc(path.replace(/^[/\\]/, ""))}--`];
  for (const [root, prefix] of [[realpath(tmpdir()), "-tmp-"], [realpath(homedir()), "-"]] as const) {
    if (root && inside(path, root)) names.push(path === root ? prefix.replace(/-$/, "") || "-" : `${prefix}${enc(path.slice(root.length + 1))}`);
  }
  return names;
}

interface SessionLink {
  id: string;
  file: string;
  live: boolean;
}

function sessionLinks(entry: string): { sessions: SessionLink[]; moved: SessionLink[] } {
  const link = (s: SessionHeader): SessionLink => ({ id: s.id, file: s.file, live: leases.held.has(s.id) });
  const here = sessionHeaders.filter((s) => s.dirs.some((d) => inside(d, entry)));
  const names = new Set(sessionDirNames(entry));
  const moved = sessionHeaders.filter((s) => !here.includes(s) && s.previous.some((f) => names.has(basename(dirname(f)))));
  return { sessions: here.map(link), moved: moved.map(link) };
}

function inspectOrphan(path: string, gitdir: string, gaps: Reason[], inspection: Inspection): Checkout {
  const { sessions, moved } = sessionLinks(path);
  const owners = ownersOf(path, [], sessions);
  const { verdict, reasons, reason_codes } = verdictOf(owners, [...sharedGaps(), ...gaps]);
  const fingerprint = verdict !== "unused" ? "" : makeFingerprint(inspection.kind, treeStamp(path));
  const unreadable = [`the repo no longer has this worktree's registration (${gitdir || "no gitdir line"}), so git cannot read its changes`];
  return { path, entry: path, kind: "orphaned-worktree", outcome: "protected", verdict, reasons, reason_codes, owners, state: "unknown", changes: { unreadable }, unique_history: [], branch: null, fingerprint, sessions, moved_sessions: moved };
}

function ownersOf(entry: string, entryOwners: Owner[], sessions: SessionLink[]): Owner[] {
  const processOwners = cwds.list.filter((p) => inside(p.cwd, entry)).map((p): Owner => ({ type: "process", pid: p.pid, command: p.command }));
  return [...entryOwners, ...processOwners, ...sessions.filter((s) => s.live).map((s): Owner => ({ type: "session", id: s.id, file: s.file, pid: leases.held.get(s.id) ?? null }))];
}

interface RemoteDefault {
  source_git_dir: string;
  remote: string;
  url: string;
  ref: string;
  sha: string;
}

interface Integration {
  status: "verified" | "unresolved";
  /** The contents were compared with `default`, and a path is not the same. */
  differs?: true;
  reason?: string;
  default?: RemoteDefault;
  ref?: string;
  paths?: string[];
}

type RemoteFact = RemoteDefault | string;
type Inspection = { kind: "discovery" } | { kind: "targeted"; remoteFact: (commonDir: string) => RemoteFact };

const discoveryInspection: Inspection = { kind: "discovery" };
const remoteDefaults = new Map<string, RemoteFact>();
const targetedInspection: Inspection = {
  kind: "targeted",
  remoteFact: (commonDir) => remoteDefaults.get(commonDir) ?? "no prepared remote-default facts were supplied for this source",
};

function remoteDefault(commonDir: string): RemoteFact {
  const cached = remoteDefaults.get(commonDir);
  const git = ["git", `--git-dir=${commonDir}`];
  const remotes = run([...git, "remote"]).out.trim().split("\n").filter((name) => name && !isOvnfsRemote(name));
  const remote = remotes.includes("origin") ? "origin" : remotes.length === 1 ? remotes[0] : undefined;
  let fact: RemoteDefault | string = "the source has no unambiguous remote";
  if (remote) {
    const url = run([...git, "remote", "get-url", remote]).out.trim();
    const advertised = run([...git, "ls-remote", "--symref", remote, "HEAD"]);
    const ref = /^ref: (refs\/heads\/[^\t\n]+)\tHEAD$/m.exec(advertised.out)?.[1];
    const sha = /^([0-9a-f]{40,64})\tHEAD$/m.exec(advertised.out)?.[1];
    if (advertised.code !== 0 || !url || !ref || !sha) fact = "the source remote HEAD could not be verified";
    else if (typeof cached === "object" && cached.url === url && cached.remote === remote && cached.ref === ref && cached.sha === sha) fact = cached;
    else {
      const fetch = run([...git, "fetch", "--no-tags", "--no-write-fetch-head", remote, sha]);
      fact = fetch.code === 0 ? { source_git_dir: commonDir, remote, url, ref, sha } : "the advertised remote default commit could not be fetched";
    }
  }
  remoteDefaults.set(commonDir, fact);
  return fact;
}

function integrated(path: string, commonDir: string, work: WorkState, fact: RemoteFact): Integration {
  if (typeof fact === "string") return { status: "unresolved", reason: fact };
  const unresolved = (reason: string): Integration => ({ status: "unresolved", default: fact, ref: fact.ref, reason });
  const differs = (reason: string): Integration => ({ ...unresolved(reason), differs: true });
  if (run(["git", `--git-dir=${commonDir}`, "remote", "get-url", fact.remote]).out.trim() !== fact.url) return unresolved("the source remote identity changed after preparation");
  if (work.state !== "dirty" || work.changes.unmerged?.length) return unresolved("the tracked contents cannot be verified");
  if (run(["git", "cat-file", "-e", `${fact.sha}^{commit}`], path).code !== 0) {
    if (run(["git", "fetch", "--no-tags", "--no-write-fetch-head", fact.url, fact.sha], path).code !== 0) return unresolved("the remote default commit is unavailable in this checkout");
  }
  const base = run(["git", "merge-base", "HEAD", fact.sha], path);
  if (base.code !== 0) return unresolved("the checkout and remote default have no verified common base");
  const committed = run(["git", "diff", "--no-renames", "--name-only", "-z", base.out.trim(), "HEAD"], path);
  if (committed.code !== 0) return unresolved("the checkout's committed changes could not be read");
  const paths = [...new Set([...committed.out.split("\0").filter(Boolean), ...(work.changes.staged ?? []), ...(work.changes.unstaged ?? []), ...(work.changes.untracked ?? [])])].sort();
  if (paths.length === 0) return unresolved("there are no changed files to compare");
  const tree = run(["git", "--literal-pathspecs", "ls-tree", "-z", fact.sha, "--", ...paths], path);
  const index = run(["git", "--literal-pathspecs", "ls-files", "--stage", "-z", "--", ...paths], path);
  if (tree.code !== 0 || index.code !== 0) return unresolved("the remote tree or checkout index could not be read");
  const remoteEntries = new Map(tree.out.split("\0").filter(Boolean).map((line) => {
    const at = line.indexOf("\t");
    const name = line.slice(at + 1);
    const [mode, , sha] = line.slice(0, at).split(" ");
    return [name, `${mode} ${sha}`];
  }));
  const indexEntries = new Map(index.out.split("\0").filter(Boolean).map((line) => {
    const at = line.indexOf("\t");
    const [mode, sha, stage] = line.slice(0, at).split(" ");
    return [line.slice(at + 1), stage === "0" ? `${mode} ${sha}` : "unmerged"];
  }));
  for (const rel of paths) {
    const expected = remoteEntries.get(rel);
    if (work.changes.staged?.includes(rel) && indexEntries.get(rel) !== expected) return differs(`the staged version of ${rel} differs from the remote default`);
    const st = lstat(join(path, rel));
    if (!st) {
      if (expected !== undefined) return differs(`${rel} is missing locally but exists on the remote default`);
      continue;
    }
    const actual = workingEntry(path, rel);
    if (!actual || actual !== expected) return differs(`${rel} differs from the remote default`);
  }
  return { status: "verified", default: fact, ref: fact.ref, paths };
}

interface WrapperBinding {
  entry: string;
  /** The wrapper directory's identity, tied to the native listing that named it. */
  instance: string | null;
  /** A digest of each omp metadata file, or `missing`. */
  metadata: Record<string, string>;
}

/** omp releases whose source reads a task wrapper only to release its checkouts. */
const RETIREMENT_CHECKED_OMP = new Set(["19.2.1", "19.4.11", "19.5.0", "19.5.1"]);

/** Why the running omp is not a checked release, read once per command; null until read. */
let uncheckedOmpReason: string | undefined | null = null;

function uncheckedOmp(): string | undefined {
  if (uncheckedOmpReason !== null) return uncheckedOmpReason;
  let result: ReturnType<typeof run>;
  try {
    result = run(["omp", "--version"]);
  } catch (error) {
    result = { code: -1, out: "", err: String(error) };
  }
  const version = result.code === 0 ? /^omp\/(\S+)$/.exec(result.out.trim())?.[1] : undefined;
  uncheckedOmpReason = !version
    ? `cannot read the omp version (${(result.err || result.out).trim() || `exit ${result.code}`}), so its use of task wrappers is unchecked`
    : RETIREMENT_CHECKED_OMP.has(version) ? undefined : `omp ${version} is not a release whose task wrapper use was checked`;
  return uncheckedOmpReason;
}

const describeOwner = (owner: Owner) => [owner.type, owner.id, owner.pid, owner.command].filter((v) => v !== undefined && v !== null && v !== "").join(" ");

/** The live task, processes, and live sessions that work in task wrapper `entry`, or in `dir` where it was moved. */
function wrapperUsers(entry: string, task: Owner | undefined, dir = entry): Owner[] {
  const users = ownersOf(entry, task ? [task] : [], sessionLinks(entry).sessions);
  return dir === entry ? users : [...users, ...ownersOf(dir, [], [])];
}

const inUse = (entry: string, users: Owner[]) => `task wrapper ${entry} is in use: ${users.map(describeOwner).join(", ")}`;

/**
 * Why a linked task wrapper must stay after its checkout's removal. Cleanup retires only an unused wrapper that holds
 * nothing but omp's metadata, on a checked omp release, once fresh listings show every checkout it records gone.
 * `checkoutRemoved` adds the wrapper's own checkout to that check; inventory leaves it out because the checkout is still there.
 */
function wrapperReasons(record: OvnfsRunRecord, native: typeof listing, virtual: typeof ovnfs, checkoutRemoved: boolean): string[] {
  const { entry } = record;
  const reasons = record.gap ? [record.gap] : [];
  const omp = uncheckedOmp();
  if (omp) reasons.push(omp);
  const { owner, gap } = taskOwner(entry);
  if (gap) reasons.push(gap);
  const users = wrapperUsers(entry, owner);
  if (users.length) reasons.push(inUse(entry, users));
  try {
    const artifacts = wrapperArtifacts(entry);
    if (artifacts.length) reasons.push(`task wrapper ${entry} holds files other than omp's ovnfs task metadata (${artifacts.join(", ")})`);
  } catch (error) {
    reasons.push(`cannot read task wrapper ${entry}: ${String(error)}`);
  }
  if (!native.ok) reasons.push(native.reason ?? `the native omp listing is unavailable to identify task wrapper ${entry}`);
  else if (!native.paths.has(entry)) reasons.push(`omp does not list task wrapper ${entry}`);
  else if (native.ovnfsParentRepos.has(entry) || native.kindConflicts.has(entry)) reasons.push(`omp lists task wrapper ${entry} as an ovnfs checkout`);
  const dependents = [
    ...virtual.checkouts.filter((checkout) => inside(checkout.source, entry)).map(({ name }) => name),
    ...[...native.ovnfsParentRepos, ...native.kindConflicts].filter(([, parentRepo]) => parentRepo && inside(parentRepo, entry)).map(([path]) => path),
  ];
  if (dependents.length) reasons.push(`task wrapper ${entry} is the source for ovnfs checkouts: ${[...new Set(dependents)].join(", ")}`);
  if (!virtual.ok) {
    reasons.push(`the ovnfs listing is unavailable to confirm the checkouts that task wrapper ${entry} records`);
    return reasons;
  }
  const command = record.command && Bun.which(record.command);
  const same = (a: string, b: string) => (realpath(a) || a) === (realpath(b) || b);
  if (record.command && (!command || !virtual.command || !same(command, virtual.command))) {
    reasons.push(`task wrapper ${entry} records ovnfs command ${record.command}, which is not the ${virtual.command} that lists its checkouts`);
  }
  const listed = [record.start, ...checkoutRemoved ? [record.checkout] : []].filter((name) => name && virtual.checkouts.some((checkout) => checkout.name === name));
  if (listed.length) reasons.push(`task wrapper ${entry} records ovnfs checkouts that are still listed: ${listed.join(", ")}`);
  return reasons;
}

async function wrapperMetadata(dir: string): Promise<Record<string, string>> {
  const metadata: Record<string, string> = {};
  for (const name of OVNFS_WRAPPER_METADATA) metadata[name] = await contentStamp(join(dir, name), lstat(join(dir, name)), 0);
  return metadata;
}

async function wrapperEvidence(record: OvnfsRunRecord): Promise<{ report: NonNullable<Checkout["wrapper"]>; binding: WrapperBinding }> {
  const { entry } = record;
  const listed = listedInstances.get(entry);
  const instance = listed && listed !== "replaced" && "id" in listed ? listed.id : null;
  const reasons = wrapperReasons(record, listing, ovnfs, false);
  if (!instance && listing.ok && listing.paths.has(entry)) reasons.push(`task wrapper ${entry} identity could not be tied to the omp listing`);
  return { report: { entry, reasons }, binding: { entry, instance, metadata: await wrapperMetadata(entry) } };
}

async function inspect(path: string, entry: string, kind: Kind, source: Source | null, instance: string, entryOwners: Owner[], entryGaps: Reason[], inspection: Inspection, ovnfsIdentity?: Checkout["ovnfs"], wrapper?: WrapperBinding): Promise<Checkout> {
  progress("checkout", { stage: "ownership", path });
  const branch: string | null = null;
  const { sessions, moved } = sessionLinks(entry);
  const owners = ownersOf(entry, entryOwners, sessions);
  const { verdict, reasons, reason_codes } = verdictOf(owners, [...sharedGaps(), ...entryGaps]);
  const common: Pick<Checkout, "path" | "entry" | "kind" | "verdict" | "reasons" | "reason_codes" | "owners" | "branch" | "sessions" | "moved_sessions" | "git_common_dir" | "branch_ref"> = { path, entry, kind, verdict, reasons, reason_codes, owners, branch, sessions, moved_sessions: moved };
  if (verdict !== "unused" || !source) {
    progress("checkout", { stage: "protected", path, blockers: reasons, owners });
    return { ...common, outcome: "protected", state: "not checked", changes: {}, unique_history: [], fingerprint: "" };
  }
  const symbolicRef = run(["git", "symbolic-ref", "-q", "HEAD"], path);
  const headRef = symbolicRef.code === 1 && !symbolicRef.err ? null : requireGit(symbolicRef, "symbolic-ref HEAD").trim();
  common.branch = headRef?.replace(/^refs\/heads\//, "") ?? null;
  if (kind === "linked-worktree" && headRef !== null) common.branch_ref = headRef;
  const headArgs = kind === "linked-worktree" ? ["--path-format=absolute", "--git-common-dir", "HEAD"] : ["HEAD"];
  const revision = requireGit(run(["git", "rev-parse", ...headArgs], path), "rev-parse HEAD").trimEnd();
  const headOffset = revision.lastIndexOf("\n") + 1;
  if (kind === "linked-worktree" && headOffset) common.git_common_dir = revision.slice(0, headOffset - 1);
  const head = revision.slice(headOffset);
  progress("checkout", { stage: "contents", path });
  const before = { ...contentReads };
  const work = await workState(path, source.checkout);
  progress("contents", { stage: "complete", path, files: contentReads.files - before.files, bytes: contentReads.bytes - before.bytes });
  progress("checkout", { stage: "history", path });
  const unique_history = uniqueHistory(path, kind, source, head, common.branch === null);
  if (work.stamp === null) {
    progress("checkout", { stage: "complete", path, state: "dirty", automatic: false, blockers: unique_history.map(tip => `unique history: ${tip.ref}`) });
    return { ...common, outcome: "contents deferred", state: "dirty", changes: work.changes, unique_history, fingerprint: "", automatic: false, source_git_dir: source.commonDir };
  }
  const remoteFact = inspection.kind === "targeted" ? inspection.remoteFact(source.commonDir) : undefined;
  if (remoteFact !== undefined && work.state === "dirty") progress("checkout", { stage: "integration", path });
  const integration = remoteFact !== undefined && work.state === "dirty" ? integrated(path, source.commonDir, work, remoteFact) : undefined;
  const artifacts = ["ignored_unique", "ignored_unverified", "unmerged"].some((key) => work.changes[key]?.length);
  const automatic = unique_history.length === 0 && (work.state === "clean" || (integration?.status === "verified" && !artifacts));
  const fingerprint = makeFingerprint(inspection.kind, [
    instance, head, common.branch, work.stamp, unique_history, remoteFact, integration,
    ovnfsIdentity, ovnfsIdentity?.record ? await contentStamp(ovnfsIdentity.record, lstat(ovnfsIdentity.record), 0) : null,
    ...wrapper ? [wrapper] : [],
  ]);
  const source_git_dir = source.commonDir;
  progress("checkout", { stage: "complete", path, state: work.state, automatic, blockers: [...(work.changes.unreadable ?? []), ...(integration?.reason ? [integration.reason] : []), ...unique_history.map(tip => `unique history: ${tip.ref}`)] });
  return { ...common, outcome: work.state === "unknown" ? "protected" : "inspected", state: work.state, changes: work.changes, unique_history, fingerprint, integration, automatic, source_git_dir };
}

function removeTree(entry: string) {
  const st = lstat(entry);
  if (!st?.isDirectory() || !inside(entry, base) || entry === base) throw new Error(`refusing to remove ${entry}: not a dir under ${base}`);
  rmSync(entry, { recursive: true });
}

type Location = NativeLocation | OvnfsCleanupLocation;
type Instance = { id: string } | { error: unknown };

function observeInstance(location: Pick<CheckoutLocation, "path" | "entry" | "partlyDeleted"> & { kind: string }): Instance {
  try {
    return { id: locationInstance(location) };
  } catch (error) {
    return { error };
  }
}

async function inspectLocation(location: Location, inspection: Inspection): Promise<Checkout> {
  if ("layoutError" in location && location.layoutError) return failedInspection(location, "layout", location.layoutError);
  const instance = listedInstances.get(location.path);
  if (instance === "replaced") return replacedCheckout(location);
  if (!instance) return failedInspection(location, "layout", new Error("checkout identity was not tied to the listing"));
  if ("error" in instance && location.kind === "excluded" && !missingPath(location.path)) {
    return protectedLocation(location, "protected", locationGaps(location));
  }
  if ("error" in instance) return failedInspection(location, "layout", instance.error);
  let stage: Failure["stage"] = "source resolution";
  let checkout: Checkout;
  try {
    checkout = await inspectLocatedCheckout(location, instance.id, inspection, (next) => { stage = next; });
  } catch (error) {
    checkout = failedInspection(location, stage, error);
  }
  return plainInventory ? checkout : verifyInstance(location, instance, checkout);
}

function verifyInstance(location: Location, before: ListedCheckoutInstance | undefined, checkout: Checkout): Checkout {
  if (!before || before === "replaced" || "error" in before) return checkout;
  const after = observeInstance(location);
  if ("error" in after) return checkout.failure ? checkout : failedInspection(location, "layout", after.error);
  return before.id === after.id
    ? plainInventory ? { ...checkout, instance_id: before.id } : checkout
    : replacedCheckout(location);
}

function replacedCheckout(location: Location): Checkout {
  progress("checkout", { stage: "replaced", path: location.path });
  return protectedLocation(location, "replaced", [uncoded("a different checkout instance now occupies the listed path")]);
}

function failedInspection(location: Location, stage: Failure["stage"], error: unknown): Checkout {
  const { path } = location;
  const failure = { stage, error: String(error) };
  progress("checkout", { stage: "inspection failed", path, failure });
  return protectedLocation(location, "inspection failed", [uncoded(`${stage}: ${failure.error}`)], failure);
}

const OVNFS_GAP_CODES: Partial<Record<OvnfsCleanupLocation["gaps"][number]["kind"], ReasonCode>> = { scope: "out-of-scope", origin: "no-origin" };

function locationGaps(location: Location): Reason[] {
  if (location.kind === "ovnfs") return location.gaps.map(({ kind, message }) => ({ code: OVNFS_GAP_CODES[kind] ?? "other", text: message }));
  const code = location.gapCode ?? (location.unsupportedLayout ? "unknown-layout" : "other");
  return location.gaps.map((text) => ({ code, text }));
}

function protectedLocation(location: Location, outcome: "protected" | "replaced" | "inspection failed", reasons: Reason[], failure?: Failure): Checkout {
  const { path, entry, kind } = location;
  return {
    path, entry, kind: kind === "worktree" ? "linked-worktree" : kind, outcome, failure,
    verdict: "uncertain", reasons: reasons.map(({ text }) => text), reason_codes: reasons.map(({ code }) => code), owners: [], state: "not checked", changes: {}, unique_history: [],
    fingerprint: "", automatic: false, branch: null, sessions: [], moved_sessions: [],
    ...(kind === "ovnfs" ? { ovnfs: { name: location.name, source: location.source, record: location.record } } : {}),
    ...(kind === "ovnfs" && location.wrapper ? { wrapper: { entry: location.wrapper.entry, reasons: wrapperReasons(location.wrapper, listing, ovnfs, false) } } : {}),
  };
}

async function inspectLocatedCheckout(location: Location, instance: string, inspection: Inspection, atStage: (stage: Failure["stage"]) => void): Promise<Checkout> {
  const { path, entry, kind } = location;
  atStage("layout");
  const registered = kind === "worktree" ? registeredGitDir(path) : undefined;
  atStage("source resolution");
  const dependents = ovnfs.checkouts.filter((checkout) => inside(checkout.source, entry)).map(({ name }) => name);
  for (const claims of [listing.ovnfsParentRepos, listing.kindConflicts]) {
    for (const [dependent, parentRepo] of claims) {
      if (parentRepo && inside(parentRepo, entry) &&
        !ovnfs.checkouts.some((checkout) => checkout.path === dependent && checkout.source === parentRepo)) {
        dependents.push(dependent);
      }
    }
  }
  const partlyDeleted = location.kind === "task-isolation" && location.partlyDeleted === true;
  const override = partlyDeleted ? sourceOverrides.get(path) : undefined;
  const source = kind === "excluded" || (registered?.exists === false && !listing.parentRepos.has(entry))
    ? null : sourceRepository(override ?? path);
  const sourceGap = kind === "excluded" || source ? undefined : partlyDeleted
    ? `cannot establish source repository for ${path}: the task copy has no .git, parentRepo, or session ancestry to an existing folder; propose its repository and run inventory --target ${path} --source ${path}=<repository>`
    : `cannot establish source repository for ${path}: missing or unreadable parentRepo, source chain, session ancestry, or Git alternates`;
  const gaps: Reason[] = [
    ...locationGaps(location),
    ...(sourceGap ? [{ code: "no-source", text: sourceGap } as const] : []),
    ...(dependents.length ? [{ code: "source-of-others", text: `source for ovnfs checkouts: ${dependents.join(", ")}` } as const] : []),
  ];
  atStage("inspection");
  if (kind === "ovnfs") {
    const recordEntry = location.record ? dirname(location.record) : undefined;
    const task = recordEntry && lstat(join(recordEntry, ".omp-isolation-owner.json")) ? taskOwner(recordEntry) : {};
    const ovnfsIdentity = { name: location.name, source: location.source, record: location.record };
    wrapperBindings.delete(path);
    const wrapper = location.wrapper ? await wrapperEvidence(location.wrapper) : undefined;
    const checkout = await inspect(path, entry, kind, source, instance, task.owner ? [task.owner] : [], [...gaps, ...(task.gap ? [uncoded(task.gap)] : [])], inspection, ovnfsIdentity, wrapper?.binding);
    checkout.ovnfs = ovnfsIdentity;
    if (wrapper) {
      checkout.wrapper = wrapper.report;
      wrapperBindings.set(path, wrapper.binding);
    }
    return checkout;
  }
  if (kind === "worktree") {
    return registered!.exists ? inspect(path, entry, "linked-worktree", source, instance, [], gaps, inspection) : inspectOrphan(path, registered!.gitdir, gaps, inspection);
  }
  if (partlyDeleted) return inspectPartlyDeleted(path, entry, source, instance, gaps, inspection);
  if (kind === "task-isolation") {
    const { owner, gap } = taskOwner(entry);
    return inspect(path, entry, kind, source, instance, owner ? [owner] : [], [...(gap ? [uncoded(gap)] : []), ...gaps], inspection);
  }
  return inspect(path, entry, kind, source, instance, [], gaps, inspection);
}

function partlyDeletedFacts(entry: string, source: Source | null): PartlyDeleted {
  const marker = lstat(taskMarker(entry).file);
  const du = run(["du", "-sk", entry]);
  const kib = du.code === 0 ? Number(du.out.split("\t")[0]) : NaN;
  return {
    size_bytes: Number.isSafeInteger(kib) ? kib * 1024 : null,
    owner_marker: marker ? { modified: new Date(marker.mtimeMs).toISOString(), age_days: Math.floor((Date.now() - marker.mtimeMs) / 86_400_000) } : null,
    ...(source ? { source_checkout: source.checkout } : {}),
  };
}

async function inspectPartlyDeleted(path: string, entry: string, source: Source | null, instance: string, gaps: Reason[], inspection: Inspection): Promise<Checkout> {
  progress("checkout", { stage: "ownership", path });
  const { sessions, moved } = sessionLinks(entry);
  const task = taskOwner(entry);
  const owners = ownersOf(entry, task.owner ? [task.owner] : [], sessions);
  const { verdict, reasons, reason_codes } = verdictOf(owners, [...sharedGaps(), ...(task.gap ? [uncoded(task.gap)] : []), ...gaps]);
  const common = {
    path, entry, kind: "task-isolation", outcome: "partly deleted", verdict, reasons, reason_codes, owners, unique_history: [], branch: null,
    automatic: false, sessions, moved_sessions: moved, ...(source ? { source_git_dir: source.commonDir } : {}),
  } satisfies Partial<Checkout>;
  const facts = partlyDeletedFacts(entry, source);
  if (verdict !== "unused" || !source || inspection.kind !== "targeted") {
    progress("checkout", { stage: "protected", path, blockers: reasons, owners });
    return { ...common, state: "not checked", changes: {}, fingerprint: "", partly_deleted: facts };
  }
  progress("checkout", { stage: "contents", path });
  const before = { ...contentReads };
  const remaining = await compareRemaining(path, source);
  progress("contents", { stage: "complete", path, files: contentReads.files - before.files, bytes: contentReads.bytes - before.bytes });
  const fingerprint = makeFingerprint("targeted", [instance, source.commonDir, source.checkout, remaining.stamp]);
  progress("checkout", { stage: "complete", path, state: remaining.state, automatic: false, blockers: remaining.changes.unreadable ?? [] });
  return { ...common, state: remaining.state, changes: remaining.changes, fingerprint, partly_deleted: { ...facts, unverified_ignored: remaining.unverified } };
}

function ignoredBySource(checkout: string | null, rels: string[]): Set<string> {
  if (!checkout || rels.length === 0) return new Set();
  const r = Bun.spawnSync(["git", "check-ignore", "--no-index", "-z", "--stdin"], { cwd: checkout, stdin: Buffer.from(`${rels.join("\0")}\0`), stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0 && r.exitCode !== 1) throw new Error(r.stderr.toString().trim() || `git check-ignore exit ${r.exitCode}`);
  return new Set(r.stdout.toString().split("\0").filter(Boolean));
}

function listRemaining(root: string, checkout: string | null) {
  const files: string[] = [];
  const disposableDirs: string[] = [];
  const unreadable: string[] = [];
  let frontier = [""];
  while (frontier.length > 0) {
    const next: string[] = [];
    const candidates: string[] = [];
    for (const dir of frontier) {
      let entries;
      try {
        entries = readdirSync(join(root, dir), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1);
      } catch {
        unreadable.push(dir || ".");
        continue;
      }
      for (const entry of entries) {
        const rel = dir ? `${dir}/${entry.name}` : entry.name;
        if (!entry.isDirectory()) files.push(rel);
        else (isDisposableIgnoredName(entry.name) ? candidates : next).push(rel);
      }
    }
    const ignored = ignoredBySource(checkout, candidates.map((rel) => `${rel}/`));
    for (const rel of candidates) (ignored.has(`${rel}/`) ? disposableDirs : next).push(rel);
    frontier = next;
  }
  return { files, disposableDirs, unreadable };
}

function listTree(root: string, rel: string, files: [rel: string, size: number, mode: number][], unreadable: string[]) {
  let entries;
  try {
    entries = readdirSync(join(root, rel), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1);
  } catch {
    unreadable.push(rel);
    return;
  }
  for (const entry of entries) {
    const child = `${rel}/${entry.name}`;
    if (entry.isDirectory()) listTree(root, child, files, unreadable);
    else {
      const st = lstat(join(root, child));
      if (st) files.push([child, st.size, st.mode]);
      else unreadable.push(child);
    }
  }
}

async function blobEntry(file: string, st: ReturnType<typeof lstat>, algorithm: string, slot: number): Promise<string | undefined> {
  if (st?.isSymbolicLink()) {
    const text = readlinkSync(file, { encoding: "buffer" });
    return `120000 ${createHash(algorithm).update(`blob ${text.length}\0`).update(text).digest("hex")}`;
  }
  if (!st?.isFile()) return undefined;
  try {
    return `file ${await hashFile(file, createHash(algorithm).update(`blob ${st.size}\0`), slot)}`;
  } catch {
    return undefined;
  }
}

function reachedBlobs(commonDir: string, entries: Map<string, string>): Set<string> {
  const ids = [...new Set([...entries.values()].map((entry) => entry.slice(entry.indexOf(" ") + 1)))];
  if (ids.length === 0) return new Set();
  const present = presentObjects([`--git-dir=${commonDir}`], ids, "blob");
  const candidates = [...entries].filter(([, entry]) => present.has(entry.slice(entry.indexOf(" ") + 1))).map(([rel]) => rel);
  const reached = new Set<string>();
  for (let offset = 0; offset < candidates.length; offset += 200) {
    const out = requireGit(run(["git", "--literal-pathspecs", `--git-dir=${commonDir}`, "log", "-m", "--root", "--no-renames", "--raw", "--no-abbrev", "-z", "--format=", ...ALL_REFS_EXCEPT_OVNFS, "--", ...candidates.slice(offset, offset + 200)]), "log --raw");
    const tokens = out.split("\0");
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i].replace(/^\n+/, "");
      if (!token.startsWith(":")) continue;
      const rel = tokens[++i];
      const [, mode, , blob] = token.slice(1).split(" ");
      if (entries.get(rel) === `${mode === "120000" ? "120000" : "file"} ${blob}`) reached.add(rel);
    }
  }
  return reached;
}

interface UnverifiedIgnored {
  path: string;
  files: number;
  bytes: number;
}

async function compareRemaining(root: string, source: Source): Promise<{ state: WorkState["state"]; changes: Record<string, string[]>; unverified: UnverifiedIgnored[]; stamp: unknown[] }> {
  const { files, disposableDirs, unreadable } = listRemaining(root, source.checkout);
  const ignored = ignoredBySource(source.checkout, files);
  const groups = new Map<string, UnverifiedIgnored>();
  const unverifiedStamp: unknown[] = [];
  const addUnverified = (group: string, [rel, size, mode]: [string, number, number]) => {
    const totals = groups.get(group) ?? { path: group, files: 0, bytes: 0 };
    totals.files++;
    totals.bytes += size;
    groups.set(group, totals);
    unverifiedStamp.push([rel, size, mode]);
  };
  for (const dir of disposableDirs) {
    const listed: [string, number, number][] = [];
    listTree(root, dir, listed, unreadable);
    for (const file of listed) addUnverified(dir, file);
  }
  const compared: string[] = [];
  const ignoredCompared: string[] = [];
  for (const rel of files) {
    if (!ignored.has(rel)) {
      compared.push(rel);
      continue;
    }
    const segments = rel.split("/");
    const disposable = segments.findIndex(isDisposableIgnoredName);
    if (disposable < 0) {
      ignoredCompared.push(rel);
      continue;
    }
    const st = lstat(join(root, rel));
    if (st) addUnverified(segments.slice(0, disposable + 1).join("/"), [rel, st.size, st.mode]);
    else unreadable.push(rel);
  }
  const algorithm = requireGit(run(["git", `--git-dir=${source.commonDir}`, "rev-parse", "--show-object-format"]), "rev-parse --show-object-format").trim() === "sha256" ? "sha256" : "sha1";
  const paths = [...compared, ...ignoredCompared];
  const stamps = new Array<unknown>(paths.length);
  const blobs = new Map<string, string>();
  const ignoredResults = new Map<string, IgnoredPreservation[0]>();
  await readInOrder(paths, async (rel, slot, index) => {
    const file = join(root, rel);
    const st = lstat(file);
    if (index < compared.length) {
      const blob = await blobEntry(file, st, algorithm, slot);
      if (blob) blobs.set(rel, blob);
      stamps[index] = [rel, st?.size, st?.mode, blob ?? "unreadable"];
      return;
    }
    const content = await contentStamp(file, st, slot);
    const preservation = await compareIgnored(root, source.checkout, rel, st, content, slot);
    ignoredResults.set(rel, preservation[0]);
    stamps[index] = [rel, st?.size, st?.mode, content, preservation];
  });
  const reached = reachedBlobs(source.commonDir, blobs);
  const changes: Record<string, string[]> = {
    unmatched: compared.filter((rel) => blobs.has(rel) && !reached.has(rel)),
    ignored_unique: ignoredCompared.filter((rel) => ignoredResults.get(rel) === "unique"),
    ignored_unverified: ignoredCompared.filter((rel) => ignoredResults.get(rel) === "unverified"),
    unreadable: [...unreadable, ...compared.filter((rel) => !blobs.has(rel))].sort(),
  };
  for (const key of Object.keys(changes)) if (changes[key].length === 0) delete changes[key];
  const unverified = [...groups.values()].sort((a, b) => a.path < b.path ? -1 : 1);
  const state = changes.unreadable ? "unknown" : Object.keys(changes).length > 0 || unverified.length > 0 ? "dirty" : "clean";
  return { state, changes, unverified, stamp: [stamps, [...reached].sort(), unverifiedStamp, changes.unreadable ?? []] };
}

function missingPath(path: string): boolean {
  try {
    lstatSync(path);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
}

function unconfirmedOvnfsCheckout(path: string, reason: string): Checkout {
  progress("checkout", { stage: "protected", path, blockers: [reason], owners: [] });
  return {
    path, entry: path, kind: "ovnfs", outcome: "protected", verdict: "uncertain", reasons: [reason], reason_codes: ["other"], owners: [], state: "not checked",
    changes: {}, unique_history: [], fingerprint: "", automatic: false, branch: null, sessions: [], moved_sessions: [],
  };
}

async function scan(): Promise<Checkout[]> {
  const total = nativeLocations.length + ovnfsLocations.length + unconfirmedOvnfs.size;
  const checkouts = await scanLocations(total);
  for (const [path, reason] of unconfirmedOvnfs) {
    if (values.progress) await reportScan("checkouts", checkouts.length, total);
    checkouts.push(unconfirmedOvnfsCheckout(path, reason));
  }
  if (values.progress) await reportScan("checkouts", checkouts.length, total);
  return checkouts;
}

async function scanLocations(total: number): Promise<Checkout[]> {
  const locations = [...nativeLocations, ...ovnfsLocations];
  const inspected = [];
  for (const location of locations) {
    if (values.progress) await reportScan("checkouts", inspected.length, total);
    inspected.push(await inspectLocation(location, discoveryInspection));
  }
  const checkouts = inspected.map((checkout, i) => verifyInstance(locations[i], listedInstances.get(checkout.path), checkout));
  if (!checkouts.some((checkout) => checkout.failure)) return checkouts;

  progress("evidence", { stage: "confirm absence" });
  const nativeAfter = ompWorktreeListing(base);
  const ovnfsAfter = ovnfsListing();
  const pathsByName = new Map(ovnfsAfter.checkouts.map(({ name, path }) => [name, path]));
  const namesByPath = new Map(ovnfsAfter.checkouts.map(({ name, path }) => [path, name]));
  return checkouts.map((inspectedCheckout, i) => {
    const location = locations[i];
    const checkout = verifyInstance(location, listedInstances.get(location.path), inspectedCheckout);
    const name = checkout.ovnfs?.name;
    const currentPath = name && pathsByName.get(name);
    const currentName = namesByPath.get(checkout.path);
    if ((currentPath && currentPath !== checkout.path) || (currentName && name && currentName !== name)) {
      progress("checkout", { stage: "replaced", path: checkout.path });
      return protectedLocation(locations[i], "replaced", [uncoded("a different checkout instance now occupies the listed path or ovnfs name")]);
    }
    if (!checkout.failure) return checkout;
    if (!nativeAfter.ok || !ovnfsAfter.ok || nativeAfter.paths.has(checkout.entry) || nativeAfter.paths.has(checkout.path) ||
      currentName || currentPath || !missingPath(checkout.path)) return checkout;
    progress("checkout", { stage: "vanished", path: checkout.path });
    return { ...checkout, outcome: "vanished", reasons: ["the checkout is absent from the fresh listings and disk"], reason_codes: ["other"] };
  });
}

async function rescan(entry: string, path: string, inspection: Inspection): Promise<Checkout | undefined> {
  const ovnfsLocation = ovnfsLocations.find((location) => location.path === path && location.entry === entry);
  if (ovnfsLocation) return inspectLocation(ovnfsLocation, inspection);
  const unconfirmed = entry === path ? unconfirmedOvnfs.get(path) : undefined;
  if (unconfirmed) return unconfirmedOvnfsCheckout(path, unconfirmed);
  const location = nativeLocations.find((candidate) => candidate.path === path && candidate.entry === entry);
  return location ? inspectLocation(location, inspection) : undefined;
}

function entryFor(path: string): string | undefined {
  if (listing.kindConflicts.has(path) || ovnfsLocations.some((location) => location.path === path) || unconfirmedOvnfs.has(path)) return path;
  return checkoutEntry(path, base, listing);
}

function confirmedAbsent(path: string, entry: string): boolean {
  return missingPath(path) && listing.ok && ovnfs.ok && !listing.paths.has(entry) && !listing.paths.has(path) &&
    !ovnfs.checkouts.some((checkout) => checkout.path === path);
}

function unavailableTarget(path: string, entry = path): string {
  if (!missingPath(path)) return "it is no longer a checkout that omp lists for cleanup";
  if (!confirmedAbsent(path, entry)) return "the requested path is missing on disk, but native absence could not be confirmed";
  return "it vanished since inventory";
}

function unavailableCheckout(path: string, entry = path): Checkout {
  const checkout = protectedLocation({ path, entry, kind: "excluded", gaps: [] }, "inspection failed", [{ code: "unlisted", text: unavailableTarget(path, entry) }]);
  return confirmedAbsent(path, entry) ? { ...checkout, outcome: "vanished" } : checkout;
}

/** An inventory reports canonical paths, so a link at one of them has replaced the checkout. Its target was not asked for. */
function targetPath(requested: string): string {
  const path = resolve(requested);
  return lstat(path)?.isSymbolicLink() ? path : realpath(path) || path;
}

function print(v: unknown) {
  return new Promise<void>((done, fail) => {
    process.stdout.write(`${JSON.stringify(v, null, 2)}\n`, (error) => error ? fail(error) : done());
  });
}

function refreshRemoteDefault(path: string): { commonDir: string; fact: RemoteFact } | undefined {
  try {
    const source = sourceRepository(path);
    if (source) return { commonDir: source.commonDir, fact: remoteDefault(source.commonDir) };
  } catch (error) {
    progress("evidence", { stage: "remote refresh failed", path, error: String(error) });
  }
}

function ompKindConflict(evidence: typeof listing, path: string, entry = path): string | undefined {
  const conflict = evidence.kindConflicts.has(path) ? path : evidence.kindConflicts.has(entry) ? entry : undefined;
  if (conflict) return `omp lists checkout ${conflict} as both native and ovnfs`;
}

function listedInstanceBlocker(path: string, entry?: string): string | undefined {
  const conflict = ompKindConflict(listing, path, entry);
  if (conflict) return conflict;
  const instance = listedInstances.get(path);
  if (instance === "replaced") return "a different checkout instance now occupies the listed path";
  if (instance && "error" in instance) return String(instance.error);
}

type WrapperOutcome = { entry: string; outcome: "retired" } | { entry: string; outcome: "retained"; reason: string } | { entry: string; outcome: "failed"; error: string };

/**
 * After ovnfs removed a linked checkout, retire its task wrapper only if it is still the wrapper the checkout's
 * fingerprint bound and nothing in `wrapperReasons` keeps it. Retirement never repeats the checkout's removal. A new run
 * reuses an ordinary wrapper's path, so the wrapper moves aside only while it keeps the bound identity. The moved
 * directory is checked again, with fresh ownership evidence because a process working in the wrapper moves with it, and
 * moves back if anything changed. A failed deletion restores the metadata it already removed.
 */
/** Inspection takes time, so ownership is read once more right before removal. */
function lateUse(c: Checkout): string | undefined {
  const gap = gatherOwnership() ?? leaseDetectionGap() ?? (cwds.ok ? undefined : cwds.reason);
  if (gap) return `its ownership is uncertain: ${gap}`;
  const marked = c.wrapper?.entry ?? (c.kind === "task-isolation" ? c.entry : undefined);
  const task = marked ? taskOwner(marked).owner : undefined;
  const users = ownersOf(c.entry, task ? [task] : [], sessionLinks(c.entry).sessions);
  return users.length > 0 ? `it is in use now: ${users.map(describeOwner).join(", ")}` : undefined;
}

async function retireWrapper(c: Checkout): Promise<WrapperOutcome> {
  const { entry, reasons: inventoried } = c.wrapper!;
  const keep = (reason: string): WrapperOutcome => {
    progress("remove", { stage: "wrapper retained", path: c.path, wrapper: entry, blocker: reason });
    return { entry, outcome: "retained", reason };
  };
  if (inventoried.length) return keep(inventoried.join("; "));
  const bound = wrapperBindings.get(c.path);
  if (!bound?.instance || bound.entry !== entry) return keep(`task wrapper ${entry} was not bound to the checkout's fingerprint`);
  const record = readOvnfsRunRecord(entry);
  if (!record || record.checkout !== c.ovnfs?.name) return keep(`task wrapper ${entry} no longer records checkout ${c.ovnfs?.name}`);
  const reasons = wrapperReasons(record, ompWorktreeListing(base), ovnfsListing(), true);
  if (reasons.length) return keep(reasons.join("; "));
  const changed = `task wrapper ${entry} changed after inventory`;
  const current = observeInstance({ path: entry, entry, kind: "excluded" });
  if (!("id" in current) || current.id !== bound.instance) return keep(changed);
  const parked = join(dirname(entry), `${basename(entry)}.retiring-${randomBytes(4).toString("hex")}`);
  try {
    renameSync(entry, parked);
  } catch (error) {
    return { entry, outcome: "failed", error: `cannot move task wrapper ${entry} aside: ${String(error)}` };
  }
  /** Moves the wrapper back unless another directory took its path. Returns why it stays aside, if it does. */
  const moveBack = (): string | undefined => {
    if (existsSync(entry)) return `it remains at ${parked} because another directory now occupies ${entry}`;
    try {
      renameSync(parked, entry);
    } catch (error) {
      return `it remains at ${parked} because moving it back failed: ${String(error)}`;
    }
  };
  const failed = (problem: string): WrapperOutcome => ({ entry, outcome: "failed", error: `${problem}; ${moveBack() ?? "it was moved back"}` });
  const metadata: { name: string; bytes: Buffer; mode: number }[] = [];
  let blocker: string | undefined;
  try {
    const ownershipGap = gatherOwnership() ?? leaseDetectionGap() ?? (cwds.ok ? undefined : cwds.reason);
    const users = ownershipGap ? [] : wrapperUsers(entry, taskOwner(parked).owner, parked);
    for (const name of OVNFS_WRAPPER_METADATA) {
      const st = lstat(join(parked, name));
      if (!st?.isFile()) break;
      const bytes = readFileSync(join(parked, name));
      if (createHash("sha256").update(bytes).digest("hex") === bound.metadata[name]) metadata.push({ name, bytes, mode: st.mode & 0o7777 });
    }
    if (ownershipGap) blocker = `cannot refresh ownership of task wrapper ${entry}: ${ownershipGap}`;
    else if (users.length) blocker = inUse(entry, users);
    else if (locationInstance({ path: parked, entry: parked, kind: "excluded" }) !== bound.instance || wrapperArtifacts(parked).length ||
      metadata.length !== OVNFS_WRAPPER_METADATA.length) blocker = changed;
  } catch (error) {
    return failed(`cannot check task wrapper ${entry} after moving it aside: ${String(error)}`);
  }
  if (blocker) {
    const stuck = moveBack();
    return stuck ? { entry, outcome: "failed", error: `${blocker}; ${stuck}` } : keep(blocker);
  }
  const deleted: typeof metadata = [];
  try {
    for (const file of metadata) {
      unlinkSync(join(parked, file.name));
      deleted.push(file);
    }
    rmdirSync(parked);
  } catch (error) {
    const lost = deleted.filter(({ name, bytes, mode }) => {
      try {
        writeFileSync(join(parked, name), bytes, { flag: "wx" });
        chmodSync(join(parked, name), mode);
        return false;
      } catch {
        return true;
      }
    }).map(({ name }) => name);
    return failed(`cannot retire task wrapper ${entry}: ${String(error)}${lost.length ? `; ${lost.join(", ")} could not be restored` : ""}`);
  }
  progress("remove", { stage: "wrapper retired", path: c.path, wrapper: entry });
  return { entry, outcome: "retired" };
}

async function removeAll() {
  if (positionals.length < 2) usage("remove needs at least one <path>=<fingerprint>");
  const approved = new Set((values.approve ?? []).map(targetPath));
  const reporting = values["await-save"] ? "await-save" : values.progress;
  const targetPaths = new Set<string>();
  const targets = positionals.slice(1).map((arg) => {
    const at = arg.lastIndexOf("=");
    if (at <= 0) usage(`${arg} is not <path>=<fingerprint>`);
    const fingerprint = arg.slice(at + 1);
    const kind = fingerprintKind(fingerprint);
    if (!kind) usage(`${arg} is not <path>=<fingerprint> with a current fingerprint; run a new inventory`);
    const path = targetPath(arg.slice(0, at));
    if (targetPaths.has(path)) usage(`${path} names the same checkout more than once`);
    targetPaths.add(path);
    const entry = entryFor(path);
    return { path, entry, fingerprint, kind, listingBlocker: listedInstanceBlocker(path, entry) };
  });
  for (const p of approved) if (!targetPaths.has(p)) usage(`--approve ${p} names no checkout in this removal`);
  const sourceRefusals = new Map<string, string>();
  sourceOverrides = parseSourceOverrides(targetPaths, sourceRefusals);

  const removed: { path: string; method: string; wrapper?: WrapperOutcome }[] = [];
  const skipped: { path: string; reason: string; code?: SkipCode }[] = [];
  const failed: { path: string; error: string; intact?: true }[] = [];
  type Target = typeof targets[number];

  async function recheck(t: Target): Promise<{ checkout: Checkout; inspection: Inspection } | { reason: string; code?: SkipCode }> {
    refreshLocalCheckoutEvidence();
    const blocker = t.listingBlocker ?? listedInstanceBlocker(t.path, t.entry);
    const refusal = sourceRefusals.get(t.path);
    if (!t.entry || (blocker || refusal) && missingPath(t.path)) return { reason: unavailableTarget(t.path, t.entry) };
    if (blocker) return { reason: blocker };
    if (refusal) return { reason: refusal, code: "source" };
    let inspection: Inspection = discoveryInspection;
    let refreshed: ReturnType<typeof refreshRemoteDefault>;
    const overridden = sourceOverrides.has(t.path);
    if (t.kind === "targeted" && overridden) {
      inspection = { kind: "targeted", remoteFact: () => "remote-default facts do not apply to a partly deleted task copy" };
    } else if (t.kind === "targeted") {
      refreshed = refreshRemoteDefault(t.path);
      refreshLocalCheckoutEvidence();
      inspection = {
        kind: "targeted",
        remoteFact: (commonDir) => refreshed?.commonDir === commonDir ? refreshed.fact : "the source repository could not be refreshed before removal",
      };
    }
    const recheckBlocker = inspection.kind === "targeted" ? listedInstanceBlocker(t.path, t.entry) : undefined;
    const c = recheckBlocker ? undefined : await rescan(t.entry, t.path, inspection);
    if (!c) return { reason: recheckBlocker ?? unavailableTarget(t.path, t.entry) };
    if (c.outcome === "inspection failed" || c.outcome === "replaced") return { reason: c.reasons.join("; ") };
    if (c.verdict === "owned") return { reason: `it is in use now: ${c.owners.map((o) => [o.type, o.id, o.pid].filter((v) => v !== undefined && v !== null).join(" ")).join(", ")}` };
    if (c.verdict !== "unused") return { reason: `its ownership is uncertain: ${c.reasons.join("; ")}` };
    if (t.kind === "targeted" && !overridden && c.source_git_dir && c.source_git_dir !== refreshed?.commonDir) {
      return { reason: "the source repository could not be refreshed before removal" };
    }
    if (c.fingerprint !== t.fingerprint) return { reason: "it changed since the inventory", code: "changed" };
    if (c.unique_history.length > 0) return { reason: `it holds commits or stashes that exist nowhere else (${c.unique_history.map((h) => h.ref).join(", ")}); push or branch them first` };
    if (c.state === "unknown") return { reason: "its Git state and history cannot be verified; repair the checkout before removal" };
    if (!c.automatic && !approved.has(t.path)) return { reason: `it holds ${c.state} work, and removing it needs --approve` };
    const use = lateUse(c);
    return use ? { reason: use } : { checkout: c, inspection };
  }

  /** Whether a failed removal left the checkout as the inventory saw it. */
  async function isIntact(t: Target, inspection: Inspection): Promise<boolean> {
    try {
      refreshLocalCheckoutEvidence();
      return (await rescan(t.entry!, t.path, inspection))?.fingerprint === t.fingerprint;
    } catch {
      return false;
    }
  }

  for (const t of targets) {
    const checked = await recheck(t).catch((error) => ({ reason: `it could not be checked: ${(error as Error).message}` }));
    if ("reason" in checked) {
      progress("remove", { stage: "skipped", path: t.path, blocker: checked.reason });
      await recordResult(reporting, "skipped", skipped, { path: t.path, ...checked });
      continue;
    }
    const { checkout: c, inspection } = checked;
    let method: string;
    let wrapper: WrapperOutcome | undefined;
    try {
      if (c.kind === "ovnfs") {
        if (!ovnfs.ok || !ovnfs.command || !c.ovnfs) throw new Error("ovnfs identity is unavailable");
        method = "ovnfs rm";
        // The Git guards can verify a squash draft that ovnfs still considers unsaved.
        removeOvnfsCheckoutForCleanup(ovnfs.command, c.ovnfs.name);
        const after = ovnfsListing();
        if (!after.ok || after.checkouts.some((checkout) => checkout.name === c.ovnfs!.name || checkout.path === c.path)) throw new Error("ovnfs removal could not be verified");
        if (!missingPath(c.entry)) {
          progress("remove", { stage: "waiting for mounted directory disappearance", path: c.path });
          const deadline = performance.now() + 65_000;
          do {
            if (performance.now() >= deadline) throw new Error("ovnfs reported removal, but its mounted directory's absence could not be verified after 65 seconds; inspect the path without repeating removal");
            Bun.sleepSync(50);
          } while (!missingPath(c.entry));
          const visible = ovnfsListing();
          if (!visible.ok || visible.checkouts.some((checkout) => checkout.name === c.ovnfs!.name || checkout.path === c.path)) throw new Error("ovnfs removal identity changed while waiting for its mounted directory");
        }
      } else if (c.kind === "linked-worktree") {
        const commonDir = requireGit(run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], c.path), "rev-parse --git-common-dir").trim();
        const force = c.state !== "clean";
        method = force ? "git worktree remove --force" : "git worktree remove";
        const r = run(["git", `--git-dir=${commonDir}`, "worktree", "remove", ...(force ? ["--force"] : []), c.path]);
        if (r.code !== 0) throw new Error(r.err.trim() || `git worktree remove exit ${r.code}`);
        const registrations = requireGit(run(["git", `--git-dir=${commonDir}`, "worktree", "list", "--porcelain", "-z"]), "worktree list");
        if (!registrations.startsWith("worktree ")) throw new Error("git worktree list returned no registrations after removal");
        if (registrations.split("\0").includes(`worktree ${c.path}`)) {
          throw new Error("git still registers the worktree after removal");
        }
      } else {
        method = c.entry === c.path ? "rm -r" : `rm -r ${c.entry}`;
        removeTree(c.entry);
      }
      if (!missingPath(c.entry)) throw new Error("the directory's absence could not be verified after removal");
      wrapper = c.wrapper && await retireWrapper(c).catch((error): WrapperOutcome => ({ entry: c.wrapper!.entry, outcome: "failed", error: String(error) }));
    } catch (e) {
      const intact = !missingPath(c.path) && await isIntact(t, inspection);
      await recordResult(reporting, "failed", failed, { path: c.path, error: (e as Error).message, ...(intact ? { intact } : {}) });
      continue;
    }
    await recordResult(reporting, "removed", removed, { path: c.path, method, ...(wrapper ? { wrapper } : {}) });
  }
  return { removed, skipped, failed };
}

type VerificationTarget = Pick<Checkout, "path" | "entry" | "kind" | "outcome" | "instance_id" | "branch" | "branch_ref" | "git_common_dir" | "ovnfs" | "wrapper">;

function observeTarget(target: VerificationTarget): Instance {
  return observeInstance({ ...target, ...(target.outcome === "partly deleted" ? { partlyDeleted: true as const } : {}) });
}

function verificationTargets(file: string): VerificationTarget[] {
  try {
    const checkouts = JSON.parse(readFileSync(file, "utf8"));
    if (!Array.isArray(checkouts)) throw new Error("expected a discovery checkouts array");
    const paths = new Set<string>();
    for (const checkout of checkouts) {
      if (!checkout || typeof checkout.path !== "string" || !isAbsolute(checkout.path) ||
        typeof checkout.entry !== "string" || !isAbsolute(checkout.entry) ||
        typeof checkout.kind !== "string" || paths.has(checkout.path) ||
        (checkout.wrapper !== undefined && (typeof checkout.wrapper?.entry !== "string" || !isAbsolute(checkout.wrapper.entry)))) {
        throw new Error("expected distinct discovery checkouts with absolute paths and entries");
      }
      paths.add(checkout.path);
    }
    return checkouts;
  } catch (error) {
    usage(`cannot read --verify: ${(error as Error).message}`);
  }
}

function diskDirectory(path: string) {
  try {
    const stat = lstatSync(path);
    return stat.isDirectory() ? stat : undefined;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? null : undefined;
  }
}

type DiskDirectory = ReturnType<typeof diskDirectory>;
const diskPresence = (directory: DiskDirectory) => directory ? "present" : directory === null ? "absent" : "unknown";

function diskChanged(before: DiskDirectory, after: DiskDirectory): boolean {
  if (before === undefined || after === undefined) return false;
  if (before === null || after === null) return before !== after;
  return before.dev !== after.dev || before.ino !== after.ino || before.birthtimeMs !== after.birthtimeMs;
}

function gitMetadata(commonDir: string, args: string[]): string | null {
  try {
    const result = run(["git", `--git-dir=${commonDir}`, ...args]);
    return result.code === 0 ? result.out : null;
  } catch {
    return null;
  }
}

function verificationInstance(expected: unknown, before: Instance | undefined, after: Instance | undefined, mappingChanged: boolean) {
  if (mappingChanged) return "replaced";
  if (typeof expected !== "string") return "unknown";
  const first = before && "id" in before ? before.id : undefined;
  const last = after && "id" in after ? after.id : undefined;
  if ((first !== undefined && first !== expected) || (last !== undefined && last !== expected)) return "replaced";
  return first === expected && last === expected ? "same" : "unknown";
}

function verification(file: string) {
  const targets = verificationTargets(file);
  const initialDisk = targets.map((target) => {
    const { path, entry } = target;
    const directory = diskDirectory(path);
    return {
      path: directory, entry: entry === path ? undefined : diskDirectory(entry),
      instance: directory ? observeTarget(target) : undefined,
    };
  });
  progress("evidence", { stage: "native listing" });
  const native = ompWorktreeListing(base);
  progress("evidence", { stage: "ovnfs listing" });
  const virtual = ovnfsListing();
  const ownershipFailure = gatherOwnership();
  const ownership_gaps = [ownershipFailure, leaseDetectionGap(), cwds.ok ? undefined : cwds.reason].filter((g): g is string => !!g);
  const evidence_gaps = [native.ok ? undefined : native.reason, virtual.ok ? undefined : virtual.reason].filter((g): g is string => !!g);
  const virtualPaths = new Map(virtual.checkouts.map((checkout) => [checkout.path, checkout.name]));
  const virtualNames = new Map(virtual.checkouts.map((checkout) => [checkout.name, checkout.path]));
  const virtualLocations = new Map(virtual.ok && virtual.checkouts.length
    ? cleanupOvnfsLocations(base, virtual, new Set(), native.ovnfsParentRepos).locations.map((location) => [location.path, location]) : []);
  const checkouts: Pick<Checkout, "path" | "verdict" | "owners" | "reasons">[] = [];
  const registrations = new Map<string, Set<string> | null>();
  const branches = new Map<string, Set<string> | null>();
  const listed = targets.map(({ path, entry, kind, branch, branch_ref, git_common_dir, ovnfs }) => {
    progress("checkout", { stage: "verification", path });
    const omp_listed = native.ok ? native.paths.has(entry) || native.paths.has(path) : null;
    const ovnfs_listed = virtual.ok ? virtualPaths.has(path) || (!!ovnfs?.name && virtualNames.has(ovnfs.name)) : null;
    const conflict = ompKindConflict(native, path, entry);
    if (conflict || (kind === "ovnfs" ? virtualPaths.get(path) === ovnfs?.name && virtualPaths.has(path) : omp_listed)) {
      const location = virtualLocations.get(path);
      const recordEntry = location?.record ? dirname(location.record) : undefined;
      const task = kind === "task-isolation" ? taskOwner(entry)
        : kind === "ovnfs" && recordEntry && lstat(join(recordEntry, ".omp-isolation-owner.json")) ? taskOwner(recordEntry) : {};
      const recordGaps = location?.gaps.filter(({ kind }) => kind === "run-record" || kind === "identity").map(({ message }) => message) ?? [];
      const owners = ownersOf(entry, task.owner ? [task.owner] : [], sessionLinks(entry).sessions);
      const gaps = [...ownership_gaps, ...recordGaps, ...(task.gap ? [task.gap] : [])];
      if (conflict) gaps.push(conflict);
      const { verdict, reasons } = verdictOf(owners, gaps.map(uncoded));
      checkouts.push({ path, owners, verdict, reasons });
    }
    if (kind !== "linked-worktree") return { path, entry, omp_listed, ovnfs_listed };
    let git_registered: boolean | null = null;
    let branch_preserved: boolean | null = null;
    if (typeof git_common_dir === "string" && isAbsolute(git_common_dir)) {
      if (!registrations.has(git_common_dir)) {
        const output = gitMetadata(git_common_dir, ["worktree", "list", "--porcelain", "-z"]);
        const paths = output?.split("\0").filter((field) => field.startsWith("worktree ")).map((field) => field.slice("worktree ".length));
        registrations.set(git_common_dir, paths?.length ? new Set(paths) : null);
      }
      git_registered = registrations.get(git_common_dir)?.has(path) ?? null;
      if (typeof branch_ref === "string") {
        if (!branches.has(git_common_dir)) {
          const output = gitMetadata(git_common_dir, ["for-each-ref", "--format=%(refname)", "refs/heads/"]);
          branches.set(git_common_dir, output === null ? null : new Set(output.split("\n")));
        }
        branch_preserved = branches.get(git_common_dir)?.has(branch_ref) ?? null;
      }
    }
    return { path, entry, omp_listed, ovnfs_listed, git_registered, ...(branch ? { branch_preserved } : {}) };
  });
  const observations = listed.map(({ path, entry, ...facts }, i) => {
    const pathAfter = diskDirectory(path);
    const entryAfter = entry === path ? undefined : diskDirectory(entry);
    const target = targets[i];
    const mounted = virtualPaths.get(path);
    const named = target.ovnfs && virtualNames.get(target.ovnfs.name);
    const mappingChanged = target.kind === "ovnfs" &&
      ((mounted !== undefined && mounted !== target.ovnfs?.name) || (named !== undefined && named !== path));
    const instance = verificationInstance(target.instance_id, initialDisk[i].instance, pathAfter ? observeTarget(target) : undefined, mappingChanged);
    const changed = diskChanged(initialDisk[i].path, pathAfter) || diskChanged(initialDisk[i].entry, entryAfter);
    return {
      path, ...facts, disk: diskPresence(pathAfter), instance,
      ...(entry === path ? {} : { entry_disk: diskPresence(entryAfter) }),
      ...(target.wrapper ? { wrapper_disk: diskPresence(diskDirectory(target.wrapper.entry)) } : {}),
      ...(changed ? { disk_changed: true } : {}),
    };
  });
  progress("verification", { stage: "complete", ...contentReads });
  return { base, evidence_gaps, ownership_gaps, checkouts, observations };
}

if (values.verify !== undefined) {
  print(verification(values.verify));
  reportReader();
  process.exit(0);
}

try {
  refreshLocalCheckoutEvidence();
} catch (error) {
  if (command !== "remove") throw error;
  usage(`nothing was removed: ${(error as Error).message}`);
}
if (command === "remove") {
  await print(await removeAll());
  if (values["await-save"]) process.exit(0);
} else if (values["prepare-source"]) {
  const source_facts = [...new Set(values["prepare-source"].map((p) => realpath(p) || resolve(p)))].map((source_git_dir) => {
    const fact = remoteDefault(source_git_dir);
    return typeof fact === "string" ? { source_git_dir, reason: fact } : fact;
  });
  print({ base, evidence_gaps: evidenceGaps, checkouts: [], source_facts });
} else if (values.target) {
  if (values["source-facts"]) {
    try {
      const prepared = JSON.parse(readFileSync(values["source-facts"], "utf8"));
      if (!Array.isArray(prepared.source_facts)) throw new Error("expected a source_facts array");
      for (const fact of prepared.source_facts) {
        if (typeof fact.source_git_dir !== "string") throw new Error("source_git_dir must be a string");
        if (typeof fact.reason === "string") remoteDefaults.set(fact.source_git_dir, fact.reason);
        else {
          if (![fact.remote, fact.url, fact.ref, fact.sha].every((v) => typeof v === "string" && v.length > 0) || !/^refs\/heads\/.+/.test(fact.ref) || !/^[0-9a-f]{40,64}$/.test(fact.sha)) throw new Error("invalid remote-default fact");
          remoteDefaults.set(fact.source_git_dir, { source_git_dir: fact.source_git_dir, remote: fact.remote, url: fact.url, ref: fact.ref, sha: fact.sha });
        }
      }
    } catch (e) {
      usage(`cannot read --source-facts: ${(e as Error).message}`);
    }
  }
  const targets = [...new Set(values.target.map(targetPath))].map((path) => ({ path, entry: entryFor(path) }));
  sourceOverrides = parseSourceOverrides(new Set(targets.map(({ path }) => path)));
  const checkouts: Checkout[] = [];
  for (const { path, entry } of targets) {
    checkouts.push((entry ? await rescan(entry, path, targetedInspection) : undefined) ?? unavailableCheckout(path, entry));
  }
  print({ base, evidence_gaps: evidenceGaps, checkouts });
} else print({ base, evidence_gaps: evidenceGaps, checkouts: await scan() });
reportReader();
