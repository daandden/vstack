import { Database } from "bun:sqlite";
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, type BigIntStats } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { commonDirHash, GLOBAL_KEY, projectKeyOf, repoKey, scratchRoot } from "../../vstack-tmp/scripts/scratch.ts";
import { addAliases, aliasesOf, closedAt, SLUG, upgrade, type State } from "./model.ts";
import { settledAt } from "./progress.ts";
import { Refusal } from "./fields.ts";
import { measureEntry, removeEntry, writeAtomic } from "./files.ts";
import { projectDatabase, and, eq, aliases, bindings, flowActivity, flows, identities, learningProgress, migrations, observationContexts, readerComments } from "./database-runtime.js";
import type { Comments } from "./comments.ts";
import type { Learning } from "./learning.ts";
import { authoringContexts, type AuthoringContext, type ProjectRegistration } from "./observations.ts";

export const FLOW_KIND = "flow";
export const FLOW_STORAGE = "sqlite";
const flowsDir = (home: string, cwd: string): string => join(scratchRoot(home), repoKey(cwd), FLOW_KIND);
const lookup = (alias: string) => /^(spec|ticket):/.test(alias) ? alias.toLowerCase() : alias;
export type Binding = { flow: string; stage: string; session: string; agent: string; bound: string };
type MigrationIdentity = { source: string; flow: string; sha256: string };
export const CLOSED_RETENTION = 15 * 86_400_000;
/**
 * Whether an open Flow's project repository still exists, judged for its repo key from the authoring contexts of every Flow under that key.
 * `gone` needs an identified git common dir that no longer exists; a removed checkout alone proves nothing (ADR 20261210-cleanup-offers-open-flows-whose-project-is-gone).
 */
export type FlowProject = "present" | "gone" | "unidentified";
/** `settled` is the latest Stage finish of an open Settled Flow (ADR 20261210-scratch-cleanup-treats-settled-flows-as-closed). */
export type Retention = { flow: string; revision?: number; closed?: string; settled?: string; project?: FlowProject; lastActive?: string } | "unreadable";
type Captured = ReadonlyMap<string, Uint8Array>;
export type FlowWrite = {
  save: (state: State, captured?: Captured) => void;
  move: (state: State, to: string) => { flow: string; revision: number; moved_from: string };
};

