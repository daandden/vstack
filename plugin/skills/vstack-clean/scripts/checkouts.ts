import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { deleteRows, runCleaner } from "./cleaner.ts";
import { splitPackages } from "./packages.ts";
import type { Confirmed, Facts, Kept, Offer, Run, RunRecord } from "./record.ts";

const CLEAN_WT = join(import.meta.dir, "..", "..", "clean-wt", "scripts", "clean-wt.ts");
const KIND = "checkout";

type Owner = { type: "session" | "task" | "process"; id?: string; pid?: number | null; command?: string };
type Checkout = {
  path: string; entry: string; kind: string; outcome: string; instance_id?: string; verdict: "owned" | "uncertain" | "unused";
  reasons: string[]; owners: Owner[]; state: string; changes: Record<string, string[]>; unique_history: { ref: string }[];
  fingerprint: string; branch: string | null; branch_ref?: string; git_common_dir?: string; source_git_dir?: string; automatic?: boolean;
  sessions: { file: string }[]; moved_sessions: { file: string }[]; ovnfs?: { name: string; source: string }; wrapper?: { entry: string };
  partly_deleted?: { size_bytes: number | null };
  integration?: { status: "verified" | "unresolved"; reason?: string; default?: { remote: string; url: string; ref: string; sha: string } };
};
type Inventory = { base: string; evidence_gaps: string[]; checkouts: Checkout[] };
type Item = { path: string; reason?: string; error?: string; wrapper?: { entry: string; outcome: "retired" | "retained" | "failed"; reason?: string; error?: string } };
type Observation = {
  path: string; disk: string; entry_disk?: string; wrapper_disk?: string; instance: string; disk_changed?: boolean;
  omp_listed: boolean | null; ovnfs_listed: boolean | null; git_registered?: boolean | null; branch_preserved?: boolean | null;
};
type Verification = { evidence_gaps: string[]; observations: Observation[] };

/** The window lists two of the paths and shows these in a tooltip. */
const SHOWN_PATHS = 20;

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function sortCheckout(checkout: Checkout): "gone" | "safe" | "leftover" | Exclude<Kept["state"], "kept"> {
  const { outcome, verdict, reasons } = checkout;
  if (outcome === "vanished") return "gone";
  if (verdict === "owned") return "in-use";
  if (outcome === "partly deleted" && reasons.every(reason => reason.startsWith("cannot establish source repository"))) return "leftover";
  if (verdict !== "unused" || reasons.length || (outcome !== "inspected" && outcome !== "contents deferred")) return "withheld";
  if (checkout.unique_history.length) return "unique";
  if (checkout.automatic) return "safe";
  return checkout.state === "dirty" ? "leftover" : "withheld";
}

/** Why cleanup cannot judge a checkout, by the first reason in this order that applies. */
const WITHHELD: [start: string, label: string][] = [
  ["ovnfs task wrapper records a checkout that the ovnfs listing does not include", "Record without a checkout"],
  ["ovnfs task wrapper link cannot be confirmed", "Record whose checkout could not be confirmed"],
  ["native omp entry has no supported checkout layout", "Folder that cleanup does not know"],
  ["ovnfs checkout is outside omp cleanup scope", "Named or verifier checkout"],
  ["source for ovnfs checkouts:", "Other checkouts are based on it"],
  ["cannot establish source repository", "Source repo not found"],
  ["cannot establish ovnfs checkout origin", "Source repo not found"],
];

function withheldReason(checkout: Checkout, gaps: string[]): string {
  const known = WITHHELD.find(([start]) => checkout.reasons.some(reason => reason.startsWith(start)));
  if (known) return known[1];
  if (checkout.outcome === "replaced") return "Another checkout took its place";
  if (checkout.outcome === "inspection failed") return "Could not be inspected";
  const gap = checkout.reasons.find(reason => gaps.includes(reason));
  if (gap) return sentence(gap);
  return checkout.state === "unknown" ? "Git state could not be checked" : "Not proven safe";
}

/** The name without the parts that omp generates: `omp-` and six hex digits, or a dated folder that a branch describes better. */
function nameOf({ entry, branch, ovnfs }: Checkout): string {
  const name = ovnfs?.name ?? basename(entry);
  if (branch && /^wt-\d{8}-\d{6}/.test(name)) return basename(branch);
  return /^omp-(.+)-[0-9a-f]{6}$/.exec(name)?.[1] ?? name;
}

function repoOf({ source_git_dir, ovnfs }: Checkout): string {
  if (source_git_dir) return basename(basename(source_git_dir) === ".git" ? dirname(source_git_dir) : source_git_dir);
  return ovnfs ? basename(ovnfs.source) : "";
}

