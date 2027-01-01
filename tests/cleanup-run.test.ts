import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Subprocess } from "bun";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cleanupCheckouts } from "./support/cleanup-checkouts.ts";
import { writeExecutable } from "./support/executable.ts";
import { ENV as BASE_ENV, git } from "./support/fixture.ts";
import { FAKE_OMP, holdSessionLease, installFakeOmp, installFixtureLsof, stopSessionLeaseHolders } from "./support/session-lease-holder.ts";

const SKILLS = join(import.meta.dir, "..", "plugin", "skills");
const CLEANUP = join(SKILLS, "vstack-clean", "scripts", "cleanup-run.ts");
const CLEAN = join(SKILLS, "vstack-tmp", "scripts", "clean.ts");
const FAULT = join(import.meta.dir, "support", "cleanup-fault.ts");
const FAKE_OVNFS = join(import.meta.dir, "support", "fake-ovnfs.ts");
const DAY = 86_400_000;
const WITNESS = "019abcde-1234-7abc-8def-000000000001";
const OTHER = "019abcde-1234-7abc-8def-00000000000a";
const READY = [{ id: "vstack-clean", status: "ready", window: true, blocks: [{ id: "window" }] }];

type Row = {
  id: number; kind: string; state: string; ticked: boolean; automatic: boolean; name: string; project: string; path?: string; remains?: string;
  package?: number; advice?: string; advice_reason?: string; branch?: string; compared?: string; lost?: { paths: string[]; count: number };
  uncompared?: { path: string; files: number; bytes: number }[];
  age_seconds: number; size: number; reason?: string; freed?: number; failures?: { path: string; reason: string }[];
};
type View = {
  gone?: boolean; refused?: string; finished?: boolean; ended?: boolean; deleting?: boolean;
  investigation: { state: string; agents: number; unfinished: number };
  scans: Record<string, { state: string; done?: number; total?: number; error?: string }>;
  rows: Row[]; kept: { kind: string; state: string; reason: string; count: number; name?: string; word?: string; detail?: string }[];
};

const OVNFS = `'${process.execPath}' '${FAKE_OVNFS}'`;

let dir: string;
let home: string;
let scratch: string;
let env: Record<string, string>;
let ternLog: string;
let witness: Subprocess;
let other: Subprocess | undefined;
const children: Subprocess[] = [];

beforeEach(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "cleanup-run-test-")));
  home = join(dir, "home");
  scratch = join(home, ".vstack", "tmp");
  mkdirSync(scratch, { recursive: true });
  const bin = join(dir, "bin");
  installFakeOmp(bin);
  installFixtureLsof(bin, dir);
  // Without this stand-in a scan would reach the real ovnfs daemon of the user who runs the tests.
  mkdirSync(join(dir, "ovnfs"));
  writeExecutable(join(bin, "ovnfs"), "sh", `exec ${OVNFS} "$@"`);
  const archive = join(home, ".omp", "agent", "sessions", "project", `2026-12-01T00-00-00-000Z_${WITNESS}.jsonl`);
  mkdirSync(dirname(archive), { recursive: true });
  writeFileSync(archive, `${JSON.stringify({ type: "session", version: 3, id: WITNESS, cwd: dir })}\n`);
  ternLog = join(dir, "tern.log");
  writeFileSync(ternLog, "");
  writeExecutable(join(bin, "tern"), "sh", `echo "$*" >> '${ternLog}'
if [ "$1" = plugin ]; then printf '%s' "$FAKE_TERN_PLUGINS"; exit 0; fi
if [ -n "$FAKE_TERN_OPEN_FAILS" ]; then echo 'tern open: no window' >&2; exit 1; fi
printf '{"blocks":[]}'`);
  env = {
    ...BASE_ENV, PATH: `${bin}:${BASE_ENV.PATH}`, HOME: home, PI_SESSION_ID: WITNESS, TERN_PANE: "7",
    TERN_EXE: join(bin, "tern"), FAKE_TERN_PLUGINS: JSON.stringify({ plugins: READY }), FAKE_TERN_OPEN_FAILS: "",
    FAKE_OVNFS_ROOT: join(dir, "ovnfs"), FAKE_GIT: Bun.which("git")!,
  };
  witness = await holdSessionLease(WITNESS, { home });
});
afterEach(async () => {
  for (const child of children.splice(0)) child.kill();
  await stopSessionLeaseHolders(other ? [witness, other] : [witness]);
  other = undefined;
  rmSync(dir, { recursive: true, force: true });
});

/** One old to-tickets record: an ordinary row that needs no lease, named after its folder. */
function record(repo: string, name: string, bytes: number, days: number) {
  const path = join(scratch, repo, "to-tickets", name, "approved.json");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, "x".repeat(bytes));
  const time = new Date(Date.now() - days * DAY);
  utimesSync(path, time, time);
  return path;
}

/** The old Scratch of one omp session. Its listing asks omp for the session's lease. */
function sessionScratch(id: string) {
  const made = Bun.spawnSync([process.execPath, join(dirname(CLEAN), "path.ts"), "--scratch-dir", join(scratch, "shop-a1b2c3"), "--session-id", id, "verify"], { cwd: dir, env });
  const path = join(made.stdout.toString().trim(), "report.txt");
  writeFileSync(path, "old");
  const time = new Date(Date.now() - 30 * DAY);
  utimesSync(path, time, time);
}

async function start(args: string[] = [], extra: Record<string, string | undefined> = {}) {
  const child = Bun.spawn([process.execPath, CLEANUP, "start", ...args], { cwd: dir, env: { ...env, ...extra }, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, stdout, stderr, json: code === 0 ? JSON.parse(stdout) as { run: string; message: string; packages?: { package: number; checkouts: string[]; repos: string[] }[] } : undefined };
}

/** What the Cleanup window does: read one view per line and answer with commands. */
function follow(run: string, extra: Record<string, string | undefined> = {}) {
  const child = Bun.spawn([process.execPath, CLEANUP, "--home", home, "follow", run], {
    cwd: dir, env: { ...env, ...extra }, stdin: "pipe", stdout: "pipe", stderr: "inherit",
  });
  children.push(child);
  const lines: string[] = [];
  let wake = () => {};
  const ended = (async () => {
    let rest = "";
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) {
      const parts = (rest + decoder.decode(chunk, { stream: true })).split("\n");
      rest = parts.pop()!;
      lines.push(...parts);
      wake();
    }
  })();
  return {
    lines, exited: Promise.all([child.exited, ended]),
    send(command: object) {
      child.stdin.write(`${JSON.stringify(command)}\n`);
      child.stdin.flush();
    },
    async until(accept: (view: View) => boolean): Promise<View> {
      const deadline = Date.now() + 15_000;
      for (let at = 0; ;) {
        for (; at < lines.length; at++) {
          const view = JSON.parse(lines[at]!) as View;
          if (accept(view)) { lines.splice(0, at + 1); return view; }
        }
        if (Date.now() > deadline) throw new Error(`no matching view; last: ${lines.at(-1)}`);
        const next = Promise.withResolvers<void>();
        wake = next.resolve;
        await Promise.race([next.promise, Bun.sleep(250)]);
      }
    },
    close: () => child.stdin.end(),
  };
}
const listed = (view: View) => view.scans?.["old-file"]?.state === "done";
const row = (view: View, name: string) => view.rows.find(item => item.name === name)!;
const states = (view: View) => Object.fromEntries(view.rows.map(item => [item.name, [item.state, item.ticked]]));
/** The detached process of one job of a run. */
function jobPid(job: "scan" | "delete", run: string, kind = "") {
  const out = Bun.spawnSync(["ps", "-axww", "-o", "pid=,args="]).stdout.toString();
  return Number(out.split("\n").find(line => line.includes(CLEANUP) && line.includes(` ${job} ${run} ${kind}`))!.trim().split(" ")[0]);
}
const scanned = (view: View) => listed(view) && view.scans["checkout"]?.state === "done";
const settled = (view: View) => listed(view) && !view.deleting && view.rows.some(item => item.state !== "open");