/** All Flow data for one project. Callers use ids, never database tables or storage folders. */
export class FlowStore {
  private opened?: ReturnType<typeof projectDatabase>;
  private get connection() {
    if (!this.opened) {
      try { this.opened = projectDatabase(join(this.scratch, "flow.db"), this.readonly); }
      catch (error) {
        if (this.readonly) throw new Refusal(`validate needs prepared storage (${(error as Error).message}); run any other flow-page command first`);
        throw error;
      }
      if (!this.readonly) this.importJson();
    }
    return this.opened;
  }
  private get db() { return this.connection.db; }
  constructor(private readonly dir: string, private readonly confined = false, private readonly readonly = false) {}
  get scratch(): string { return dirname(this.dir); }
  get key(): string { return basename(this.scratch); }
  contains(path: string): boolean { return path === this.dir || path.startsWith(this.dir + sep); }
  private row(id: string) { return this.db.select().from(flows).where(eq(flows.id, id)).get(); }
  private folder(id: string): string | undefined {
    const row = this.db.select({ folder: flows.folder }).from(flows).where(eq(flows.id, id)).get();
    return row && this.contentFolder(row.folder);
  }
  private contentFolder(name: string): string | undefined {
    if (!SLUG.test(name)) return undefined;
    const folder = join(this.dir, name);
    if (!existsSync(folder)) return undefined;
    if (this.confined && (!lstatSync(folder).isDirectory() || realpathSync(folder) !== folder || !realpathSync(folder).startsWith(realpathSync(this.dir) + sep))) return undefined;
    return folder;
  }
  private requireFolder(id: string): string {
    const folder = this.folder(id);
    if (folder) return folder;
    throw new Refusal(this.hasId(id)
      ? `Flow ${id} has no content any more: it expired after it was closed, or its folder was deleted. Nothing can be read or added under this id; open a new Flow`
      : `this project has no Flow ${id}`);
  }
  read(id: string): State | undefined { return this.folder(id) ? upgrade(this.row(id)!.state) : undefined; }
  revision(id: string): number | undefined {
    if (this.pendingImport(id)) throw new Refusal("validate cannot import legacy JSON; run any other flow-page command first");
    return this.folder(id) ? this.db.select({ revision: flows.revision }).from(flows).where(eq(flows.id, id)).get()?.revision : undefined;
  }
  summary(id: string) {
    const row = this.db.select({ id: flows.id, revision: flows.revision }).from(flows).where(eq(flows.id, id)).get();
    return row && this.folder(id) ? { flow: row.id, revision: row.revision, aliases: this.db.select({ alias: aliases.alias }).from(aliases).where(eq(aliases.flow, id)).orderBy(aliases.position).all().map(a => a.alias) } : undefined;
  }
  *activities() {
    const path = join(this.scratch, "flow.db");
    if (this.confined && lstatSync(path, { throwIfNoEntry: false }) && realpathSync(path) !== path) return;
    const db = this.db;
    const { recordedSince } = db.select().from(flowActivity).get()!;
    for (const { folder, state, revision, revisionAt, stampedRevision } of db.select({
      folder: flows.folder, state: flows.state, revision: flows.revision, revisionAt: flows.revisionAt, stampedRevision: flows.stampedRevision,
    }).from(flows).all()) {
      const at = revision === stampedRevision ? revisionAt : null;
      if (this.contentFolder(folder)) yield { state: upgrade(state), since: at ?? recordedSince, exact: at !== null };
    }
  }
  hasId(id: string): boolean { return this.db.select().from(identities).where(eq(identities.id, id)).get() !== undefined; }
  findIds(alias: string): { flow: { id: string } }[] {
    if (this.pendingImport(alias)) throw new Refusal("validate cannot import legacy JSON; run any other flow-page command first");
    return this.db.select({ id: aliases.flow }).from(aliases).where(eq(aliases.lookup, lookup(alias))).all().map(row => ({ flow: { id: row.id } }));
  }
  migratedFrom(source: string): State | undefined { const identity = this.migration(source); return identity && this.read(identity.flow); }
  binding(session: string, agent: string, missingAsUnbound = !this.readonly): Binding | undefined {
    if (missingAsUnbound && !this.opened && !existsSync(join(this.scratch, "flow.db")) && !existsSync(join(this.dir, ".bindings"))) return undefined;
    if (this.readonly) {
      this.connection;
      const dir = join(this.dir, ".bindings");
      for (const name of existsSync(dir) ? readdirSync(dir) : []) {
        const path = join(dir, name);
        if (name.endsWith(".imported.json") || !lstatSync(path).isFile()) continue;
        let saved: Binding;
        try { saved = JSON.parse(readFileSync(path, "utf8")); } catch { continue; }
        if (saved?.session === session && saved.agent === agent && typeof saved.flow === "string" && (this.row(saved.flow) || this.pendingImport(saved.flow, true))) {
          throw new Refusal("validate cannot import legacy JSON; run any other flow-page command first");
        }
      }
    }
    return this.db.select().from(bindings).where(and(eq(bindings.session, session), eq(bindings.agent, agent))).get()?.data;
  }
  bind(binding: Binding): void {
    this.db.insert(bindings).values({ ...binding, data: binding }).onConflictDoUpdate({ target: [bindings.session, bindings.agent], set: { flow: binding.flow, data: binding } }).run();
  }
  migration(source: string): MigrationIdentity | undefined { return this.db.select().from(migrations).where(eq(migrations.source, source)).get(); }
  registerMigration(identity: MigrationIdentity): void {
    this.db.insert(migrations).values(identity).onConflictDoUpdate({ target: migrations.source, set: identity }).run();
  }
  migrating<T>(fn: () => T): T { return this.connection.sqlite.transaction(fn).immediate(); }
  create<T>(slug: string, fn: (id: string, write: FlowWrite) => T): T {
    return this.migrating(() => {
      let id: string;
      do { id = `${slug}-${randomBytes(3).toString("hex")}`; } while (this.hasId(id) || existsSync(join(this.dir, id)));
      this.db.insert(identities).values({ id }).run();
      const folder = join(this.dir, id);
      mkdirSync(join(folder, "data"), { recursive: true });
      try { return fn(id, this.writer(folder)); }
      catch (error) { rmSync(folder, { recursive: true, force: true }); throw error; }
    });
  }
  commit<T>(id: string, fn: (state: State, write: FlowWrite) => T): T {
    return this.migrating(() => {
      const folder = this.requireFolder(id);
      const state = upgrade(this.row(id)!.state);
      return fn(state, this.writer(folder, state.revision));
    });
  }
  private save(folder: string, state: State, captured?: Captured, revisionAt?: number): void {
    for (const [file, bytes] of captured ?? []) {
      const path = join(folder, "assets", file);
      if (existsSync(path)) continue;
      mkdirSync(dirname(path), { recursive: true });
      writeAtomic(path, bytes);
    }
    const row = { id: state.flow.id, folder: basename(folder), state, revision: state.revision, slug: state.flow.slug, title: state.flow.title, created: state.flow.created, closed: closedAt(state) ?? null };
    this.db.insert(identities).values({ id: state.flow.id }).onConflictDoNothing().run();
    const written = revisionAt === undefined ? row : { ...row, revisionAt, stampedRevision: state.revision };
    this.db.insert(flows).values(written).onConflictDoUpdate({ target: flows.id, set: written }).run();
    for (const [position, alias] of aliasesOf(state).entries()) this.db.insert(aliases).values({ flow: state.flow.id, alias, lookup: lookup(alias), position }).onConflictDoUpdate({ target: [aliases.flow, aliases.alias], set: { position } }).run();
    if (state.migrated) this.registerMigration({ source: state.migrated.from, flow: state.flow.id, sha256: state.migrated.sha256 });
  }
  private writer(folder: string, priorRevision = -1): FlowWrite {
    const save = (dest: string, state: State, captured?: Captured) =>
      this.save(dest, state, captured, state.revision > priorRevision ? Date.now() : undefined);
    return {
      save: (state, captured) => save(folder, state, captured),
      move: (state, to) => {
        const from = basename(folder), dest = join(this.dir, to);
        if (dest === folder) throw new Refusal(`Flow ${state.flow.id} is already in ${to}`);
        if (existsSync(dest)) throw new Refusal(`${to} is taken in this project; choose another folder key`);
        try { renameSync(folder, dest); }
        catch (error) { throw new Refusal(`could not move Flow ${state.flow.id} to ${to} (${(error as Error).message}); it stays in ${from}`); }
        try { addAliases(state, [`folder:${to}`]); save(dest, state); }
        catch (error) { renameSync(dest, folder); throw error; }
        return { flow: state.flow.id, revision: state.revision, moved_from: from };
      },
    };
  }
  readComments(id: string): Comments {
    this.requireFolder(id);
    return this.db.select().from(readerComments).where(eq(readerComments.flow, id)).get()?.data ?? { version: 1, comments: [] };
  }
  readLearning(id: string): Learning {
    this.requireFolder(id);
    return this.db.select().from(learningProgress).where(eq(learningProgress.flow, id)).get()?.data ?? { version: 1, attempts: [], completed: [] };
  }
  updateLearning<T>(id: string, fn: (saved: Learning, state: State) => T): T {
    return this.commit(id, state => {
      const saved = this.readLearning(id), result = fn(saved, state);
      this.db.insert(learningProgress).values({ flow: id, data: saved }).onConflictDoUpdate({ target: learningProgress.flow, set: { data: saved } }).run();
      return result;
    });
  }
  readObservation(id: string): ProjectRegistration {
    this.requireFolder(id);
    const row = this.db.select().from(observationContexts).where(eq(observationContexts.flow, id)).get();
    if (!row) throw new Error("Flow observation context is missing");
    return row.data;
  }
  saveObservation(id: string, registration: ProjectRegistration): void {
    this.requireFolder(id);
    this.db.insert(observationContexts).values({ flow: id, data: registration }).onConflictDoUpdate({ target: observationContexts.flow, set: { data: registration } }).run();
  }
  assets(id: string): string { return join(this.requireFolder(id), "assets"); }
  asset(id: string, file: string): string | undefined {
    if (!/^[a-f0-9]{64}\/[A-Za-z0-9._-]+$/.test(file)) return undefined;
    const folder = this.requireFolder(id);
    const base = realpathSync(join(folder, "assets")), path = join(base, file);
    return base.startsWith(realpathSync(folder) + sep) && lstatSync(path).isFile() && realpathSync(path) === path ? path : undefined;
  }
  private pendingImport(key: string, binding = false): boolean {
    if (!this.readonly) return false;
    this.connection;
    if (!existsSync(this.dir)) return false;
    const folder = key.includes(":") ? undefined : this.row(key)?.folder;
    for (const entry of readdirSync(this.dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !SLUG.test(entry.name)) continue;
      const path = join(this.dir, entry.name, "data/state.json");
      if (!existsSync(path) || !lstatSync(path).isFile() || realpathSync(path) !== path) continue;
      if (!binding && (entry.name === key || entry.name === folder || lookup(`folder:${entry.name}`) === lookup(key))) return true;
      try {
        const state = upgrade(JSON.parse(readFileSync(path, "utf8")));
        if (!SLUG.test(state.flow.id)) continue;
        if (!binding && state.flow.id === key) return true;
        if (binding ? state.flow.id !== key : this.row(state.flow.id) || !aliasesOf(state).some(alias => lookup(alias) === lookup(key))) continue;
        for (const name of ["data/comments.json", "data/learning.json", "observation-project.json"]) {
          const source = join(this.dir, entry.name, name);
          if (!existsSync(source)) continue;
          if (!lstatSync(source).isFile() || realpathSync(source) !== source) throw new Error("import source is not a regular file");
          JSON.parse(readFileSync(source, "utf8"));
        }
        return true;
      } catch {}
    }
    return false;
  }
  private importJson(): void {
    if (!existsSync(this.dir)) return;
    const files = (at: string) => existsSync(at) ? readdirSync(at).map(name => join(at, name)).filter(path => lstatSync(path).isFile() && !path.endsWith(".imported.json")) : [];
    const report = (subject: string, path: string, error: unknown) => process.stderr.write(`flow-page.ts: legacy import failed for ${subject} from ${path}: ${String(error instanceof Error ? error.message : error).replace(/[\r\n]+/g, " ")}\n`);
    this.migrating(() => {
      for (const path of files(join(this.dir, ".ids"))) if (SLUG.test(basename(path))) this.db.insert(identities).values({ id: basename(path) }).onConflictDoNothing().run();
    });
    for (const path of files(join(this.dir, ".migrations"))) {
      try {
        const identity = JSON.parse(readFileSync(path, "utf8")) as MigrationIdentity;
        this.migrating(() => { if (!this.migration(identity.source)) this.registerMigration(identity); });
        renameSync(path, `${path}.imported.json`);
      } catch (error) { report(`migration identity ${basename(path)}`, path, error); }
    }
    for (const entry of readdirSync(this.dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !SLUG.test(entry.name)) continue;
      const folder = join(this.dir, entry.name), path = join(folder, "data", "state.json");
      if (!existsSync(path) || !lstatSync(path).isFile() || realpathSync(path) !== path) continue;
      let source = path;
      try {
        this.migrating(() => {
          if (!existsSync(path)) return;
          const state = upgrade(JSON.parse(readFileSync(path, "utf8")));
          if (!SLUG.test(state.flow.id)) throw new Error("invalid imported Flow id");
          if (!this.row(state.flow.id)) {
            const data = (at: string) => {
              source = join(folder, at);
              if (!existsSync(source)) return undefined;
              if (!lstatSync(source).isFile() || realpathSync(source) !== source) throw new Error("import source is not a regular file");
              return JSON.parse(readFileSync(source, "utf8"));
            };
            addAliases(state, [`folder:${entry.name}`]);
            this.save(folder, state);
            const comments = data("data/comments.json"), learning = data("data/learning.json"), context = data("observation-project.json");
            if (comments) this.db.insert(readerComments).values({ flow: state.flow.id, data: comments }).run();
            if (learning) this.db.insert(learningProgress).values({ flow: state.flow.id, data: learning }).run();
            if (context) this.saveObservation(state.flow.id, context);
          }
        });
        for (const name of ["state", "comments", "learning"]) {
          source = join(folder, "data", `${name}.json`);
          if (existsSync(source)) renameSync(source, join(folder, "data", `${name}.imported.json`));
        }
      } catch (error) { report(`Flow ${entry.name}`, source, error); }
    }
    for (const path of files(join(this.dir, ".bindings")).filter(path => !path.endsWith(".imported.json"))) {
      try {
        const saved = JSON.parse(readFileSync(path, "utf8")) as Binding;
        if (!this.row(saved.flow)) continue;
        this.migrating(() => this.bind(saved));
        renameSync(path, path.replace(/\.json$/, ".imported.json"));
      } catch (error) { report(`binding ${basename(path)}`, path, error); }
    }
  }
  retention(path: string, st: BigIntStats): FlowRetentionEntry {
    const entry = basename(path);
    if (entry.startsWith(".")) return { path, entry, registry: true, folderIdentity: "", size: 0, retention: "unreadable" };
    const row = this.db.select(retentionColumns).from(flows).where(eq(flows.folder, entry)).get();
    return retentionEntry(path, st, row && indexRetention(this.connection.sqlite, this.key, [row]).get(entry));
  }
  delete(path: string, recheck: (entry: FlowRetentionEntry) => string | undefined): string | undefined {
    let staged: string | undefined;
    let reason: string | undefined;
    let deletedId: string | undefined;
    try {
      reason = this.migrating(() => {
        const reason = recheck(this.retention(path, lstatSync(path, { bigint: true })));
        if (reason) return reason;
        const row = this.db.select({ id: flows.id }).from(flows).where(eq(flows.folder, basename(path))).get();
        deletedId = row?.id;
        staged = join(this.dir, `.${basename(path)}.delete-${randomBytes(8).toString("hex")}`);
        renameSync(path, staged);
        if (row) {
          for (const table of [bindings, readerComments, learningProgress, observationContexts]) this.db.delete(table).where(eq(table.flow, row.id)).run();
          this.db.delete(flows).where(eq(flows.id, row.id)).run();
        }
      });
    } catch (error) {
      if (staged && existsSync(staged)) renameSync(staged, path);
      throw error;
    }
    if (staged) removeEntry(staged);
    if (deletedId) {
      const legacyBindings = join(this.dir, ".bindings");
      if (existsSync(legacyBindings)) for (const name of readdirSync(legacyBindings)) {
        const path = join(legacyBindings, name);
        if (!lstatSync(path).isFile()) continue;
        try { if ((JSON.parse(readFileSync(path, "utf8")) as Binding).flow === deletedId) rmSync(path); } catch {}
      }
    }
    return reason;
  }
  compact(): void {
    this.connection.sqlite.exec("VACUUM");
    this.connection.sqlite.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }
}