/** The newest change to one of its session files, or to its folder when it has none. */
function secondsSinceUse({ path, sessions }: Checkout): number | null {
  const times = (sessions.length ? sessions.map(({ file }) => file) : [path])
    .map(file => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0);
  const last = Math.max(...times);
  return last ? Math.max(0, Math.floor((Date.now() - last) / 1000)) : null;
}

/** Every path that Git or the comparison with the source checkout reports. */
function lostOf({ changes }: Checkout): Facts["lost"] {
  const paths = [...new Set(["staged", "unstaged", "unmerged", "untracked", "ignored_unique", "ignored_unverified"].flatMap(key => changes[key] ?? []))];
  return { paths: paths.slice(0, SHOWN_PATHS), count: paths.length };
}

/** The commit of the remote's default branch, if the cleaner read the checkout's files against it. */
function comparedWith({ integration }: Checkout): string | undefined {
  const { status, reason, default: commit } = integration ?? {};
  if (!commit || status !== "verified" && !reason?.endsWith("the remote default")) return undefined;
  return `${commit.ref.replace(/^refs\/heads\//, "")} at ${commit.sha.slice(0, 7)}`;
}

function remainsOf({ changes, partly_deleted }: Checkout): string {
  if (partly_deleted) return "Partly deleted";
  const count = (...keys: string[]) => new Set(keys.flatMap(key => changes[key] ?? [])).size;
  const parts = ([
    [count("staged", "unstaged", "unmerged"), "changed"], [count("untracked"), "new"], [count("ignored_unique", "ignored_unverified"), "ignored"],
  ] as const).filter(([files]) => files);
  return parts.length === 1 ? plural(parts[0]![0], `${parts[0]![1]} file`) : parts.map(([files, what]) => `${files} ${what}`).join(", ");
}

const SHELL = /^-?(ba|z|fi|da|k|c|tc)?sh$/;
/** What uses a checkout, with the most telling owner first. */
function usesOf({ owners }: Checkout): [word: string, reason: string][] {
  const uses = owners.map((owner): [number, string, string] =>
    owner.type === "task" ? [0, "omp task", `Task ${owner.id ?? "without a name"} is running`]
    : owner.type === "session" ? [1, "omp session", "An omp session works in it"]
    : SHELL.test(owner.command ?? "") ? [2, "Open pane", "A shell is open in it"]
    : [3, "Process", `${owner.command || "A process"} runs in it`]);
  return uses.sort(([a], [b]) => a - b).map(([, word, reason]) => [word, reason]);
}

const andMore = (all: string[]) => all.length > 1 ? `${all[0]} and ${all.length - 1} more` : all[0]!;