test.skipIf(process.platform === "win32")("start opens the window beside its pane and offers old files unticked, without a delete proof", async () => {
  record("shop-a1b2c3", "small", 5, 20);
  record("shop-a1b2c3", "large", 50, 30);
  record("shop-a1b2c3", "fresh", 5, 1);
  const started = await start();
  expect(started.stderr).toBe("");
  expect(started.json!.message).toBe("2 old file rows wait for you in the window beside this.");
  expect(readFileSync(ternLog, "utf8").split("\n")).toEqual([
    "plugin list --json", `open --json ${home}/.vstack/clean-window/7/${started.json!.run}`, "",
  ]);

  const window = follow(started.json!.run);
  const view = await window.until(listed);
  expect(view.rows).toMatchObject([
    { kind: "old-file", state: "open", ticked: false, name: "large", project: "shop-a1b2c3", size: 50 },
    { kind: "old-file", state: "open", ticked: false, name: "small", project: "shop-a1b2c3", size: 5 },
  ]);
  expect(Math.floor(view.rows[0]!.age_seconds / 86_400)).toBe(30);
  expect(view.kept).toEqual([expect.objectContaining({ state: "kept", reason: "Not old enough to delete", count: 1 })]);

  const direct = Bun.spawnSync([process.execPath, CLEAN, "--home", home, "--witness", WITNESS, "--older-than", "0h"], { env });
  const offered = JSON.parse(direct.stdout.toString()).rows as { path: string }[];
  expect(offered.map(item => item.path).filter(path => !path.includes("/to-tickets/"))).toEqual([]);
  const proofs = JSON.parse(Bun.spawnSync([process.execPath, CLEAN, "--home", home, "--witness", WITNESS, "--older-than", "15d"], { env }).stdout.toString()).rows as { snapshot: string }[];
  expect(proofs).toHaveLength(2);
  for (const { snapshot } of proofs) expect(started.stdout + JSON.stringify(view)).not.toContain(snapshot);
});

test.skipIf(process.platform === "win32")("a session without a title is named by the start of its id", async () => {
  sessionScratch("019abcde-1234-7abc-8def-000000000002");
  const { json } = await start();
  expect((await follow(json!.run).until(listed)).rows).toMatchObject([{ name: "Session 019abcde", size: 3 }]);
});

test.each<[string, string[], Record<string, string | undefined>, RegExp]>([
  ["an invalid age", ["--age", "soon"], {}, /age must look like.*"soon"/],
  ["no Tern pane", [], { TERN_PANE: undefined }, /needs Tern/],
  ["no plugin", [], { FAKE_TERN_PLUGINS: '{"plugins":[]}' }, /plugin is not ready.*setup-vstack/],
  ["a plugin that failed to load", [], { FAKE_TERN_PLUGINS: JSON.stringify({ plugins: [{ ...READY[0], status: "error" }] }) }, /plugin is not ready/],
  ["a plugin without the window block", [], { FAKE_TERN_PLUGINS: JSON.stringify({ plugins: [{ ...READY[0], blocks: [] }] }) }, /plugin is not ready/],
  ["a window that does not open", [], { FAKE_TERN_OPEN_FAILS: "1" }, /could not open the cleanup window: tern open: no window/],
  ["no omp session", [], { PI_SESSION_ID: undefined }, /omp session/],
])("start with %s says why and scans nothing", async (_case, args, extra, reason) => {
  const old = record("shop-a1b2c3", "old", 5, 30);
  // The listing asks omp for leases, so a scan would leave this file.
  const asked = join(dir, "asked");
  writeExecutable(join(dir, "bin", "omp"), "sh", `touch '${asked}'; exit 1`);
  const result = await start(args, extra);
  expect(result.code).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).toMatch(reason);
  expect(result.stderr).toContain("Nothing was scanned and nothing was deleted.");
  expect(existsSync(asked)).toBe(false);
  expect(existsSync(old)).toBe(true);
});

test.skipIf(process.platform === "win32")("deletes only confirmed ticked rows with the conditions of the scan, whatever the window's environment holds", async () => {
  const gone = record("shop-a1b2c3", "gone", 40, 30);
  const changed = record("shop-a1b2c3", "changed", 30, 30);
  const stuck = record("shop-a1b2c3", "stuck", 20, 30);
  const left = record("shop-a1b2c3", "left", 10, 30);
  const { json } = await start(["--age", "20d"]);
  const window = follow(json!.run, {
    HOME: join(dir, "elsewhere"), PATH: "/usr/bin:/bin", PI_SESSION_ID: "019abcde-1234-7abc-8def-00000000000f",
    BUN_OPTIONS: `--preload=${FAULT}`, CLEAN_FAULT: "remove", CLEAN_FAULT_PATH: stuck,
  });
  const list = await window.until(listed);
  const ids = ["gone", "changed", "stuck"].map(name => row(list, name).id);
  window.send({ do: "delete", rows: ids });
  await window.until(view => /Nothing was deleted/.test(view.refused ?? ""));
  window.send({ do: "tick", rows: ids, on: true });
  const ticked = await window.until(view => view.rows?.filter(item => item.ticked).length === 3);
  expect(row(ticked, "left").ticked).toBe(false);
  window.send({ do: "delete", rows: [...ids, row(list, "left").id] });
  await window.until(view => /Nothing was deleted/.test(view.refused ?? ""));
  expect([gone, changed, stuck, left].every(path => existsSync(path))).toBe(true);

  writeFileSync(changed, "fresh work");
  window.send({ do: "delete", rows: ids });
  const done = await window.until(settled);
  expect(row(done, "gone")).toMatchObject({ state: "deleted", freed: 40 });
  expect(row(done, "changed")).toMatchObject({ state: "skipped", reason: "Not old enough to delete" });
  expect(row(done, "stuck")).toMatchObject({ state: "partial", failures: [{ reason: "Injected removal failure" }] });
  expect(row(done, "left")).toMatchObject({ state: "open", ticked: false });
  expect([gone, changed, stuck, left].map(path => existsSync(path))).toEqual([false, true, true, true]);

  window.send({ do: "tick", rows: [row(done, "changed").id], on: true });
  window.send({ do: "delete", rows: [row(done, "changed").id] });
  await window.until(view => /Nothing was deleted/.test(view.refused ?? ""));
  expect(readFileSync(changed, "utf8")).toBe("fresh work");
});

test.skipIf(process.platform === "win32")("saves each result before the next row starts, and a closed window does not stop the deletion", async () => {
  const first = record("shop-a1b2c3", "first", 40, 30);
  const second = record("shop-a1b2c3", "second", 30, 30);
  const release = join(dir, "release");
  const { json } = await start();
  const window = follow(json!.run, {
    BUN_OPTIONS: `--preload=${FAULT}`, CLEAN_FAULT: "pause-remove", CLEAN_FAULT_PATH: second, CLEAN_RELEASE: release,
  });
  const ids = (await window.until(listed)).rows.map(item => item.id);
  window.send({ do: "tick", rows: ids, on: true });
  window.send({ do: "delete", rows: ids });
  await window.until(view => row(view, "first")?.state === "deleted");
  window.close();
  await window.exited;

  const reopened = follow(json!.run);
  const paused = await reopened.until(view => row(view, "second")?.state === "deleting");
  expect(row(paused, "first").state).toBe("deleted");
  expect([existsSync(first), existsSync(second)]).toEqual([false, true]);
  writeFileSync(release, "");
  const done = await reopened.until(settled);
  expect(row(done, "second").state).toBe("deleted");
  expect(existsSync(second)).toBe(false);
});

test.skipIf(process.platform === "win32")("a cleaner that dies leaves an unknown result and keeps the next one ticked", async () => {
  const first = record("shop-a1b2c3", "first", 40, 30);
  const second = record("shop-a1b2c3", "second", 30, 30);
  const { json } = await start();
  const window = follow(json!.run, { BUN_OPTIONS: `--preload=${FAULT}`, CLEAN_FAULT: "interrupt", CLEAN_FAULT_PATH: first });
  const ids = (await window.until(listed)).rows.map(item => item.id);
  window.send({ do: "tick", rows: ids, on: true });
  window.send({ do: "delete", rows: ids });
  const done = await window.until(settled);
  expect(row(done, "first").state).toBe("unknown");
  expect(row(done, "first").reason).toBeTruthy();
  expect(row(done, "second")).toMatchObject({ state: "open", ticked: true });
  expect(existsSync(second)).toBe(true);
});