export const projectStore = (home: string, cwd: string, readonly = false): FlowStore => new FlowStore(flowsDir(home, cwd), false, readonly);
export function hostedStore(home: string, key: string): FlowStore | undefined {
  if (!/^[^./\\\x00][^/\\\x00]*$/.test(key)) return undefined;
  const dir = join(scratchRoot(home), key, FLOW_KIND);
  return realpathSync(dir).startsWith(realpathSync(scratchRoot(home)) + sep) ? new FlowStore(dir, true) : undefined;
}

export type FlowRetentionEntry = { path: string; entry: string; registry: boolean; folderIdentity: string; size: number; retention: Retention };
const retentionColumns = { folder: flows.folder, id: flows.id, revision: flows.revision, closed: flows.closed };
type FlowRow = { folder: string; id: string; revision: number; closed: string | null };
type IndexedRetention = FlowRow & { settled?: string; project?: FlowProject; lastActive?: string };

const absolute = (path: unknown): path is string => typeof path === "string" && isAbsolute(path);
/** Only a missing path counts as absent; a permission or other error leaves the directory possibly present. */
function mayExist(path: string): boolean {
  try { statSync(path); return true; }
  catch (error) { const code = (error as NodeJS.ErrnoException).code; return code !== "ENOENT" && code !== "ENOTDIR"; }
}
function checkoutOf(key: string, cwd: string): boolean {
  try { return repoKey(cwd) === key; } catch { return false; }
}

