import { afterAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { ENV, git } from "./support/fixture.ts";
import { editStoredFlow, editStoredObservation, flowMetadataPaths, legacyFlowFixture, storedFolder, touchStoredFiles } from "./support/flow-store.ts";
import { flowRetentionEntries } from "../plugin/skills/flow-page/scripts/store.ts";
import { flowStatus } from "../plugin/skills/vstack-tmp/scripts/cleanup-rows.ts";

const SCRIPT = join(import.meta.dir, "..", "plugin", "skills", "flow-page", "scripts", "flow-page.ts");
const CLEAN = join(import.meta.dir, "..", "plugin", "skills", "vstack-tmp", "scripts", "clean.ts");
const DAY = 86_400_000;
const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-page-retention-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));

let n = 0;
function world() {
  const base = join(root, String(n++));
  const home = join(base, "home");
  const project = join(base, "project");
  mkdirSync(home, { recursive: true });
  mkdirSync(project, { recursive: true });
  git(project, "init", "-q", "-b", "main");
  git(project, "commit", "-q", "--allow-empty", "-m", "base");
  return { base, home, project, at: { cwd: project, home } };
}

type Run = { code: number; stdout: string; stderr: string; json: any };
type At = { cwd: string; home: string };
function spawn(cmd: string[], cwd: string, env: Record<string, string>, stdin?: unknown): Run {
  const r = Bun.spawnSync(cmd, { cwd, env, stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(JSON.stringify(stdin)), stdout: "pipe", stderr: "pipe" });
  const stdout = r.stdout.toString();
  let json: any;
  try {
    json = JSON.parse(stdout);
  } catch {
    json = undefined;
  }
  return { code: r.exitCode, stdout, stderr: r.stderr.toString(), json };
}
const run = (args: string[], at: At, session?: string, stdin?: unknown) =>
  spawn([process.execPath, SCRIPT, ...args, "--home", at.home], at.cwd, { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_HOST: "off", ...(session ? { PI_SESSION_ID: session } : {}) }, stdin);
const clean = (at: At, from: number, days: number, ...args: string[]) =>
  spawn([process.execPath, CLEAN, "--home", at.home, "--now", new Date(from + days * DAY).toISOString(), ...args], at.cwd, ENV);
const ok = (r: Run): any => {
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  return r.json;
};
const listed = (r: Run): string[] => ok(r).rows.map((row: { path: string }) => row.path);
const snapshotFor = (r: Run, path: string): string => {
  const snapshot = ok(r).rows.find((row: { path: string }) => row.path === path)?.snapshot;
  expect(snapshot).toEqual(expect.any(String));
  return snapshot;
};