test.skipIf(process.platform === "win32")("a failed listing reaches the window with its error", async () => {
  rmSync(scratch, { recursive: true });
  writeFileSync(scratch, "not a folder");
  const { json } = await start();
  expect(json!.message).toMatch(/scan failed.*Nothing was deleted/);
  const view = await follow(json!.run).until(view => view.scans?.["old-file"]?.state === "failed");
  expect(view.scans["old-file"]!.error).toContain("is not a directory");
  expect(view.rows).toEqual([]);
});

test.skipIf(process.platform === "win32")("Finish ends the run, and only a new start offers a skipped row again", async () => {
  const old = record("shop-a1b2c3", "old", 40, 30);
  const first = await start();
  const window = follow(first.json!.run);
  const { id } = (await window.until(listed)).rows[0]!;
  window.send({ do: "tick", rows: [id], on: true });
  writeFileSync(old, "changed");
  window.send({ do: "delete", rows: [id] });
  await window.until(settled);
  window.send({ do: "finish" });
  await window.until(view => view.finished === true);
  await window.exited;

  const time = new Date(Date.now() - 30 * DAY);
  utimesSync(old, time, time);
  const second = await start();
  expect(second.json!.run).not.toBe(first.json!.run);
  const stale = follow(first.json!.run);
  await stale.until(view => view.gone === true);
  await stale.exited;
  const again = await follow(second.json!.run).until(listed);
  expect(again.rows).toMatchObject([{ name: "old", state: "open", ticked: false }]);
  expect(again.rows[0]!.id).not.toBe(id);
});

test.skipIf(process.platform === "win32")("Finish reaches the window whole when the list is longer than a pipe holds", async () => {
  for (let i = 0; i < 600; i++) record("shop-a1b2c3", `row-${i}`, 5, 30);
  const { json } = await start();
  // Tern reads the follow process through a pipe, and a busy window reads late.
  const late = Bun.spawn(["sh", "-c", `"$0" "$1" --home "$2" follow "$3" | (sleep 1; cat)`, process.execPath, CLEANUP, home, json!.run], {
    cwd: dir, env, stdin: "pipe", stdout: "pipe", stderr: "inherit",
  });
  children.push(late);
  late.stdin.write(`${JSON.stringify({ do: "finish" })}\n`);
  late.stdin.flush();
  const lines = (await new Response(late.stdout).text()).split("\n");
  expect(lines.pop()).toBe("");
  expect(JSON.parse(lines.at(-1)!)).toMatchObject({ finished: true });
});

test.skipIf(process.platform === "win32")("a second start from any live session shows the open run with its ticks and names its age", async () => {
  for (const [name, bytes] of [["one", 40], ["two", 30], ["three", 20]] as const) record("shop-a1b2c3", name, bytes, 30);
  const first = await start();
  const window = follow(first.json!.run);
  const list = await window.until(listed);
  window.send({ do: "tick", rows: list.rows.map(item => item.id), on: true });
  window.send({ do: "tick", rows: [row(list, "two").id], on: false });
  const left = await window.until(view => view.rows?.map(item => item.ticked).join() === "true,false,true");
  window.close();
  await window.exited;

  other = await holdSessionLease(OTHER, { home });
  const same = await start(["--age", "360h"]);
  expect(same.json!.run).toBe(first.json!.run);
  expect(same.json!.message).toBe("The open cleanup is back in the window beside this. 3 old file rows wait for you there.");
  const typed = await start(["--age", "20d"], { PI_SESSION_ID: OTHER, TERN_PANE: "9" });
  expect(typed.json).toEqual({
    run: first.json!.run,
    message: "The open cleanup is back in the window beside this. 3 old file rows wait for you there. It lists files of 15d or older, not 20d. Finish it to start with another age.",
  });
  expect(readFileSync(ternLog, "utf8")).toContain(`/clean-window/9/${first.json!.run}`);
  expect((await follow(first.json!.run).until(listed)).rows).toEqual(left.rows);
});

test.skipIf(process.platform === "win32")("two starts at the same moment give one run", async () => {
  record("shop-a1b2c3", "old", 40, 30);
  other = await holdSessionLease(OTHER, { home });
  const [one, two] = await Promise.all([start(), start([], { PI_SESSION_ID: OTHER })]);
  expect(one.json!.run).toBe(two.json!.run);
  expect((await follow(one.json!.run).until(listed)).rows).toHaveLength(1);
});

test.skipIf(process.platform === "win32")("the end of the omp session closes the list, and the next start from another session replaces it", async () => {
  record("shop-a1b2c3", "gone", 40, 30);
  const kept = record("shop-a1b2c3", "kept", 30, 30);
  const { json } = await start();
  const window = follow(json!.run, { PATH: "/usr/bin:/bin" });
  const list = await window.until(listed);
  const [gone, open] = ["gone", "kept"].map(name => row(list, name).id) as [number, number];
  window.send({ do: "tick", rows: [gone], on: true });
  window.send({ do: "delete", rows: [gone] });
  await window.until(settled);
  window.send({ do: "tick", rows: [open], on: true });
  await window.until(view => row(view, "kept")?.ticked);

  await stopSessionLeaseHolders([witness]);
  // The window has not noticed yet, so its confirm step is still open.
  window.send({ do: "delete", rows: [open] });
  const ended = await window.until(view => view.ended === true && !view.deleting);
  expect(row(ended, "gone")).toMatchObject({ state: "deleted", freed: 40 });
  window.send({ do: "tick", rows: [open], on: false });
  window.send({ do: "delete", rows: [open] });
  await window.until(view => /Nothing was deleted/.test(view.refused ?? ""));
  expect(row(ended, "kept")).toMatchObject({ state: "open", ticked: true });
  expect(existsSync(kept)).toBe(true);

  // omp can resume the session under its id, as Tern makes it do after a crash. The list is the same one.
  witness = await holdSessionLease(WITNESS, { home });
  await window.until(view => view.ended === false && row(view, "kept").ticked);
  await stopSessionLeaseHolders([witness]);
  await window.until(view => view.ended === true);

  other = await holdSessionLease(OTHER, { home });
  const next = await start(["--age", "20d"], { PI_SESSION_ID: OTHER });
  expect(next.json!.run).not.toBe(json!.run);
  await window.until(view => view.gone === true);
  expect(states(await follow(next.json!.run).until(listed))).toEqual({ kept: ["open", false] });
}, 15_000);

test.skipIf(process.platform === "win32")("a deletion stops after the row in progress when the omp session ends", async () => {
  const first = record("shop-a1b2c3", "first", 40, 30);
  const second = record("shop-a1b2c3", "second", 30, 30);
  const release = join(dir, "release");
  const { json } = await start();
  const window = follow(json!.run, { BUN_OPTIONS: `--preload=${FAULT}`, CLEAN_FAULT: "pause-remove", CLEAN_FAULT_PATH: first, CLEAN_RELEASE: release });
  const ids = (await window.until(listed)).rows.map(item => item.id);
  window.send({ do: "tick", rows: ids, on: true });
  window.send({ do: "delete", rows: ids });
  await window.until(view => row(view, "first")?.state === "deleting");
  await stopSessionLeaseHolders([witness]);
  writeFileSync(release, "");
  const done = await window.until(view => view.ended === true && !view.deleting);
  expect(row(done, "first").state).toBe("deleted");
  expect(row(done, "second").state).toBe("open");
  expect([existsSync(first), existsSync(second)]).toEqual([false, true]);
});

test.skipIf(process.platform === "win32")("an omp that cannot answer leaves the list open and deletes nothing", async () => {
  const old = record("shop-a1b2c3", "old", 40, 30);
  const { json } = await start();
  const window = follow(json!.run, { FAKE_OMP_LEASE_FAIL: "1" });
  const { id } = (await window.until(listed)).rows[0]!;
  window.send({ do: "tick", rows: [id], on: true });
  window.send({ do: "delete", rows: [id] });
  const done = await window.until(settled);
  expect(done.ended).toBe(false);
  expect(row(done, "old")).toMatchObject({ state: "failed", reason: expect.stringContaining("lease state unreadable") });
  expect(existsSync(old)).toBe(true);
});