function projectEvidence(key: string, contexts: AuthoringContext[]): FlowProject {
  const identified = new Set<string>();
  for (const { cwd, common } of contexts) {
    if (absolute(common) && key.endsWith(`-${commonDirHash(common)}`)) identified.add(common);
    else if (absolute(cwd) && projectKeyOf(cwd, join(cwd, ".git")) === key) identified.add(join(cwd, ".git"));
  }
  if (identified.size) return [...identified].some(mayExist) ? "present" : "gone";
  return contexts.some(({ cwd }) => absolute(cwd) && existsSync(cwd) && checkoutOf(key, cwd)) ? "present" : "unidentified";
}

function newestActivity(s: State | undefined, contexts: AuthoringContext[]): string | undefined {
  if (!s) return undefined;
  const times = [s.flow.created, ...s.stages.flatMap(st => [st.opened, st.finished]), ...s.rounds.map(r => r.time), ...s.lifecycle.map(l => l.time), ...contexts.map(c => c.time)];
  const stamps = times.map(t => typeof t === "string" ? Date.parse(t) : NaN).filter(Number.isFinite);
  return stamps.length ? new Date(Math.max(...stamps)).toISOString() : undefined;
}

function openState(sqlite: Database, id: string): State | undefined {
  try { return upgrade(JSON.parse(sqlite.query<{ state: string }, [string]>("SELECT state FROM flows WHERE id = ?").get(id)!.state)); }
  catch { return undefined; }
}