const contribution = (...items: object[]) => ({ version: 1, items });
const card = (ref: string) => ({ ref, title: `Finding ${ref}`, label: "issue", blocking: true, impact: `Users see ${ref}.`, action: `Fix ${ref}.`, evidence: `${ref}.ts:1` });
const FINISH = { kind: "stage", state: "finished", result: "Review complete." };
const RESULT = contribution({ kind: "result", shape: "cards", title: "Late", entries: [card("late")] });
/** An open Flow with one Result; its Stage stays in progress unless `more` finishes it. */
function activeFlow(w: ReturnType<typeof world>, session = "s-1", ...more: object[]) {
  const o = ok(run(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Retention proof", "--skill", "explain"], w.at, session));
  ok(run(["submit"], w.at, session, contribution({ kind: "result", ref: "r", shape: "cards", title: "Findings", entries: [card("a")] }, ...more)));
  return { ...o, folder: storedFolder(w.at.home, o.flow) };
}
const finishedFlow = (w: ReturnType<typeof world>, session = "s-1") => activeFlow(w, session, FINISH);
const lifecycleTime = (at: At, flow: string): number => Date.parse(ok(run(["show", "--flow", flow], at)).lifecycle.at(-1).time);
const lastFinish = (at: At, flow: string): string => ok(run(["show", "--flow", flow], at)).stages.map((st: { finished: string }) => st.finished).sort((a: string, b: string) => Date.parse(a) - Date.parse(b)).at(-1);


test("a settled Flow becomes eligible 15 days after its latest Stage finishes, whatever its file times say", () => {
  const w = world();
  const f = finishedFlow(w);
  const at = Date.parse(lastFinish(w.at, f.flow));
  expect(ok(run(["show", "--flow", f.flow], w.at)).open).toBe(true);
  touchStoredFiles(f.folder, at - 1000 * DAY);

  expect(listed(clean(w.at, at, 14))).not.toContain(f.folder);
  expect(listed(clean(w.at, at, 16, "--older-than", "30d"))).not.toContain(f.folder);
  const row = ok(clean(w.at, at, 16)).rows.find((row: { path: string }) => row.path === f.folder);
  expect(row).toMatchObject({ age_days: 16, settled: lastFinish(w.at, f.flow) });
  expect(row).not.toHaveProperty("closed");
  expect(ok(run(["show", "--flow", f.flow], w.at)).flow.id).toBe(f.flow);
});

test("a Flow with a Stage in progress, open work, or an unreached End state is never listed, however old", () => {
  const w = world();
  const busy = ok(run(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Busy", "--skill", "explain"], w.at, "s-busy"));
  const flows: [string, string, boolean][] = [[storedFolder(w.at.home, busy.flow), "Stage in progress", false]];
  const resolveLater = (refs: Record<string, string>) => [{ kind: "blocker", blocker: refs.b, resolved: "Owner answered" }, { kind: "end-state", reached: "commit", evidence: ["abc123"] }];
  const cases: [string, object[], boolean, ((refs: Record<string, string>) => object[])?][] = [
    ["pending task", [{ kind: "task", title: "Next", state: "pending" }], false],
    ["active task", [{ kind: "task", title: "Now", state: "active" }], false],
    ["open blocker", [{ kind: "blocker", text: "Waits on the owner" }], false],
    ["unreached End state", [{ kind: "end-state", requested: "shipped" }, { kind: "end-state", reached: "commit", evidence: ["abc123"] }], false],
    ["settled work", [{ kind: "task", ref: "t", title: "Done", state: "done", evidence: ["bun test: 1 pass"] }, { kind: "blocker", ref: "b", text: "Was blocked", tasks: ["t"] }, { kind: "end-state", requested: "commit" }], true, resolveLater],
    ["no delivery", [{ kind: "task", title: "Skipped", state: "skipped", reason: "Not needed" }, { kind: "end-state", requested: "none" }], true],
  ];
  for (const [title, items, settled, then] of cases) {
    const session = `s-${flows.length}`;
    const o = ok(run(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", title, "--skill", "explain"], w.at, session));
    const refs = ok(run(["submit"], w.at, session, contribution(...items))).refs;
    if (then) ok(run(["submit"], w.at, session, contribution(...then(refs))));
    ok(run(["submit"], w.at, session, contribution(FINISH)));
    flows.push([storedFolder(w.at.home, o.flow), title, settled]);
  }
  for (const [folder] of flows) touchStoredFiles(folder, Date.now() - 2000 * DAY);

  const rows = listed(clean(w.at, Date.now(), 500, "--older-than", "90d"));
  for (const [folder, title, settled] of flows) expect([title, rows.includes(folder)]).toEqual([title, settled]);
  for (const [folder] of flows) expect(existsSync(folder)).toBe(true);
});

test.each([
  ["missing", undefined],
  ["unparseable", "not a timestamp"],
] as const)("Stage finish time (%s) keeps its Flow protected", (_label, finish) => {
  const w = world();
  const f = finishedFlow(w);
  ok(run(["open", "--status", "Reviewing the change.", "--flow", f.flow, "--skill", "grill-me", "--parent", f.stage], w.at, "s-2"));
  ok(run(["submit"], w.at, "s-2", contribution(FINISH)));
  const now = Date.now();
  const selected = snapshotFor(clean(w.at, now, 500), f.folder);
  editStoredFlow(w.at.home, f.flow, state => { state.stages[1].finished = finish; });

  const listing = ok(clean(w.at, now, 500));
  expect(listing.rows).toEqual([]);
  expect(listing.kept).toBe(1);
  const result = ok(clean(w.at, now, 500, "--delete", selected));
  expect(result.deleted).toEqual([]);
  expect(result.skipped).toMatchObject([{ path: f.folder, reason: "Open Flow" }]);
  expect(existsSync(f.folder)).toBe(true);
});

test("a settled Flow saved before SQLite is listed by its latest Stage finish and deleted on confirmation", () => {
  const w = world();
  const legacy = legacyFlowFixture(w.at.home, w.project);
  const finished = new Date(Date.now() - 40 * DAY).toISOString();
  legacy.state.stages = legacy.state.stages.map(st => ({ ...st, state: "finished", finished }));
  writeFileSync(legacy.source, JSON.stringify(legacy.state));

  const listing = clean(w.at, Date.now(), 0);
  expect(ok(listing).rows.find((row: { path: string }) => row.path === legacy.folder)).toMatchObject({ settled: finished, age_days: 40 });
  const result = ok(clean(w.at, Date.now(), 0, "--delete", snapshotFor(listing, legacy.folder)));
  expect(result.deleted).toMatchObject([{ removed: [legacy.folder] }]);
  expect(existsSync(legacy.folder)).toBe(false);
});

test("a settled Flow that gains a Stage after listing is skipped on delete, and its clock restarts at that Stage's finish", () => {
  const w = world();
  const f = finishedFlow(w);
  const at = Date.parse(lastFinish(w.at, f.flow));
  const selected = snapshotFor(clean(w.at, at, 16), f.folder);

  ok(run(["open", "--status", "Reviewing the change.", "--flow", f.flow, "--skill", "grill-me", "--parent", f.stage], w.at, "s-2"));
  const result = ok(clean(w.at, at, 16, "--delete", selected));
  expect(result.deleted).toEqual([]);
  expect(result.skipped).toMatchObject([{ path: f.folder, reason: "Open Flow" }]);
  expect(existsSync(f.folder)).toBe(true);

  ok(run(["submit"], w.at, "s-2", contribution(FINISH)));
  const later = Date.parse(lastFinish(w.at, f.flow));
  expect(listed(clean(w.at, later, 14))).not.toContain(f.folder);
  expect(listed(clean(w.at, later, 16))).toContain(f.folder);
});

test("a closed Flow becomes eligible 15 days after its close, whatever its file times or reads say", () => {
  const w = world();
  const f = finishedFlow(w);
  const closed = ok(run(["close", "--flow", f.flow], w.at));
  expect(closed.flow).toBe(f.flow);
  const at = lifecycleTime(w.at, f.flow);
  expect(ok(run(["show", "--flow", f.flow], w.at)).open).toBe(false);

  touchStoredFiles(f.folder, at - 1000 * DAY);
  expect(listed(clean(w.at, at, 14))).not.toContain(f.folder);
  expect(listed(clean(w.at, at, 16, "--older-than", "30d"))).not.toContain(f.folder);

  for (const read of [["show", "--flow", f.flow], ["find", `slug:${ok(run(["show", "--flow", f.flow], w.at)).flow.slug}`]]) ok(run(read, w.at));
  expect(lifecycleTime(w.at, f.flow)).toBe(at);
  touchStoredFiles(f.folder, at + 15 * DAY);
  const due = ok(clean(w.at, at, 16));
  const row = due.rows.find((row: { path: string }) => row.path === f.folder);
  expect(row).toMatchObject({ age_days: 16, closed: ok(run(["show", "--flow", f.flow], w.at)).lifecycle.at(-1).time });
  expect(row).not.toHaveProperty("settled");
  expect(listed(clean(w.at, at, 10, "--older-than", "1d"))).not.toContain(f.folder);
});

test("closing needs every Stage finished, and a closed Flow takes no Stage or content until it is reopened", () => {
  const w = world();
  const o = ok(run(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Busy flow", "--skill", "explain"], w.at, "s-1"));
  const busy = run(["close", "--flow", o.flow], w.at);
  expect(busy.code).toBe(1);
  expect(busy.stdout).toBe("");
  expect(ok(run(["show", "--flow", o.flow], w.at)).open).toBe(true);

  ok(run(["submit"], w.at, "s-1", contribution(FINISH)));
  ok(run(["close"], w.at, "s-1"));
  const revision = ok(run(["show", "--flow", o.flow], w.at)).revision;
  for (const [i, r] of [run(["close", "--flow", o.flow], w.at), run(["open", "--status", "Reviewing the change.", "--flow", o.flow, "--skill", "explain"], w.at, "s-2"), run(["submit", "--flow", o.flow, "--stage", o.stage], w.at, undefined, RESULT)].entries()) {
    expect(r.code).toBe(1);
    if (i === 2) expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
    else expect(r.stdout).toBe("");
  }
  expect(ok(run(["show", "--flow", o.flow], w.at)).revision).toBe(revision);
  expect(run(["reopen", "--for", "a repair", "--status", "Reviewing the change.", "--flow", ok(run(["open", "--status", "Reviewing the change.", "--title", "Other", "--goal", "Test another task.", "--skill", "explain"], w.at)).flow, "--skill", "explain"], w.at).code).toBe(1);
});

test("reopening adds a Stage, keeps the history, and protects the Flow again until its next close", () => {
  const w = world();
  const f = finishedFlow(w);
  ok(run(["close", "--flow", f.flow], w.at));
  const closedAt = lifecycleTime(w.at, f.flow);
  const selected = snapshotFor(clean(w.at, closedAt, 16), f.folder);

  const re = ok(run(["reopen", "--for", "a repair", "--status", "Reviewing the change.", "--flow", f.flow, "--skill", "grill-me", "--parent", f.stage], w.at, "s-2"));
  expect(re.bound).toBe(true);
  const s = ok(run(["show", "--flow", f.flow], w.at));
  expect(s.open).toBe(true);
  expect(s.lifecycle.map((l: { event: string }) => l.event)).toEqual(["closed", "reopened"]);
  expect(s.stages.map((st: { id: string; state: string }) => [st.id, st.state])).toEqual([[f.stage, "finished"], [re.stage, "in-progress"]]);
  expect(s.stages[0].results).toHaveLength(1);
  expect(s.stages[1].parent).toBe(f.stage);

  expect(listed(clean(w.at, closedAt, 400))).not.toContain(f.folder);
  const result = ok(clean(w.at, closedAt, 400, "--delete", selected));
  expect(result.deleted).toEqual([]);
  expect(result.skipped).toMatchObject([{ path: f.folder, reason: "Open Flow" }]);
  ok(run(["submit"], w.at, "s-2", contribution(FINISH)));
  ok(run(["close"], w.at, "s-2"));
  expect(listed(clean(w.at, lifecycleTime(w.at, f.flow), 14))).not.toContain(f.folder);
  expect(listed(clean(w.at, lifecycleTime(w.at, f.flow), 16))).toContain(f.folder);
});

test("an expired Flow goes with its data and captured files, and its identity reports the loss instead of starting empty", () => {
  const w = world();
  const opened = ok(run(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Retention proof", "--skill", "explain"], w.at, "s-1"));
  const f = { ...opened, folder: storedFolder(w.at.home, opened.flow) };
  writeFileSync(join(w.project, "captured.bin"), "evidence");
  ok(run(["submit"], w.at, "s-1", contribution(
    { kind: "attachment", ref: "proof", type: "file", caption: "Retained evidence", origin: "project", path: "captured.bin" },
    { kind: "result", shape: "cards", title: "Findings", entries: [card("a")], attachments: ["proof"] },
    FINISH,
  )));
  const late = join(f.folder, ok(run(["show", "--flow", f.flow], w.at)).attachments[0].file);
  expect(readFileSync(late, "utf8")).toBe("evidence");
  const keep = finishedFlow(w, "s-keep");
  ok(run(["close", "--flow", f.flow], w.at));
  const at = lifecycleTime(w.at, f.flow);
  const selected = snapshotFor(clean(w.at, at, 16), f.folder);
  touchStoredFiles(f.folder, at + 17 * DAY);

  const del = ok(clean(w.at, at, 16, "--delete", selected));
  expect(del.deleted).toMatchObject([{ path: f.folder, removed: [f.folder] }]);
  expect(existsSync(f.folder)).toBe(false);
  expect(existsSync(late)).toBe(false);

  const never = run(["find", "never-seen-000000"], w.at);
  for (const args of [["find", f.flow], ["show", "--flow", f.flow], ["open", "--status", "Reviewing the change.", "--flow", f.flow, "--skill", "explain"], ["reopen", "--for", "a repair", "--status", "Reviewing the change.", "--flow", f.flow, "--skill", "explain"], ["submit", "--flow", f.flow, "--stage", f.stage]]) {
    const r = run(args, w.at, "s-1", RESULT);
    expect(r.code).toBe(1);
    if (args[0] === "submit") expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
    else expect(r.stdout).toBe("");
    expect(r.stderr).toContain(f.flow);
    expect(r.stderr.replaceAll(f.flow, "")).not.toBe(never.stderr.replaceAll("never-seen-000000", ""));
  }
  expect(run(["submit"], w.at, "s-1", RESULT).code).toBe(1);
  expect(ok(run(["show", "--flow", keep.flow], w.at)).flow.id).toBe(keep.flow);
  expect(ok(run(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Retention proof", "--skill", "explain"], w.at)).flow).not.toBe(f.flow);
  ok(run(["show"], w.at, "s-keep"));
});

test("an expired Flow snapshot skips a replacement folder", () => {
  const w = world();
  const f = finishedFlow(w);
  ok(run(["close", "--flow", f.flow], w.at));
  const at = lifecycleTime(w.at, f.flow);
  const selected = snapshotFor(clean(w.at, at, 16), f.folder);
  renameSync(f.folder, join(w.base, "original-flow"));
  mkdirSync(f.folder);
  const replacement = join(f.folder, "replacement-only.txt");
  writeFileSync(replacement, "unselected");

  const result = ok(clean(w.at, at, 16, "--delete", selected));
  expect(result).toMatchObject({
    deleted: [], partial: [], skipped: [{ path: f.folder, reason: "Flow identity changed" }],
  });
  expect(readFileSync(replacement, "utf8")).toBe("unselected");
  expect(ok(run(["show", "--flow", f.flow], w.at)).flow.id).toBe(f.flow);
});

test("the Flow registry and session bindings are never offered as Scratch entries", () => {
  const w = world();
  const f = finishedFlow(w);
  const flowsDir = dirname(f.folder);
  touchStoredFiles(flowsDir, Date.now() - 1000 * DAY);
  const r = ok(clean(w.at, Date.now(), 0, "--older-than", "1d"));
  expect(r.rows.filter((row: { kind: string }) => row.kind === "flow")).toEqual([]);
  const meta = flowMetadataPaths(w.at.home, f.flow);
  expect(meta.length).toBeGreaterThan(0);
  for (const p of meta) expect(existsSync(p)).toBe(true);
  expect(ok(run(["show"], w.at, "s-1")).flow.id).toBe(f.flow);
});

test("other Scratch keeps its newest-file retention, measured from --now", () => {
  const w = world();
  const entry = join(w.home, ".vstack", "tmp", "shop-aaaaaa", "to-tickets", "record");
  mkdirSync(dirname(entry), { recursive: true });
  writeFileSync(entry, "x");
  const now = Date.now();
  utimesSync(entry, new Date(now - 10 * DAY), new Date(now - 10 * DAY));
  expect(listed(clean(w.at, now, 0, "--older-than", "14d"))).not.toContain(entry);
  expect(listed(clean(w.at, now, 5, "--older-than", "14d"))).toContain(entry);
  const selected = snapshotFor(clean(w.at, now, 5, "--older-than", "14d"), entry);
  expect(ok(clean(w.at, now, 0, "--older-than", "14d", "--delete", selected)).skipped)
    .toMatchObject([{ path: entry, reason: "Not old enough to delete" }]);
  expect(ok(clean(w.at, now, 5, "--older-than", "14d", "--delete", selected)).deleted)
    .toMatchObject([{ path: entry, removed: [entry] }]);
  expect(existsSync(entry)).toBe(false);
});

const goneLabel = (folder: string) => `${basename(folder)} · project repository not found`;
const rowFor = (r: Run, path: string) => ok(r).rows.find((row: { path: string }) => row.path === path);

for (const [loss, lose] of [
  ["deleted", (project: string) => rmSync(project, { recursive: true, force: true })],
  ["moved", (project: string) => renameSync(project, `${project}-moved`)],
] as const) test(`an open Flow whose project repository was ${loss} is offered after the cleanup age and deletes`, () => {
  const w = world();
  const f = activeFlow(w);
  const written = Date.now();
  lose(w.project);
  const outside = { cwd: w.base, home: w.home };

  const due = clean(outside, written, 16);
  const row = rowFor(due, f.folder);
  expect(row).toMatchObject({ kind: "flow", label: goneLabel(f.folder), age_days: 16 });
  expect(row).not.toHaveProperty("closed");
  const result = ok(clean(outside, written, 16, "--delete", row.snapshot));
  expect(result).toMatchObject({ deleted: [{ path: f.folder, label: goneLabel(f.folder) }], skipped: [], partial: [] });
  expect(existsSync(f.folder)).toBe(false);
});

const statusAt = (home: string, folder: string, from: number, days: number) => {
  const [entry] = flowRetentionEntries(dirname(dirname(folder)), basename(folder));
  return flowStatus(entry!, { ompHome: join(home, ".omp"), root: join(home, ".vstack", "tmp"), now: from + days * DAY, ttl: 15 * DAY }).status;
};

test("an open Flow whose project repository is gone stays kept until the cleanup age", () => {
  const w = world();
  const f = activeFlow(w);
  const written = Date.now();
  rmSync(w.project, { recursive: true, force: true });
  const early = ok(clean({ cwd: w.base, home: w.home }, written, 5));
  expect(early).toMatchObject({ rows: [], kept: 1, withheld: [] });
  expect(statusAt(w.home, f.folder, written, 5)).toEqual({ state: "kept", reason: "Project repository not found" });
  expect(existsSync(f.folder)).toBe(true);
});

test("a project repository that cannot be read is not counted as gone", () => {
  const w = world();
  const locked = join(w.base, "locked");
  const project = join(locked, "project");
  mkdirSync(project, { recursive: true });
  git(project, "init", "-q", "-b", "main");
  git(project, "commit", "-q", "--allow-empty", "-m", "base");
  const f = activeFlow({ ...w, project, at: { cwd: project, home: w.home } });
  const written = Date.now();
  chmodSync(locked, 0);
  try {
    const r = ok(clean({ cwd: w.base, home: w.home }, written, 16));
    expect(r.rows.find((row: { path: string }) => row.path === f.folder)).toBeUndefined();
  } finally {
    chmodSync(locked, 0o755);
  }
  expect(existsSync(f.folder)).toBe(true);
});

const strip = ({ common: _common, time: _time, ...context }: any) => context;
const olderRecord = (registration: any) => ({ ...strip(registration), contexts: registration.contexts.map(strip) });

for (const older of [false, true]) test(`a removed linked worktree never makes an open Flow look gone${older ? " (older record)" : ""}`, () => {
  const w = world();
  const worktree = join(w.base, "worktree");
  git(w.project, "worktree", "add", "-q", "-b", "side", worktree);
  const f = activeFlow({ ...w, at: { cwd: worktree, home: w.home } });
  const written = Date.now();
  git(w.project, "worktree", "remove", worktree);
  if (older) editStoredObservation(w.home, f.flow, olderRecord);

  for (const days of [16, 500]) {
    const r = ok(clean(w.at, written, days));
    expect(r.rows).toEqual([]);
    expect(r).toMatchObject(older
      ? { kept: 0, withheld: [{ reason: "Flow project could not be identified", count: 1 }] }
      : { kept: 1, withheld: [] });
  }
  if (!older) expect(statusAt(w.home, f.folder, written, 500)).toEqual({ state: "kept", reason: "Open Flow" });
  expect(existsSync(f.folder)).toBe(true);
});

test("an older record without the common dir still finds a deleted project through its main checkout", () => {
  const w = world();
  const f = activeFlow(w);
  const written = Date.now();
  editStoredObservation(w.home, f.flow, olderRecord);
  rmSync(w.project, { recursive: true, force: true });
  const outside = { cwd: w.base, home: w.home };
  expect(ok(clean(outside, written, 5))).toMatchObject({ rows: [], kept: 1, withheld: [] });
  expect(rowFor(clean(outside, written, 16), f.folder)).toMatchObject({ label: goneLabel(f.folder), age_days: 16 });
});

test("an open Flow written outside any repo is never offered, even after its directory is removed", () => {
  const w = world();
  const loose = join(w.base, "loose");
  mkdirSync(loose);
  const f = activeFlow({ ...w, at: { cwd: loose, home: w.home } });
  const written = Date.now();
  expect(f.folder).toContain(join(".vstack", "tmp", "_global", "flow"));
  rmSync(loose, { recursive: true, force: true });
  expect(ok(clean(w.at, written, 500))).toMatchObject({ rows: [], kept: 1, withheld: [] });
  expect(existsSync(f.folder)).toBe(true);
});

test("a Flow without an observation record is judged by the other Flows of its project", () => {
  const w = world();
  const recorded = activeFlow(w);
  const bare = activeFlow(w, "s-2");
  const written = Date.now();
  editStoredObservation(w.home, bare.flow, () => undefined);
  rmSync(w.project, { recursive: true, force: true });
  const due = clean({ cwd: w.base, home: w.home }, written, 16);
  for (const f of [recorded, bare]) expect(rowFor(due, f.folder)).toMatchObject({ label: goneLabel(f.folder) });
});

test("a lone Flow without an observation record is withheld once its project is gone", () => {
  const w = world();
  const f = activeFlow(w);
  const written = Date.now();
  editStoredObservation(w.home, f.flow, () => undefined);
  rmSync(w.project, { recursive: true, force: true });
  expect(ok(clean({ cwd: w.base, home: w.home }, written, 16)))
    .toMatchObject({ rows: [], kept: 0, withheld: [{ reason: "Flow project could not be identified", count: 1 }] });
});

test("a gone-project Flow is skipped at delete when its repository is back or the Flow changed", () => {
  const w = world();
  const back = activeFlow(w);
  const revised = activeFlow(w, "s-2");
  const written = Date.now();
  rmSync(w.project, { recursive: true, force: true });
  const outside = { cwd: w.base, home: w.home };

  const listing = clean(outside, written, 16);
  const [first, second] = [back, revised].map(f => snapshotFor(listing, f.folder));
  editStoredFlow(w.home, revised.flow, state => { state.revision++; });
  expect(ok(clean(outside, written, 16, "--delete", second)))
    .toMatchObject({ deleted: [], partial: [], skipped: [{ path: revised.folder, reason: "Flow identity changed" }] });

  mkdirSync(join(w.project, ".git"), { recursive: true });
  expect(ok(clean(outside, written, 16, "--delete", first)))
    .toMatchObject({ deleted: [], partial: [], skipped: [{ path: back.folder, reason: "Open Flow" }] });
  for (const f of [back, revised]) expect(existsSync(f.folder)).toBe(true);
});