test.skipIf(process.platform === "win32")("a killed deletion leaves an unknown result, and only a new run offers that row again", async () => {
  const names = ["first", "second", "third"];
  const paths = names.map((name, i) => record("shop-a1b2c3", name, 40 - i, 30)) as [string, string, string];
  const release = join(dir, "release");
  const { json } = await start();
  const window = follow(json!.run, { BUN_OPTIONS: `--preload=${FAULT}`, CLEAN_FAULT: "pause-remove", CLEAN_FAULT_PATH: paths[1], CLEAN_RELEASE: release });
  const ids = (await window.until(listed)).rows.map(item => item.id);
  window.send({ do: "tick", rows: ids, on: true });
  window.send({ do: "delete", rows: ids });
  await window.until(view => row(view, "second")?.state === "deleting");
  window.close();
  await window.exited;
  process.kill(jobPid("delete", json!.run), "SIGKILL");

  const reopened = follow(json!.run);
  const done = await reopened.until(view => listed(view) && !view.deleting);
  expect(states(done)).toEqual({ first: ["deleted", false], second: ["unknown", false], third: ["open", true] });
  expect(row(done, "second").reason).toBeTruthy();
  reopened.send({ do: "tick", rows: [ids[1]], on: true });
  reopened.send({ do: "delete", rows: [ids[1]] });
  await reopened.until(view => /Nothing was deleted/.test(view.refused ?? ""));
  expect(paths.map(path => existsSync(path))).toEqual([false, true, true]);

  reopened.send({ do: "finish" });
  await reopened.exited;
  const again = await start();
  expect(states(await follow(again.json!.run).until(listed))).toEqual({ second: ["open", false], third: ["open", false] });
  writeFileSync(release, "");
});

test.skipIf(process.platform === "win32")("a killed scan fails in the window, and Finish closes the run", async () => {
  sessionScratch(OTHER);
  writeExecutable(join(dir, "bin", "omp"), "sh", "exec sleep 20");
  const starting = Bun.spawn([process.execPath, CLEANUP, "start"], { cwd: dir, env, stdout: "ignore", stderr: "ignore" });
  let run: string | undefined;
  while (!(run = /clean-window\/7\/(\w+)/.exec(readFileSync(ternLog, "utf8"))?.[1])) await Bun.sleep(20);
  const window = follow(run);
  await window.until(view => view.scans?.["old-file"]?.state === "running");
  await Bun.sleep(300);
  starting.kill("SIGKILL");
  await starting.exited;
  for (const kind of ["old-file", "checkout"]) process.kill(jobPid("scan", run, kind), "SIGKILL");
  await window.until(view => ["old-file", "checkout"].every(kind => view.scans?.[kind]?.state === "failed"));
  window.send({ do: "finish" });
  await window.until(view => view.finished === true);
});

/** The checkouts of the shared fixture, in the base that omp uses without a setting. */
function checkouts() {
  const made = cleanupCheckouts({
    dir, base: join(home, ".omp", "wt"), bin: join(dir, "bin"), ovnfs: OVNFS,
    open(source, name) {
      const done = Bun.spawnSync([process.execPath, FAKE_OVNFS, "--json", "new", source, "--name", name], { cwd: dir, env, stdout: "pipe", stderr: "pipe" });
      if (done.exitCode !== 0) throw new Error(done.stderr.toString());
      return JSON.parse(done.stdout.toString()).checkout.path as string;
    },
  });
  stops.push(made.stop);
  return made;
}
const stops: (() => Promise<void>)[] = [];
afterEach(async () => { for (const stop of stops.splice(0)) await stop(); });
const checkout = (view: View, path: string) => view.rows.find(item => item.path === path)!;

test.skipIf(process.platform === "win32")("vanished, replaced and uninspectable checkouts never reach investigators or the deletion list", async () => {
  const made = checkouts();
  const gone = made.addLeftover("vanished"), replaced = made.addLeftover("replaced"), broken = made.addLeftover("uninspectable");
  const bin = join(dir, "bin"), real = Bun.which("git")!;
  renameSync(join(bin, "git"), join(bin, "scan-git"));
  writeExecutable(join(bin, "git"), "sh", `set -e
if [ "$PWD" = '${made.leftover[0]}' ] && [ "$1" = status ] && [ -d '${gone}' ]; then
  '${real}' -C '${made.repo}' worktree move '${gone}' '${join(dir, "moved")}'
  '${real}' -C '${made.repo}' worktree move '${replaced}' '${join(dir, "original")}'
  '${real}' -C '${made.repo}' worktree add -q -b replacement '${replaced}'
  echo replacement > '${replaced}/draft-1.txt'
  rm '${broken}/.git'
fi
exec '${join(bin, "scan-git")}' "$@"`);
  const { json } = await start();
  expect(json!.packages!.flatMap(p => p.checkouts).sort()).toEqual(["half-done", "only-notes"]);
  const view = await follow(json!.run).until(scanned);
  for (const path of [gone, replaced, broken]) expect(checkout(view, path)).toBeUndefined();
  expect(view.kept).toContainEqual(expect.objectContaining({ reason: "Another checkout took its place", count: 1 }));
  expect(view.kept).toContainEqual(expect.objectContaining({ reason: "Could not be inspected", count: 1 }));
  expect(readFileSync(join(dir, "moved", "draft-1.txt"), "utf8")).toBe("draft\n");
  expect(readFileSync(join(replaced, "draft-1.txt"), "utf8")).toBe("replacement\n");
  expect(readFileSync(join(broken, "draft-1.txt"), "utf8")).toBe("draft\n");
}, 60_000);

test.skipIf(process.platform === "win32")("deletes only proven safe checkouts, checks the removals, and says why the others stay", async () => {
  const made = checkouts();
  record("shop-a1b2c3", "old", 5, 30);
  const started = await start();
  expect(started.stderr).toBe("");
  expect(started.json!.message).toBe("2 checkouts with leftover work need 2 agents.");
  expect(started.json!.packages).toEqual([
    { package: 1, checkouts: ["half-done"], repos: ["shop"] }, { package: 2, checkouts: ["only-notes"], repos: ["shop"] },
  ]);

  const window = follow(started.json!.run);
  const view = await window.until(scanned);
  for (const path of [...Object.values(made.safe), made.landed]) expect(checkout(view, path)).toMatchObject({ state: "deleted", automatic: true });
  expect(checkout(view, made.lateEdit)).toMatchObject({ state: "skipped", name: "late-edit", reason: "It changed after the scan" });
  expect(checkout(view, made.cameBack)).toMatchObject({ state: "unknown", reason: "It is still listed as a checkout" });
  expect(made.missing([made.safe.worktree, made.safe.ovnfs, made.lateEdit, made.landed])).toEqual([...Object.values(made.safe), made.landed]);
  expect(readFileSync(join(made.lateEdit, "late.txt"), "utf8")).toBe("edit\n");
  expect(made.missing(made.protected)).toEqual([]);
  expect(git(made.repo, "branch", "--list", "feat/review-fix").trim()).toBe("feat/review-fix");

  expect(view.rows.filter(item => item.state === "unchecked")).toMatchObject([
    {
      kind: "checkout", name: "half-done", project: "shop", ticked: false, remains: "1 changed, 1 new", branch: "feat/half-done",
      compared: `main at ${git(made.origin, "rev-parse", "main").slice(0, 7)}`, lost: { paths: ["README.md", "new.txt"], count: 2 },
    },
    { kind: "checkout", name: "only-notes", project: "shop", ticked: false, remains: "2 new files" },
  ]);
  const kept = (state: string) => view.kept.filter(group => group.state === state);
  expect(kept("unique")).toMatchObject([
    { name: "impl-516", word: "3 branches", reason: "feat/diagram-drawer and 2 more", detail: "feat/diagram-drawer, feat/shared-state, feat/zoom" },
    { name: "tame-alpaca", word: "1 branch", reason: "fix/stream-retry" },
    { name: "no-branch", word: "No branch", reason: "Commits without a branch" },
  ]);
  expect(kept("in-use")).toMatchObject([
    { name: "build-api", word: "omp task", reason: "Task BuildApi is running" },
    { name: "landing-page", word: "Open pane", reason: "A shell is open in it" },
    { name: "dev-server", word: "Process", reason: "sleep runs in it" },
  ]);
  expect(kept("withheld")).toMatchObject([
    { reason: "Record without a checkout", count: 3 },
    { reason: "Named or verifier checkout", count: 1 },
    { reason: "Other checkouts are based on it", count: 1 },
  ]);
  const evidence = started.json!.packages!.map(item => run("package", started.json!.run, String(item.package)).stdout).join("");
  expect(evidence).toContain("README.md differs from the remote default");
  expect(started.stdout + JSON.stringify(view) + evidence).not.toMatch(/v1:(discovery|targeted):/);

  const unchecked = view.rows.filter(item => item.state === "unchecked").map(item => item.id);
  window.send({ do: "tick", rows: unchecked, on: true });
  window.send({ do: "delete", rows: unchecked });
  await window.until(later => /Nothing was deleted/.test(later.refused ?? ""));
  expect(made.missing([...made.leftover])).toEqual([]);
}, 60_000);

