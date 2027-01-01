import { createHash } from "node:crypto";
import { chmodSync, lstatSync, readdirSync, rmdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { removeEntry } from "../../flow-page/scripts/files.ts";
import { prepareStorage } from "../../flow-page/scripts/live.ts";
import { compactFlowDatabase, deleteFlowEntry } from "../../flow-page/scripts/store.ts";
import { recordResult } from "./cleanup-progress.ts";
import { buildRows, DAY, flowStatus, parseRetiredName, projectGone, readDeleteEvidence, recheckRowLeases, settleDeleteEvidence, type CleanupContext, type Row, type RowKey } from "./cleanup-rows.ts";
import { isScratchSessionId, scratchRoot, SESSION_MARK, TICKETS_KIND } from "./scratch.ts";
import { sessionTitles } from "./session-archives.ts";

const UNITS: Record<string, number> = { h: 3_600_000, d: 86_400_000, w: 604_800_000 };

function usage(message: string): never {
  process.stderr.write(`clean.ts: ${message}\nusage: bun clean.ts --home <dir> [--omp-home <dir>] [--witness <session-id>] [--older-than <age>] [--now <time>] [--delete <snapshot>...]\n`);
  process.exit(2);
}

let parsed;
try {
  parsed = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      home: { type: "string" }, "omp-home": { type: "string" }, witness: { type: "string" },
      "older-than": { type: "string" }, now: { type: "string" }, delete: { type: "boolean" }, progress: { type: "boolean" }, "await-save": { type: "boolean" },
    },
    allowPositionals: true,
  });
} catch (e) {
  usage((e as Error).message);
}
const { values, positionals } = parsed;
if (!values.home) usage("--home is required");
if (positionals.length > 0 && !values.delete) usage(`unexpected argument ${positionals[0]}`);
const reporting = values["await-save"] ? "await-save" : values.progress;
const olderThan = values["older-than"] ?? "15d";
const m = /^(\d+)([hdw]?)$/.exec(olderThan);
if (!m) usage(`--older-than must look like 90d, 90, 36h, or 2w, got ${JSON.stringify(olderThan)}`);
const ttl = Number(m[1]) * UNITS[m[2] || "d"];
const home = resolve(values.home);
const root = scratchRoot(home);
const now = values.now === undefined ? Date.now() : Date.parse(values.now);
if (Number.isNaN(now)) usage(`--now must be an ISO date and time, got ${JSON.stringify(values.now)}`);

const ctx: CleanupContext = {
  ompHome: resolve(values["omp-home"] ?? home), witness: values.witness ?? process.env.PI_SESSION_ID,
  root, now, ttl,
};

function checkAncestors(dir: string) {
  let ancestor = home;
  for (const part of relative(home, dir).split(sep)) {
    ancestor = join(ancestor, part);
    const st = lstatSync(ancestor, { throwIfNoEntry: false });
    if (st && !st.isDirectory()) throw new Error(`${ancestor} is not a directory`);
  }
}
try { checkAncestors(root); } catch (error) { usage((error as Error).message); }

type Snapshot = [version: 1, key: RowKey, request: string, members: string, newest: string];
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("base64url");
const request = digest([home, ctx.ompHome, olderThan]);
const hash = /^[A-Za-z0-9_-]{43}$/;
function segment(value: unknown): value is string {
  return typeof value === "string" && value !== "" && value !== "." && value !== ".." && !/[\/\\\0]/.test(value);
}
function parseSnapshot(raw: string): Snapshot {
  try {
    const snap = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (Array.isArray(snap) && snap.length === 5 && snap[0] === 1 && Array.isArray(snap[1]) && snap[1].length === 3) {
      const [repo, kind, name] = snap[1];
      const named = kind === "retired" ? typeof name === "string" && !!parseRetiredName(name)
        : segment(name) && (kind === "flow" || kind === TICKETS_KIND || kind === "folder" || kind === "session" && isScratchSessionId(name));
      if (segment(repo) && named &&
          snap.slice(2).every(value => typeof value === "string" && hash.test(value))) return snap as Snapshot;
    }
  } catch {}
  usage("--delete needs the unchanged snapshot from a listing, not an entry path");
}
function flowIdentity(flow: NonNullable<Row["flow"]>) {
  const retention = flow.retention;
  if (retention === "unreadable") return digest([flow.folderIdentity, null]);
  return digest([flow.folderIdentity, retention.closed ? retention.flow : [retention.flow, retention.revision ?? null]]);
}
function membersHash(row: Row) {
  return row.flow ? flowIdentity(row.flow)
    : digest([row.ancestors, row.members.map(({ path, identity }) => [relative(root, path), identity]),
      row.retained?.map(({ path, identity }) => [relative(root, path), identity]) ?? [], row.fingerprint ?? null]);
}
function newestHash(row: Row) {
  return digest(row.newest ? [row.newest.path, row.newest.stamp.toString(), row.newest.identity] : null);
}
function snapshot(row: Row) {
  const value: Snapshot = [1, row.key, request, membersHash(row), newestHash(row)];
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}
function display([repo_key, kind, name]: RowKey, titles: Map<string, string>, row?: Row) {
  const retired = kind === "retired" ? parseRetiredName(name) : undefined;
  const session = (id: string) => titles.get(id) ?? id.slice(0, 8);
  const label = kind === "session" ? session(name)
    : retired ? `${session(retired.session)} / ${retired.kind}/${retired.inside}`
    : row?.flow && projectGone(row.flow.retention) ? `${name} · project repository not found` : name;
  return {
    repo_key, kind, name, label,
    ...(retired ? { session_id: retired.session } : {}),
    ...(kind === "flow" || kind === TICKETS_KIND || retired ? { path: row?.members[0]?.path } : {}),
  };
}

