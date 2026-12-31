import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { deleteRows, runCleaner } from "./cleaner.ts";
import type { Confirmed, Kept, Offer, Run, RunRecord } from "./record.ts";

const CLEAN_WT = join(import.meta.dir, "..", "..", "clean-wt", "scripts", "clean-wt.ts");
const KIND = "checkout";

type Owner = { type: "session" | "task" | "process"; id?: string; pid?: number | null; command?: string };
type Checkout = {
  path: string; entry: string; kind: string; outcome: string; instance_id?: string; verdict: "owned" | "uncertain" | "unused";
  reasons: string[]; owners: Owner[]; state: string; changes: Record<string, string[]>; unique_history: { ref: string }[];
  fingerprint: string; branch: string | null; branch_ref?: string; git_common_dir?: string; source_git_dir?: string; automatic?: boolean;
  sessions: { file: string }[]; ovnfs?: { name: string; source: string }; wrapper?: { entry: string };
  partly_deleted?: { size_bytes: number | null };
};
type Inventory = { base: string; evidence_gaps: string[]; checkouts: Checkout[] };
type Item = { path: string; reason?: string; error?: string; wrapper?: { entry: string; outcome: "retired" | "retained" | "failed"; reason?: string; error?: string } };
type Observation = {
  path: string; disk: string; entry_disk?: string; wrapper_disk?: string; instance: string; disk_changed?: boolean;
  omp_listed: boolean | null; ovnfs_listed: boolean | null; git_registered?: boolean | null; branch_preserved?: boolean | null;
};
type Verification = { evidence_gaps: string[]; observations: Observation[] };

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
function secondsSinceUse({ path, sessions }: Checkout): number {
  const times = (sessions.length ? sessions.map(({ file }) => file) : [path])
    .map(file => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0);
  const last = Math.max(...times);
  return last ? Math.max(0, Math.floor((Date.now() - last) / 1000)) : 0;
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
      const { path, entry, kind, outcome, instance_id, branch, branch_ref, git_common_dir, ovnfs, wrapper } = checkout;
      offers.push({
        key: path, proof: checkout.fingerprint, name: nameOf(checkout), project: repoOf(checkout), ageSeconds: secondsSinceUse(checkout), size: 0,
        as: sorted === "safe" ? "safe" : "unchecked", ...(sorted === "leftover" ? { remains: remainsOf(checkout) } : {}),
        evidence: { path, entry, kind, outcome, instance_id, branch, branch_ref, git_common_dir, ovnfs, wrapper },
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

/** Lists the checkouts, then deletes the proven safe ones. The cleaner prints its list only after its closing identity check. */
export async function scanCheckouts(record: RunRecord, run: Run) {
  let base: string;
  try {
    const inventory = await runCleaner<Inventory>(run, CLEAN_WT, ["inventory", "--progress"], report => {
      if (report.phase === "scan") record.scanProgress(run.id, KIND, report.done, report.total);
    });
    const { offers, kept } = listing(inventory);
    base = inventory.base;
    record.scanDone(run.id, KIND, offers, kept, base);
  } catch (error) {
    record.scanFailed(run.id, KIND, (error as Error).message);
    return;
  }
  await removeCheckouts(record, { ...run, base }, record.confirmed(run.id, KIND, "run"));
}

/** Deletes the rows, then checks that they are gone. */
export async function removeCheckouts(record: RunRecord, run: Run, rows: Confirmed[]) {
  const removed: { row: Confirmed; wrapper: Item["wrapper"] }[] = [];
  const args = ["remove", "--await-save", "--base", run.base!, ...rows.map(row => `${row.key}=${row.proof}`)];
  await deleteRows<unknown, Item>(record, run, rows, CLEAN_WT, args, (outcome, { path, reason, error, wrapper }) => {
    if (outcome === "skipped") return { key: path, result: { state: "skipped", reason: skipReason(reason!) } };
    if (outcome !== "removed") return { key: path, result: { state: "failed", reason: error } };
    const row = rows.find(({ key }) => key === path);
    if (row) removed.push({ row, wrapper });
    return { key: path, result: "removed" };
  });
  if (removed.length) await confirmRemovals(record, run, removed);
}

function skipReason(reason: string): string {
  return reason === "it changed since the inventory" ? "It changed after the scan" : sentence(reason);
}

/** The read-only pass over a batch. A removal that it cannot confirm gets an unknown result. */
async function confirmRemovals(record: RunRecord, run: Run, removed: { row: Confirmed; wrapper: Item["wrapper"] }[]) {
  const targets = removed.map(({ row }) => JSON.parse(row.evidence!) as Checkout);
  let gap: string | undefined;
  let observations = new Map<string, Observation>();
  const dir = mkdtempSync(join(tmpdir(), "vstack-clean-"));
  try {
    const file = join(dir, "checkouts.json");
    writeFileSync(file, JSON.stringify(targets));
    const pass = await runCleaner<Verification>(run, CLEAN_WT, ["inventory", "--base", run.base!, "--verify", file]);
    gap = pass.evidence_gaps[0];
    observations = new Map(pass.observations.map(observation => [observation.path, observation]));
  } catch (error) {
    gap = (error as Error).message;
  } finally {
    rmSync(dir, { recursive: true, force: true });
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