test.skipIf(process.platform === "win32")("old files can go while the checkout scan runs, and a closed window stops neither that scan nor the safe deletions", async () => {
  const made = checkouts();
  const old = record("shop-a1b2c3", "old", 5, 30);
  writeFileSync(made.hold, "");
  const starting = start();
  let run: string | undefined;
  while (!run) {
    run = /clean-window\/7\/(\w+)/.exec(readFileSync(ternLog, "utf8"))?.[1];
    await Bun.sleep(20);
  }
  const window = follow(run);
  const early = await window.until(listed);
  expect(early.scans["checkout"]!.state).toBe("running");
  const { id } = row(early, "old");
  window.send({ do: "tick", rows: [id], on: true });
  window.send({ do: "delete", rows: [id] });
  const done = await window.until(settled);
  expect(done.scans["checkout"]!.state).toBe("running");
  expect(row(done, "old").state).toBe("deleted");
  expect(existsSync(old)).toBe(false);
  window.send({ do: "finish" });
  await window.until(view => /Finish waits/.test(view.refused ?? ""));
  expect(made.missing(Object.values(made.safe))).toEqual([]);

  window.close();
  await window.exited;
  rmSync(made.hold);
  expect((await starting).json!.message).toContain("need 2 agents");
  expect(made.missing([...Object.values(made.safe), ...made.protected])).toEqual(Object.values(made.safe));
}, 60_000);

test.skipIf(process.platform === "win32")("a failed checkout scan shows its error, deletes nothing, and leaves the old files to the user", async () => {
  const made = checkouts();
  const old = record("shop-a1b2c3", "old", 5, 30);
  const { json } = await start([], { VSTACK_CLEAN_WT_READER_WIDTH: "0" });
  expect(json!.message).toBe("The checkout scan failed. The window beside this shows why. 1 old file row waits for you in the window beside this. Nothing was deleted.");
  const window = follow(json!.run);
  const view = await window.until(listed);
  expect(view.scans["checkout"]).toMatchObject({ state: "failed", error: expect.stringContaining("VSTACK_CLEAN_WT_READER_WIDTH") });
  expect(made.missing([...Object.values(made.safe), ...made.protected])).toEqual([]);
  window.send({ do: "tick", rows: [row(view, "old").id], on: true });
  window.send({ do: "delete", rows: [row(view, "old").id] });
  await window.until(settled);
  expect(existsSync(old)).toBe(false);
}, 60_000);

test.skipIf(process.platform === "win32")("a deletion uses the omp and ovnfs directories of the scan, not those of the window", async () => {
  sessionScratch("019abcde-1234-7abc-8def-000000000002");
  const log = join(dir, "omp.log");
  writeExecutable(join(dir, "bin", "omp"), "sh", `[ "$1" != session ] || echo "$OMP_WORKTREE_DIR|$PI_CODING_AGENT_DIR|$OVNFS_STATE|\${OVNFS_MOUNT-unset}|$PI_SESSION_ID" >> '${log}'
exec '${process.execPath}' '${FAKE_OMP}' "$@"`);
  const agent = join(home, ".omp", "agent"), base = join(dir, "wt"), state = join(dir, "state");
  const { json } = await start([], { OMP_WORKTREE_DIR: base, PI_CODING_AGENT_DIR: agent, OVNFS_STATE: state });
  const scan = readFileSync(log, "utf8").trim().split("\n");
  writeFileSync(log, "");
  const window = follow(json!.run, {
    OMP_WORKTREE_DIR: "/elsewhere/wt", PI_CODING_AGENT_DIR: "/elsewhere/agent", OVNFS_STATE: "/elsewhere/state", OVNFS_MOUNT: "/elsewhere/mount", PI_SESSION_ID: "other",
  });
  const { id } = (await window.until(listed)).rows[0]!;
  window.send({ do: "tick", rows: [id], on: true });
  window.send({ do: "delete", rows: [id] });
  await window.until(settled);
  const expected = [`${base}|${agent}|${state}|unset|${WITNESS}`];
  expect([...new Set(scan)]).toEqual(expected);
  expect([...new Set(readFileSync(log, "utf8").trim().split("\n"))]).toEqual(expected);
});