const titledSessions = (keys: RowKey[]) =>
  new Set(keys.flatMap(([, kind, name]) => kind === "session" ? [name] : kind === "retired" ? [parseRetiredName(name)!.session] : []));

function removeAllBut(path: string, kept: string[], removed: string[], mark?: string): Failure | undefined {
  try {
    const inside = kept.filter(folder => folder.startsWith(`${path}${sep}`));
    const st = lstatSync(path);
    if (!inside.length || !st.isDirectory()) {
      removeEntry(path);
      removed.push(path);
      return;
    }
    if ((st.mode & 0o700) !== 0o700) chmodSync(path, st.mode | 0o700);
    for (const name of readdirSync(path)) {
      const child = join(path, name);
      if (name === mark || inside.includes(child)) continue;
      const failure = removeAllBut(child, inside, removed);
      if (failure) return failure;
    }
  } catch (error) {
    return { path, reason: (error as Error).message };
  }
}

const RECHECK_ROUNDS = 3;
async function recheckedRow(key: RowKey, members: string, newest: string): Promise<{ row?: Row; reason?: string }> {
  for (let round = 0; ; round++) {
    try {
      await settleDeleteEvidence(ctx, key, evidence);
    } catch (error) {
      return { reason: `Cannot recheck session leases: ${(error as Error).message}` };
    }
    let row: Row | undefined;
    let selectionError: string | undefined;
    try {
      checkAncestors(root);
      const rebuilt = await buildRows(ctx, { key, ...evidence });
      [row] = rebuilt.rows;
      selectionError = rebuilt.selectionError;
    } catch (error) {
      return { reason: (error as Error).message };
    }
    const reason = !row ? selectionError ?? "Row is missing"
      : row.status.state !== "offered" ? row.status.reason
      : membersHash(row) !== members ? row.flow ? "Flow identity changed" : row.key[1] === "retired" ? "Retired Scratch changed" : "Row members changed or were replaced"
      : !row.flow && newestHash(row) !== newest ? "Newest file or its time changed"
      : undefined;
    if (!row || reason) return { row, reason: reason ?? "Row is missing" };
    const status = recheckRowLeases(ctx, row, evidence);
    if (status.state === "changed" && round < RECHECK_ROUNDS) continue;
    return status.state === "offered" ? { row } : { row, reason: status.reason };
  }
}

// Resolves once stdout has taken every byte, so a following process.exit cannot cut a piped listing at the pipe buffer.
const print = (v: unknown) => new Promise<void>((done, fail) => process.stdout.write(`${JSON.stringify(v, null, 2)}\n`, (e) => (e ? fail(e) : done())));