function uniqueRow(checkout: Checkout, branches: number): Kept {
  const refs = checkout.unique_history.map(({ ref }) => ref === "HEAD" ? "Commits without a branch" : ref.replace(/^refs\/(heads|tags)\//, ""));
  return {
    state: "unique", count: 1, size: 0, name: nameOf(checkout), path: checkout.path,
    word: branches ? plural(branches, "branch", "branches") : "No branch", reason: andMore(refs), detail: refs.join(", "),
  };
}

function inUseRow(checkout: Checkout): Kept {
  const uses = usesOf(checkout);
  return {
    state: "in-use", count: 1, size: 0, name: nameOf(checkout), path: checkout.path,
    word: uses[0]![0], reason: uses[0]![1], detail: [...new Set(uses.map(([, reason]) => reason))].join(", "),
  };
}

const USE_ORDER = ["omp task", "omp session", "Open pane", "Process"];

function listing({ checkouts, evidence_gaps }: Inventory): { offers: Offer[]; kept: Kept[] } {
  const offers: Offer[] = [];
  const unique: [branches: number, Kept][] = [];
  const inUse: Kept[] = [];
  const withheld = new Map<string, number>();
  for (const checkout of checkouts) {
    const sorted = sortCheckout(checkout);
    if (sorted === "safe" || sorted === "leftover") {
      offers.push({
        key: checkout.path, proof: checkout.fingerprint, name: nameOf(checkout), project: repoOf(checkout), ageSeconds: secondsSinceUse(checkout), size: 0,
        as: sorted === "safe" ? "safe" : "unchecked", ...(sorted === "leftover" ? { remains: remainsOf(checkout), facts: { branch: checkout.branch ?? undefined, compared: comparedWith(checkout), lost: lostOf(checkout) } } : {}),
        evidence: evidenceOf(checkout),
      });
    } else if (sorted === "unique") {
      const branches = checkout.unique_history.filter(({ ref }) => ref.startsWith("refs/heads/")).length;
      unique.push([branches, uniqueRow(checkout, branches)]);
    }
    else if (sorted === "in-use") inUse.push(inUseRow(checkout));
    else if (sorted === "withheld") {
      const reason = withheldReason(checkout, evidence_gaps);
      withheld.set(reason, (withheld.get(reason) ?? 0) + 1);
    }
  }
  return {
    offers,
    kept: [
      ...unique.sort(([a], [b]) => b - a).map(([, row]) => row),
      ...inUse.sort((a, b) => USE_ORDER.indexOf(a.word!) - USE_ORDER.indexOf(b.word!)),
      ...[...withheld].map(([reason, count]): Kept => ({ state: "withheld", reason, count, size: 0 })),
    ],
  };
}

/** What the checks after a removal and the investigators need. The fingerprint is not part of it. */
const evidenceOf = ({ fingerprint: _proof, reasons: _reasons, owners: _owners, unique_history: _history, ...evidence }: Checkout) => evidence;

/** Lists the checkouts, then deletes the proven safe ones and compares the leftover ones. The cleaner prints its list only after its closing identity check. */
export async function scanCheckouts(record: RunRecord, run: Run) {
  let base: string;
  try {
    const inventory = await runCleaner<Inventory>(run, CLEAN_WT, ["inventory", "--progress"], report => {
      if (report.phase === "scan") record.scanProgress(run.id, KIND, report.done, report.total);
    });
    const { offers, kept } = listing(inventory);
    base = inventory.base;
    record.scanDone(run.id, KIND, offers, kept, { base, leftovers: offers.some(({ as }) => as === "unchecked") });
  } catch (error) {
    record.scanFailed(run.id, KIND, (error as Error).message);
    return;
  }
  await removeCheckouts(record, { ...run, base }, "run");
  await compareLeftovers(record, { ...run, base });
  // The comparison can prove more of them safe.
  await removeCheckouts(record, { ...run, base }, "run");
}

/** Inspects each leftover checkout against its repo and packs the ones that need a judgment. */
async function compareLeftovers(record: RunRecord, run: Run) {
  const rows = record.leftovers(run.id);
  const scanned = new Map(rows.map(row => [row.key, { age: row.age_seconds, evidence: JSON.parse(row.evidence) as Checkout }]));
  // The cleaner refuses the whole request if one path is gone.
  const paths = rows.map(({ key }) => key).filter(path => existsSync(path));
  let inspected: Inventory = { base: run.base!, evidence_gaps: [], checkouts: [] };
  try {
    if (paths.length) {
      const sources = new Set(paths.map(path => scanned.get(path)!.evidence.source_git_dir!));
      const facts = await runCleaner<object>(run, CLEAN_WT, ["inventory", "--base", run.base!, ...[...sources].flatMap(source => ["--prepare-source", source])]);
      record.scanProgress(run.id, KIND, 0, paths.length);
      let started = 0;
      inspected = await withFile(facts, file => runCleaner<Inventory>(
        run, CLEAN_WT, ["inventory", "--progress", "--base", run.base!, ...paths.flatMap(path => ["--target", path]), "--source-facts", file],
        report => { if (report.phase === "checkout" && report.stage === "ownership") record.scanProgress(run.id, KIND, started++, paths.length); },
      ));
    }
    const { offers, kept } = listing(inspected);
    for (const offer of offers) {
      const { age, evidence } = scanned.get(offer.key)!;
      offer.ageSeconds = age;
      // The checks after a removal compare with the instance that the scan listed.
      offer.evidence = { ...offer.evidence, instance_id: evidence.instance_id };
    }
    const leftovers = offers.filter(({ as, evidence }) => as === "unchecked" && (evidence as Checkout).outcome !== "partly deleted");
    const packages = splitPackages(leftovers, ({ evidence }) => (evidence as Checkout).source_git_dir!);
    for (const [at, rows] of packages.entries()) for (const row of rows) row.package = at + 1;
    record.compared(run.id, rows.map(({ id }) => id), offers, kept);
  } catch (error) {
    record.comparisonStopped(run.id, `Cleanup could not compare it with its repo: ${(error as Error).message}`);
  }
}

/** One package without its delete proofs, for the investigator that judges it. */
export function packageEvidence(record: RunRecord, id: string, number: number) {
  return record.packageRows(id, number).map(({ id: row, name, state, evidence }) => {
    const { path, kind, branch, source_git_dir, state: work, changes, integration, sessions, moved_sessions } = JSON.parse(evidence) as Checkout;
    return { row, name, finding: state === "unchecked" ? "missing" : "accepted", path, kind, branch, source_git_dir, state: work, changes, integration, sessions, moved_sessions };
  });
}

/** Runs `use` with a file that holds `value`. */
async function withFile<Output>(value: unknown, use: (file: string) => Promise<Output>): Promise<Output> {
  const dir = mkdtempSync(join(tmpdir(), "vstack-clean-"));
  try {
    const file = join(dir, "input.json");
    writeFileSync(file, JSON.stringify(value));
    return await use(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Deletes the rows that the user or the run confirmed, then checks that they are gone. */
export async function removeCheckouts(record: RunRecord, run: Run, by: "user" | "run") {
  const rows = record.confirmed(run.id, KIND, by);
  const removed: { row: Confirmed; wrapper: Item["wrapper"] }[] = [];
  const args = ["remove", "--await-save", "--base", run.base!, ...by === "user" ? rows.flatMap(row => ["--approve", row.key]) : [], ...rows.map(row => `${row.key}=${row.proof}`)];
  await deleteRows<unknown, Item>(record, run, rows, CLEAN_WT, args, (outcome, { path, reason, error, wrapper }) => {
    if (outcome === "skipped") return { key: path, result: { state: "skipped", reason: skipReason(reason!, by) } };
    if (outcome !== "removed") return { key: path, result: { state: "failed", reason: error } };
    const row = rows.find(({ key }) => key === path);
    if (row) removed.push({ row, wrapper });
    return { key: path, result: "removed" };
  });
  if (removed.length) await confirmRemovals(record, run, removed);
}

function skipReason(reason: string, by: "user" | "run"): string {
  if (reason !== "it changed since the inventory") return sentence(reason);
  // The proof of a judged checkout also covers the commit that it was compared with.
  return by === "user" ? "It or its repo's default branch changed since the agent looked" : "It changed after the scan";
}

/** The read-only pass over a batch. A removal that it cannot confirm gets an unknown result. */
async function confirmRemovals(record: RunRecord, run: Run, removed: { row: Confirmed; wrapper: Item["wrapper"] }[]) {
  const targets = removed.map(({ row }) => JSON.parse(row.evidence!) as Checkout);
  let gap: string | undefined;
  let observations = new Map<string, Observation>();
  try {
    const pass = await withFile(targets, file => runCleaner<Verification>(run, CLEAN_WT, ["inventory", "--base", run.base!, "--verify", file]));
    gap = pass.evidence_gaps[0];
    observations = new Map(pass.observations.map(observation => [observation.path, observation]));
  } catch (error) {
    gap = (error as Error).message;
  }
  for (const [i, { row, wrapper }] of removed.entries()) {
    const observed = observations.get(row.key);
    const doubt = gap ? `The check after the removal did not finish: ${gap}` : unconfirmed(targets[i]!, observed);
    record.rowSettled(row.id, doubt ? { state: "unknown", reason: doubt } : { state: "deleted", reason: wrapperNote(wrapper, observed) });
  }
}

function unconfirmed(target: Checkout, observed: Observation | undefined): string | undefined {
  if (!observed) return "The check after the removal did not report on it";
  if (observed.instance === "replaced") return "Another checkout is in its place now";
  if (observed.omp_listed || observed.ovnfs_listed) return "It is still listed as a checkout";
  if (observed.disk !== "absent" || (target.entry !== target.path && observed.entry_disk !== "absent")) return "Its folder is still there, or there again";
  if (observed.disk_changed) return "Its folder changed during the check";
  if (observed.omp_listed !== false || observed.ovnfs_listed !== false) return "The lists of checkouts could not be read";
  if (target.kind !== "linked-worktree") return undefined;
  if (observed.git_registered !== false) return "Git may still list the worktree";
  return target.branch && observed.branch_preserved !== true ? `Its branch ${target.branch} was not found afterwards` : undefined;
}

/** The omp record folder of an ovnfs checkout has its own outcome, which does not change the checkout's result. */
function wrapperNote(wrapper: Item["wrapper"], observed: Observation | undefined): string | undefined {
  if (!wrapper) return undefined;
  if (wrapper.outcome === "retired") return observed?.wrapper_disk === "absent" ? undefined : `Its omp record at ${wrapper.entry} may still be there`;
  return `Its omp record at ${wrapper.entry} stays: ${wrapper.reason ?? wrapper.error}`;
}