function indexRetention(sqlite: Database, key: string, rows: FlowRow[]): Map<string, IndexedRetention> {
  const out = new Map<string, IndexedRetention>(rows.map(row => [row.folder, row]));
  const open = rows.filter(row => row.closed === null);
  if (!open.length) return out;
  const contexts = key === GLOBAL_KEY ? undefined : new Map(sqlite.query<{ flow: string; data: string }, []>("SELECT flow, data FROM observation_contexts").all().map(row => [row.flow, authoringContexts(JSON.parse(row.data))]));
  const project = contexts && projectEvidence(key, [...contexts.values()].flat());
  for (const row of open) {
    const state = openState(sqlite, row.id);
    const settled = state && settledAt(state);
    out.set(row.folder, {
      ...row, ...(settled ? { settled } : {}), ...(project ? { project } : {}),
      ...(project === "gone" ? { lastActive: newestActivity(state, contexts!.get(row.id) ?? []) } : {}),
    });
  }
  return out;
}

function retentionEntry(path: string, st: BigIntStats, row?: IndexedRetention, allowLegacy = false): FlowRetentionEntry {
  const base = { path, entry: basename(path), registry: false, folderIdentity: `${st.dev}:${st.ino}:${st.birthtimeNs}`, size: 0 };
  if (!st.isDirectory()) return { ...base, retention: "unreadable" };
  try {
    let retention: Retention = "unreadable";
    if (row) {
      retention = {
        flow: row.id, revision: row.revision, ...(row.closed === null ? {} : { closed: row.closed }), ...(row.settled ? { settled: row.settled } : {}),
        ...(row.project ? { project: row.project } : {}), ...(row.lastActive ? { lastActive: row.lastActive } : {}),
      };
    } else if (allowLegacy) {
      const data = join(path, "data");
      if (lstatSync(data, { throwIfNoEntry: false })?.isDirectory()) {
        const source = join(data, "state.json");
        if (lstatSync(source, { throwIfNoEntry: false })?.isFile()) {
          const state = upgrade(JSON.parse(readFileSync(source, "utf8")));
          const closed = closedAt(state), settled = closed ? undefined : settledAt(state);
          if (SLUG.test(state.flow.id)) retention = { flow: state.flow.id, revision: state.revision, closed, ...(settled ? { settled } : {}) };
        }
      }
    }
    return { ...base, size: retention === "unreadable" ? 0 : measureEntry(path, st).size, retention };
  } catch {
    return { ...base, retention: "unreadable" };
  }
}