/** Runs a command of the module that ends at once. */
function run(...args: string[]) {
  const done = Bun.spawnSync([process.execPath, CLEANUP, "--home", home, ...args], { cwd: dir, env, stdout: "pipe", stderr: "pipe" });
  return { code: done.exitCode, stdout: done.stdout.toString(), stderr: done.stderr.toString() };
}
const judged = (action: string, reason = `${action} it`) => ({
  repository: "shop", verdict: "One draft remains.", contents: [{ category: "source", detail: "draft.txt" }],
  integration: { gap: "draft.txt is not on main" }, classification: "unique unfinished work", risk: "The draft is lost.", recommendation: { action, reason },
});
/** What an investigator does with its finding. It runs beside other investigators, so it does not block. */
async function submit(id: string, row: number, finding: unknown) {
  const child = Bun.spawn([process.execPath, CLEANUP, "--home", home, "finding", id, String(row)], {
    cwd: dir, env, stdin: new Blob([typeof finding === "string" ? finding : JSON.stringify(finding)]), stdout: "ignore", stderr: "pipe",
  });
  const [stderr, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
  return { code, stderr };
}
/** Runs `script` in front of the first lookup of a remote, which is between the scan and the comparison. */
function beforeComparison(script: string) {
  const bin = join(dir, "bin"), once = join(dir, "compared");
  renameSync(join(bin, "git"), join(bin, "scan-git"));
  writeExecutable(join(bin, "git"), "sh", `case " $* " in *" ls-remote "*) if [ ! -e '${once}' ]; then touch '${once}'; ${script}; fi;; esac
exec '${join(bin, "scan-git")}' "$@"`);
}
const byName = (view: View, ...names: string[]) => names.map(name => row(view, name).id);

test.skipIf(process.platform === "win32")("leftover checkouts go to at most 5 agents in even packages that keep a repo together", async () => {
  const made = checkouts();
  for (let n = 1; n <= 8; n++) made.addLeftover(`shop-${n}`);
  for (const name of ["tool-1", "tool-2"]) made.addLeftover(name, { source: made.tools });
  const { json } = await start();
  const sizes = json!.packages!.map(item => item.checkouts.length);
  expect(sizes).toEqual([3, 3, 2, 2, 2]);
  expect(json!.packages!.flatMap(item => item.checkouts).sort()).toEqual([
    "half-done", "only-notes", ...Array.from({ length: 8 }, (_, n) => `shop-${n + 1}`), "tool-1", "tool-2",
  ]);
  expect(json!.packages!.filter(item => item.repos.includes("tools"))).toEqual([expect.objectContaining({ checkouts: ["tool-1", "tool-2"] })]);
}, 60_000);

test.skipIf(process.platform === "win32")("twelve checkouts of one repo go to 5 agents, and a second start hands out nothing", async () => {
  const made = checkouts();
  for (let n = 1; n <= 10; n++) made.addLeftover(`shop-${n}`);
  const { json } = await start();
  expect(json!.packages!.map(item => item.checkouts.length)).toEqual([3, 3, 2, 2, 2]);
  const again = await start();
  expect(again.json).toEqual({ run: json!.run, message: "The open cleanup is back in the window beside this. 5 agents are still looking at 12 checkouts. 3 proven safe checkouts were deleted. 2 proven safe checkouts have another result, which the window shows." });
}, 60_000);

test.skipIf(process.platform === "win32")("findings that arrive together tick the rows by their advice, and no later finding changes a tick of the user", async () => {
  const made = checkouts();
  for (const name of ["old-one", "old-two", "slow"]) made.addLeftover(name);
  const { json } = await start();
  const id = json!.run, window = follow(id);
  const [keep, first, one, two, slow] = byName(await window.until(scanned), "half-done", "only-notes", "old-one", "old-two", "slow") as [number, number, number, number, number];
  expect((await submit(id, first, judged("remove"))).code).toBe(0);
  await window.until(view => row(view, "only-notes").ticked);
  window.send({ do: "tick", rows: [first], on: false });
  await window.until(view => !row(view, "only-notes").ticked);
  window.close();
  await window.exited;

  // The window is closed, and the agents go on.
  const accepted = await Promise.all([submit(id, keep, judged("keep", "Not on main.")), submit(id, one, judged("remove")), submit(id, two, judged("remove"))]);
  for (const result of accepted) expect(result).toEqual({ code: 0, stderr: "" });
  const reopened = follow(id);
  const view = await reopened.until(scanned);
  const listedNow = view.rows.filter(item => ["open", "unchecked"].includes(item.state));
  expect(listedNow.map(item => item.advice)).toEqual(["remove", "remove", "remove", "keep", undefined]);
  expect(Object.fromEntries(listedNow.map(item => [item.name, [item.state, item.ticked]]))).toEqual({
    "only-notes": ["open", false], "old-one": ["open", true], "old-two": ["open", true], "half-done": ["open", false], slow: ["unchecked", false],
  });
  expect(row(view, "half-done").advice_reason).toBe("Not on main.");
  expect(view.investigation).toEqual({ state: "open", agents: 5, unfinished: 1 });
  expect((await submit(id, first, judged("keep"))).stderr).toContain("already has a finding");

  // The agent of `slow` failed. Its row can neither be ticked nor deleted, and the others still can.
  expect(JSON.parse(run("close", id).stdout).message).toStartWith("4 checkouts wait for you in the window beside this. 1 agent stopped early, so 1 checkout stays.");
  await reopened.until(later => later.investigation.state === "closed");
  expect((await submit(id, slow, judged("remove"))).stderr).toContain("the investigation is closed");
  reopened.send({ do: "tick", rows: [slow, one], on: true });
  reopened.send({ do: "delete", rows: [slow] });
  await reopened.until(later => /Nothing was deleted/.test(later.refused ?? ""));
  reopened.send({ do: "delete", rows: [one] });
  const done = await reopened.until(later => row(later, "old-one")?.state === "deleted");
  expect(row(done, "slow")).toMatchObject({ state: "unchecked", ticked: false });
}, 60_000);

test.skipIf(process.platform === "win32")("an incomplete finding is refused with its reason, and the row stays without a tick box", async () => {
  checkouts();
  const { json } = await start();
  const window = follow(json!.run);
  const [id] = byName(await window.until(scanned), "half-done") as [number];
  const good = judged("remove");
  for (const [finding, reason] of [
    ["not json", /refused/], [[], /must be an object/],
    ...["repository", "verdict", "classification", "risk"].flatMap(field => [
      [{ ...good, [field]: undefined }, new RegExp(field)], [{ ...good, [field]: " " }, new RegExp(field)],
    ] as const),
    [{ ...good, repository: "a\nb" }, /repository must be one line/], [{ ...good, verdict: "a\u2028b" }, /verdict must be one line/],
    [{ ...good, contents: [] }, /contents/], [{ ...good, contents: [{ category: "unclassified", detail: "x" }] }, /category/],
    [{ ...good, contents: [{ category: "source", detail: "" }] }, /detail/],
    [{ ...good, integration: {} }, /exactly one/], [{ ...good, integration: { evidence: "merged", gap: "not checked" } }, /exactly one/],
    [{ ...good, integration: { gap: " " } }, /gap/], [{ ...good, integration: undefined }, /integration/],
    [{ ...good, recommendation: undefined }, /recommendation/], [{ ...good, recommendation: { action: "delete", reason: "x" } }, /keep or remove/],
    [{ ...good, recommendation: { action: "remove", reason: "" } }, /reason/],
  ] as [unknown, RegExp][]) {
    const result = await submit(json!.run, id, finding);
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(reason);
  }
  expect((await submit(json!.run, 9_999, good)).stderr).toContain("in no package");
  window.send({ do: "tick", rows: [id], on: true });
  window.send({ do: "delete", rows: [id] });
  await window.until(view => /Nothing was deleted/.test(view.refused ?? ""));
  expect(row(await follow(json!.run).until(scanned), "half-done")).toMatchObject({ state: "unchecked", ticked: false });
}, 60_000);

test.skipIf(process.platform === "win32")("a checkout that got a user or its own commits before the comparison goes to no agent", async () => {
  const made = checkouts();
  const real = Bun.which("git")!;
  beforeComparison(`(cd '${made.leftover[0]}' && exec sleep 3600 >/dev/null 2>&1) & echo $! > '${join(dir, "user")}'
    '${real}' -C '${made.leftover[1]}' add . && '${real}' -C '${made.leftover[1]}' checkout -q --detach && '${real}' -C '${made.leftover[1]}' commit -q -m only-here`);
  try {
    const { json } = await start();
    expect(json!.packages).toBeUndefined();
    const view = await follow(json!.run).until(scanned);
    expect(view.rows.filter(item => item.state === "unchecked")).toEqual([]);
    expect(view.kept).toContainEqual(expect.objectContaining({ state: "in-use", name: "half-done", reason: "sleep runs in it" }));
    expect(view.kept).toContainEqual(expect.objectContaining({ state: "unique", name: "only-notes" }));
    expect(made.missing([...made.leftover])).toEqual([]);
  } finally {
    Bun.spawnSync(["pkill", "-P", readFileSync(join(dir, "user"), "utf8").trim()]);
    try { process.kill(Number(readFileSync(join(dir, "user"), "utf8"))); } catch {}
  }
}, 60_000);

/** Starts a cleanup with a finding for each of the names, and returns their rows. */
async function judgedRun(names: string[], extra: Record<string, string> = {}, windowEnv: Record<string, string | undefined> = {}) {
  const { json } = await start([], extra);
  const window = follow(json!.run, windowEnv);
  const ids = byName(await window.until(scanned), ...names);
  for (const id of ids) expect((await submit(json!.run, id, judged("remove"))).code).toBe(0);
  run("close", json!.run);
  await window.until(view => names.every(name => row(view, name).ticked));
  return { id: json!.run, window, ids };
}

test.skipIf(process.platform === "win32")("confirmed checkouts and old files go together from a window with another environment, and a changed checkout is skipped", async () => {
  const made = checkouts();
  const paths = Object.fromEntries(["gone", "edited", "used"].map(name => [name, made.addLeftover(name)])) as Record<string, string>;
  const old = record("shop-a1b2c3", "old", 5, 30);
  // Only the scan's Git configuration resolves this remote.
  git(made.repo, "remote", "set-url", "origin", "fixture:shop.git");
  const config = join(dir, "gitconfig");
  writeFileSync(config, `[url "${dir}/"]\n\tinsteadOf = fixture:\n`);
  const { id, window, ids } = await judgedRun(["gone", "edited", "used"], { GIT_CONFIG_GLOBAL: config }, {
    HOME: join(dir, "elsewhere"), PATH: "/usr/bin:/bin", PI_SESSION_ID: "other", OMP_WORKTREE_DIR: "/elsewhere/wt", OVNFS_STATE: "/elsewhere/state", GIT_CONFIG_GLOBAL: "/dev/null",
  });
  writeFileSync(join(paths.edited!, "draft-1.txt"), "more\n");
  const user = Bun.spawn(["sleep", "3600"], { cwd: paths.used! });
  const { id: oldId } = row(await follow(id).until(scanned), "old");
  window.send({ do: "tick", rows: [oldId], on: true });
  window.send({ do: "delete", rows: [...ids, oldId] });
  const done = await window.until(view => row(view, "old")?.state === "deleted" && !view.deleting);
  user.kill();
  await user.exited;
  expect(row(done, "gone")).toMatchObject({ state: "deleted", automatic: false });
  expect(row(done, "edited")).toMatchObject({ state: "skipped", reason: "It or its repo's default branch changed since the agent looked" });
  expect(row(done, "used")).toMatchObject({ state: "skipped", reason: expect.stringContaining("in use now") });
  expect(made.missing(Object.values(paths))).toEqual([paths.gone!]);
  expect(existsSync(old)).toBe(false);
  expect(git(made.repo, "branch", "--list", "feat/gone").trim()).toBe("feat/gone");
}, 60_000);

test.skipIf(process.platform === "win32")("a push to the default branch of the source repo skips a confirmed checkout", async () => {
  const made = checkouts();
  const { window, ids } = await judgedRun(["half-done"]);
  made.push("later.txt");
  window.send({ do: "delete", rows: ids });
  const done = await window.until(view => row(view, "half-done").state === "skipped");
  expect(row(done, "half-done").reason).toContain("default branch changed");
  expect(made.missing([made.leftover[0]])).toEqual([]);
}, 60_000);

test.skipIf(process.platform === "win32")("a killed deletion of confirmed checkouts leaves an unknown result, and the rest need a new confirm", async () => {
  const made = checkouts();
  const paths = ["one", "two", "three"].map(name => made.addLeftover(name)) as [string, string, string];
  const { id, window, ids } = await judgedRun(["one", "two", "three"]);
  const release = join(dir, "release");
  beforeWorktreeRemoval(`if [ "$n" = 1 ]; then until [ -e '${release}' ] || [ ! -d '${dir}' ]; do sleep 0.05; done; exit 1; fi`);
  window.send({ do: "delete", rows: ids });
  while (!existsSync(join(dir, "removals"))) await Bun.sleep(20);
  process.kill(jobPid("delete", id), "SIGKILL");
  const done = await window.until(view => row(view, "one")?.state === "unknown");
  writeFileSync(release, "");
  expect(["two", "three"].map(name => row(done, name))).toMatchObject([{ state: "open", ticked: true }, { state: "open", ticked: true }]);
  window.send({ do: "delete", rows: [ids[1]] });
  await window.until(view => row(view, "two").state === "deleted");
  expect(made.missing(paths)).toEqual([paths[1]]);
}, 60_000);

test.skipIf(process.platform === "win32")("the end of the omp session closes the investigation, and no checkout can be ticked, judged, or deleted", async () => {
  const made = checkouts();
  const { json } = await start();
  const window = follow(json!.run);
  const [half, notes] = byName(await window.until(scanned), "half-done", "only-notes") as [number, number];
  expect((await submit(json!.run, half, judged("remove"))).code).toBe(0);
  await stopSessionLeaseHolders([witness]);
  const ended = await window.until(view => view.ended === true);
  expect(ended.investigation.state).toBe("closed");
  expect((await submit(json!.run, notes, judged("remove"))).stderr).toContain("the investigation is closed");
  window.send({ do: "tick", rows: [half], on: false });
  window.send({ do: "delete", rows: [half] });
  await window.until(view => /Nothing was deleted/.test(view.refused ?? ""));
  expect(row(await follow(json!.run).until(scanned), "half-done")).toMatchObject({ state: "open", ticked: true });
  expect(made.missing([...made.leftover])).toEqual([]);
}, 60_000);

/** Runs `script` in front of each removal of a linked worktree. `$n` counts them. */
function beforeWorktreeRemoval(script: string) {
  const bin = join(dir, "bin"), counter = join(dir, "removals");
  renameSync(join(bin, "git"), join(bin, "fixture-git"));
  writeExecutable(join(bin, "git"), "sh", `case " $* " in *" worktree remove "*) echo >> '${counter}'; n=$(wc -l < '${counter}' | tr -d ' '); ${script};; esac
exec '${join(bin, "fixture-git")}' "$@"`);
}
const STOPPED = "The cleanup stopped before it reached this one";

test.skipIf(process.platform === "win32")("the end of the omp session stops the deletion of safe checkouts after the row in progress", async () => {
  const made = checkouts();
  beforeWorktreeRemoval(`[ "$n" != 1 ] || kill ${witness.pid}`);
  const { json } = await start();
  const view = await follow(json!.run).until(later => scanned(later) && later.ended === true);
  const safe = view.rows.filter(item => item.automatic);
  const skipped = safe.filter(item => item.state === "skipped");
  expect(safe).toHaveLength(4);
  expect(readFileSync(join(dir, "removals"), "utf8")).toBe("\n");
  expect(skipped.length).toBeGreaterThan(0);
  expect(skipped.map(item => item.reason)).toEqual(skipped.map(() => STOPPED));
  expect(made.missing(skipped.map(item => item.path!))).toEqual([]);
  expect(made.missing(made.protected)).toEqual([]);
}, 60_000);

test.skipIf(process.platform === "win32")("a killed deletion of safe checkouts leaves unknown results for the started rows and repeats nothing", async () => {
  const made = checkouts();
  const release = join(dir, "release");
  beforeWorktreeRemoval(`if [ "$n" = 2 ]; then until [ -e '${release}' ] || [ ! -d '${dir}' ]; do sleep 0.05; done; exit 1; fi`);
  const starting = start();
  let run: string | undefined;
  while (!(run = /clean-window\/7\/(\w+)/.exec(readFileSync(ternLog, "utf8"))?.[1])) await Bun.sleep(20);
  const window = follow(run);
  while (!existsSync(join(dir, "removals")) || readFileSync(join(dir, "removals"), "utf8").length < 2) await Bun.sleep(20);
  const busy = await window.until(view => view.rows?.some(item => item.state === "removed") && view.rows.some(item => item.state === "deleting"));
  const started = busy.rows.filter(item => ["removed", "deleting"].includes(item.state)).map(item => item.id);
  window.send({ do: "finish" });
  await window.until(view => /Finish waits/.test(view.refused ?? ""));
  process.kill(jobPid("scan", run, "checkout"), "SIGKILL");
  const done = await window.until(view => view.rows?.filter(item => item.automatic).every(item => !["confirmed", "deleting", "removed"].includes(item.state)));
  writeFileSync(release, "");
  const others = done.rows.filter(item => item.automatic && !started.includes(item.id));
  expect(done.rows.filter(item => started.includes(item.id)).map(item => item.state)).toEqual(started.map(() => "unknown"));
  expect(others.map(item => [item.state, item.reason])).toEqual(others.map(() => ["skipped", STOPPED]));
  expect(made.missing(others.map(item => item.path!))).toEqual([]);
  expect((await starting).json!.message).toBe("Nothing needs you. 4 proven safe checkouts have another result, which the window shows. 3 checkouts with leftover work stay.");
  expect(done.rows.filter(item => item.state === "unchecked").map(item => item.reason)).toEqual(new Array(3).fill("The cleanup stopped before it compared this checkout with its repo."));
  window.send({ do: "finish" });
  await window.until(view => view.finished === true);
}, 60_000);

type Compared = { row: number; changes: Record<string, string[]>; never_compared: { path: string; files: number; bytes: number }[] };
/** What an investigator does with the repo that it proposes for a partly deleted copy. */
async function propose(id: string, row: number, repo: string) {
  const child = Bun.spawn([process.execPath, CLEANUP, "--home", home, "compare", id, String(row), repo], { cwd: dir, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, stdout, stderr, checkout: code === 0 ? (JSON.parse(stdout) as { checkout: Compared }).checkout : undefined };
}
/** Compares a partly deleted copy with its repo, submits `action`, and returns its new row. */
async function judgeCopy(id: string, row: number, repo: string, action = "remove") {
  const { checkout } = await propose(id, row, repo);
  expect((await submit(id, checkout!.row, judged(action))).code).toBe(0);
  return checkout!.row;
}

test.skipIf(process.platform === "win32")("partly deleted copies share the 5 packages, and one whose repo nobody finds stays not checked", async () => {
  const made = checkouts();
  const copies = ["copy-1", "copy-2", "copy-3", "copy-4"].map(name => made.addPartlyDeleted(name));
  const { json } = await start();
  const id = json!.run, window = follow(id);
  expect(json!.packages!.map(item => item.checkouts.length)).toEqual([2, 1, 1, 1, 1]);
  expect(json!.packages!.flatMap(item => item.checkouts).sort()).toEqual(["copy-1", "copy-2", "copy-3", "copy-4", "half-done", "only-notes"]);
  const view = await window.until(scanned);
  const copy = row(view, "copy-1").id;
  expect(JSON.parse(run("package", id, String(row(view, "copy-1").package)).stdout).checkouts).toContainEqual(
    expect.objectContaining({ row: copy, path: copies[0], finding: "missing", partly_deleted: expect.objectContaining({ size_bytes: expect.any(Number) }) }));

  // A finding without a comparison would offer a copy that nobody can recheck.
  expect(await submit(id, copy, judged("remove"))).toMatchObject({ code: 1, stderr: expect.stringContaining("not compared with a repo") });
  expect(await propose(id, copy, dir)).toMatchObject({ code: 1, stderr: expect.stringContaining("not a readable Git repository") });
  expect(await propose(id, row(view, "half-done").id, made.repo)).toMatchObject({ code: 1, stderr: expect.stringContaining("not partly deleted") });
  expect((await propose(id, row(view, "copy-2").id, made.repo)).code).toBe(0);
  expect(JSON.parse(run("close", id).stdout).message).toContain("4 partly deleted copies stay, because no agent could judge them.");
  expect(await propose(id, copy, made.repo)).toMatchObject({ code: 1, stderr: expect.stringContaining("the investigation is closed") });
  const closed = await window.until(later => later.investigation.state === "closed");
  expect(row(closed, "copy-1")).toMatchObject({ id: copy, state: "unchecked", ticked: false, reason: "No agent found the repo that this copy came from." });
  expect(row(closed, "copy-2")).toMatchObject({ state: "unchecked", reason: "Its agent compared it with shop and gave no advice." });
  window.send({ do: "tick", rows: [copy], on: true });
  window.send({ do: "delete", rows: [copy] });
  await window.until(later => /Nothing was deleted/.test(later.refused ?? ""));
  expect(made.missing(copies)).toEqual([]);
}, 60_000);

test.skipIf(process.platform === "win32")("each comparison gives a partly deleted copy a new row, and only a confirm of the newest one deletes it", async () => {
  const made = checkouts();
  const copy = made.addPartlyDeleted("copy", { "draft.txt": "draft\n", "node_modules/fix.js": "hand patch\n", "pkg/node_modules/a.js": "a\n", "pkg/node_modules/b.js": "b\n" });
  const other = join(dir, "other");
  git(dir, "init", "-q", "-b", "main", other);
  writeFileSync(join(other, ".gitignore"), "node_modules/\nnotes/\n");
  git(other, "add", ".");
  git(other, "commit", "-q", "-m", "other");
  const { json } = await start();
  const id = json!.run, window = follow(id);
  const first = row(await window.until(scanned), "copy").id;

  const wrong = await propose(id, first, other);
  expect(wrong.checkout!.changes).toEqual({ unmatched: [".gitignore", "README.md", "draft.txt"] });
  const second = wrong.checkout!.row;
  expect(row(await window.until(view => row(view, "copy")?.id === second), "copy")).toMatchObject({ state: "unchecked", ticked: false, project: "other" });
  expect((await submit(id, first, judged("remove"))).stderr).toContain("in no package");
  expect((await submit(id, second, judged("remove"))).code).toBe(0);
  await window.until(view => row(view, "copy").ticked);

  // The confirm step for the second row is open while the investigator compares the copy with another repo.
  const right = await propose(id, second, made.repo);
  const third = right.checkout!.row;
  const never = [{ path: "node_modules", files: 1, bytes: 11 }, { path: "pkg/node_modules", files: 2, bytes: 4 }];
  expect(right.checkout).toMatchObject({ changes: { unmatched: ["draft.txt"] }, never_compared: never });
  window.send({ do: "delete", rows: [second] });
  await window.until(view => /Nothing was deleted/.test(view.refused ?? ""));
  const view = await follow(id).until(scanned);
  expect(row(view, "copy")).toMatchObject({
    id: third, state: "unchecked", ticked: false, project: "shop", lost: { paths: ["draft.txt"], count: 1 }, uncompared: never,
  });
  expect(row(view, "copy").advice).toBeUndefined();
  for (const name of ["half-done", "only-notes"]) expect(row(view, name).uncompared).toBeUndefined();
  expect(wrong.stdout + right.stdout + run("package", id, String(row(view, "copy").package)).stdout + JSON.stringify(view)).not.toMatch(/v1:(discovery|targeted):/);
  expect(existsSync(copy)).toBe(true);

  expect((await submit(id, third, judged("remove"))).code).toBe(0);
  await window.until(later => row(later, "copy").ticked);
  window.send({ do: "delete", rows: [third] });
  expect(row(await window.until(later => row(later, "copy")?.state !== "open" && !later.deleting), "copy").state).toBe("deleted");
  expect(existsSync(dirname(copy))).toBe(false);
}, 60_000);

test.skipIf(process.platform === "win32")("a partly deleted copy that changed after its comparison is skipped, and generated content alone still needs a confirm", async () => {
  const made = checkouts();
  const generated = { "node_modules/fix.js": "hand patch\n" };
  const paths = { edited: made.addPartlyDeleted("edited", generated), revived: made.addPartlyDeleted("revived", generated), generated: made.addPartlyDeleted("generated", generated), whole: made.addPartlyDeleted("whole"), locked: made.addPartlyDeleted("locked", { "draft.txt": "draft\n" }) };
  const { json } = await start();
  const id = json!.run, window = follow(id);
  const view = await window.until(scanned);
  const confirmed = [await judgeCopy(id, row(view, "edited").id, made.repo), await judgeCopy(id, row(view, "revived").id, made.repo)];
  await judgeCopy(id, row(view, "generated").id, made.repo, "keep");
  await judgeCopy(id, row(view, "whole").id, made.repo, "keep");
  // The removal would refuse this one, so nobody has to judge it.
  chmodSync(join(paths.locked, "draft.txt"), 0);
  expect(JSON.parse((await propose(id, row(view, "locked").id, made.repo)).stdout)).toEqual({ stays: "Some of its files could not be read" });
  run("close", id);
  writeFileSync(join(paths.edited, "node_modules/fix.js"), "a longer hand patch\n");
  git(paths.revived, "init", "-q");
  window.send({ do: "delete", rows: confirmed });
  const done = await window.until(later => ["edited", "revived"].every(name => row(later, name)?.state === "skipped"));
  for (const name of ["edited", "revived"]) expect(row(done, name).reason).toBe("It or its repo changed since the agent looked");
  for (const name of ["generated", "whole"]) expect(row(done, name)).toMatchObject({ state: "open", ticked: false, automatic: false });
  expect(row(done, "locked")).toBeUndefined();
  expect(made.missing(Object.values(paths))).toEqual([]);
}, 60_000);

test.skipIf(process.platform === "win32")("a comparison that ends after the user deleted the copy changes no result", async () => {
  const made = checkouts();
  const copy = made.addPartlyDeleted("copy");
  const { json } = await start();
  const id = json!.run, window = follow(id);
  const judgedRow = await judgeCopy(id, row(await window.until(scanned), "copy").id, made.repo);
  const bin = join(dir, "bin"), held = join(dir, "held"), release = join(dir, "release");
  renameSync(join(bin, "git"), join(bin, "fixture-git"));
  writeExecutable(join(bin, "git"), "sh", `case " $* " in *" --show-object-format "*) if [ ! -e '${held}' ]; then touch '${held}'; until [ -e '${release}' ] || [ ! -d '${dir}' ]; do sleep 0.05; done; fi;; esac
exec '${join(bin, "fixture-git")}' "$@"`);
  const late = propose(id, judgedRow, made.repo);
  while (!existsSync(held)) await Bun.sleep(20);
  window.send({ do: "delete", rows: [judgedRow] });
  await window.until(view => row(view, "copy")?.state === "deleted");
  writeFileSync(release, "");
  expect((await late).code).toBe(1);
  expect(row(await follow(id).until(scanned), "copy")).toMatchObject({ id: judgedRow, state: "deleted" });
  expect(existsSync(copy)).toBe(false);
}, 60_000);