if (!values.delete) {
  const { rows: inventory, inventoryIssues, archiveTitles } = await buildRows(ctx, undefined, values.progress);
  const ready = inventory.filter(row => row.status.state === "offered");
  const titles = archiveTitles ?? await sessionTitles(ctx.ompHome, titledSessions(ready.map(row => row.key)));
  const rows = ready.map(row => {
    const [_, kind, name] = row.key;
    const retention = row.flow?.retention;
    return {
      ...display(row.key, titles, row), ...(kind === "session" ? { session_id: name, ...(titles.has(name) ? {} : { untitled: true }) } : {}),
      ...(typeof retention !== "object" ? {} : retention.closed ? { closed: retention.closed } : retention.settled ? { settled: retention.settled } : {}),
      age_days: Math.floor(row.age / DAY), age_seconds: Math.floor(row.age / 1000), size: row.size, snapshot: snapshot(row),
    };
  });
  const reasons = new Map<string, number>();
  for (const reason of inventoryIssues) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  const keptReasons = new Map<string, { reason: string; count: number; size: number }>();
  for (const { status, size } of inventory) {
    if (status.state === "kept") {
      const group = keptReasons.get(status.reason);
      if (group) { group.count++; group.size += size; }
      else keptReasons.set(status.reason, { reason: status.reason, count: 1, size });
    } else if (status.state === "withheld") reasons.set(status.reason, (reasons.get(status.reason) ?? 0) + 1);
  }
  const kept_by_reason = [...keptReasons.values()]
    .sort((a, b) => b.size - a.size || (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0));
  const kept = kept_by_reason.reduce((total, group) => total + group.count, 0);
  await print({ root, older_than: olderThan, rows, kept, kept_by_reason, withheld: [...reasons].map(([reason, count]) => ({ reason, count })) });
  process.exit(0);
}

if (positionals.length === 0) usage("--delete needs at least one row snapshot");
const targets = [...new Set(positionals)].map(parseSnapshot);
const selected = targets.filter(snap => snap[2] === request).map(snap => snap[1]);
const evidence = await readDeleteEvidence(ctx, selected);
const titles = evidence.archives.titles ?? await sessionTitles(ctx.ompHome, titledSessions(selected));
type Completed = ReturnType<typeof display> & { removed: string[]; freed: number };
type Failure = { path: string; reason: string };
const deleted: Completed[] = [];
const skipped: (ReturnType<typeof display> & { reason: string })[] = [];
const partial: (Completed & { failed_entries: Failure[] })[] = [];
const pruned: string[] = [];
const compact = new Set<string>();
let storagePrepared = false;
for (const [_, key, scope, members, newest] of targets) {
  if (scope !== request) {
    await recordResult(reporting, "skipped", skipped, { ...display(key, titles), reason: "Snapshot home or age does not match" });
    continue;
  }
  const { row, reason } = await recheckedRow(key, members, newest);
  if (!row || reason) {
    await recordResult(reporting, "skipped", skipped, { ...display(key, titles, row), reason: reason ?? "Row is missing" });
    continue;
  }
  const shown = display(key, titles, row);

  const removed: string[] = [];
  const failed_entries: Failure[] = [];
  let freed = 0;
  let refusal: string | undefined;
  for (const member of row.members) {
    const parent = dirname(member.path);
    try {
      checkAncestors(parent);
      if (row.flow) {
        if (!storagePrepared) { await prepareStorage(home); storagePrepared = true; }
        checkAncestors(parent);
        refusal = await deleteFlowEntry(member.path, entry => {
          if (flowIdentity(entry) !== members) return "Flow identity changed";
          const { status } = flowStatus(entry, ctx);
          if (status.state !== "offered") return status.reason;
        });
        if (refusal) break;
        if (row.flow.retention) compact.add(join(root, key[0]));
        removed.push(member.path);
      } else {
        const failure = removeAllBut(member.path, row.retained?.map(({ path }) => path) ?? [], removed, SESSION_MARK);
        if (failure) {
          failed_entries.push(failure);
          continue;
        }
      }
      freed += member.size;
    } catch (error) {
      failed_entries.push({ path: member.path, reason: (error as Error).message });
      continue;
    }
    if (key[1] !== "retired") for (const dir of [parent, dirname(parent)]) {
      try {
        checkAncestors(dir);
        if (readdirSync(dir).length) break;
        rmdirSync(dir);
        pruned.push(dir);
      } catch (error) {
        failed_entries.push({ path: dir, reason: (error as Error).message });
        break;
      }
    }
  }
  const completed = { ...shown, removed, freed };
  if (refusal) await recordResult(reporting, "skipped", skipped, { ...shown, reason: refusal });
  else if (failed_entries.length) await recordResult(reporting, "partial", partial, { ...completed, failed_entries });
  else if (removed.length) await recordResult(reporting, "deleted", deleted, completed);
}
const maintenance_errors: Failure[] = [];
for (const projectScratch of compact) {
  try { compactFlowDatabase(projectScratch); }
  catch (error) { maintenance_errors.push({ path: projectScratch, reason: (error as Error).message }); }
}
await print({ root, deleted, skipped, partial, pruned, maintenance_errors });
if (values["await-save"]) process.exit(0);