// A SQLite read-only connection may still create or write a WAL shared-memory file.
// Query a private copy of the database and WAL. Reject a copy made during a write or checkpoint.
function indexedRetention(projectScratch: string): Map<string, IndexedRetention> {
  const db = join(projectScratch, "flow.db"), wal = `${db}-wal`;
  const source = [db, wal];
  function stat(path: string) {
    const st = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    if (st && !st.isFile()) throw new Error(`${path} is not a regular file`);
    return st;
  }
  const before = source.map(stat);
  if (!before[0]) {
    if (before[1]) throw new Error("Flow WAL is present without its database");
    return new Map();
  }
  const home = realpathSync(resolve(projectScratch, "../../.."));
  function stagingCopy(base: string): string {
    const staging = realpathSync(base);
    const rel = relative(home, staging);
    if (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`)) {
      throw new Error("Flow retention cannot copy the database under the Scratch home");
    }
    return mkdtempSync(join(staging, "vstack-flow-read-"));
  }
  let folder: string;
  try { folder = stagingCopy(tmpdir()); }
  catch (error) {
    const system = process.platform === "win32" ? process.env.SystemRoot : undefined;
    if (!system || !isAbsolute(system)) throw error;
    folder = stagingCopy(join(system, "Temp"));
  }
  try {
    const copy = join(folder, "flow.db");
    for (const [i, path] of source.entries()) if (before[i]) {
      copyFileSync(path, join(folder, basename(path)), constants.COPYFILE_FICLONE);
    }
    for (const [i, path] of source.entries()) {
      const a = before[i], b = stat(path);
      if (a?.dev !== b?.dev || a?.ino !== b?.ino || a?.size !== b?.size || a?.mtimeNs !== b?.mtimeNs || a?.ctimeNs !== b?.ctimeNs) {
        throw new Error("Flow database changed during listing");
      }
    }
    const sqlite = new Database(copy, { readonly: true, strict: true });
    try {
      return indexRetention(sqlite, basename(projectScratch), sqlite.query<FlowRow, []>("SELECT folder, id, revision, closed FROM flows").all());
    } finally { sqlite.close(); }
  } finally { rmSync(folder, { recursive: true, force: true }); }
}

export function flowRetentionEntries(projectScratch: string, only?: string): FlowRetentionEntry[] {
  const dir = join(projectScratch, FLOW_KIND);
  const names = (only === undefined ? readdirSync(dir).sort() : [only]).filter(name => !name.startsWith("."));
  if (!names.length) return [];
  function readIndex(): Map<string, IndexedRetention> | undefined {
    try { return indexedRetention(projectScratch); }
    catch { return undefined; }
  }
  const indexed = readIndex();
  return names.flatMap(name => {
    const path = join(dir, name);
    try {
      const st = lstatSync(path, { bigint: true, throwIfNoEntry: false });
      return st ? [retentionEntry(path, st, indexed?.get(name), indexed !== undefined)] : [];
    } catch {
      return [{ path, entry: name, registry: false, folderIdentity: "", size: 0, retention: "unreadable" }];
    }
  });
}
export async function deleteFlowEntry(path: string, recheck: (entry: FlowRetentionEntry) => string | undefined): Promise<string | undefined> {
  return new FlowStore(dirname(path)).delete(path, recheck);
}
export function compactFlowDatabase(projectScratch: string): void {
  new FlowStore(join(projectScratch, FLOW_KIND)).compact();
}

