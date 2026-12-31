import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Subprocess } from "bun";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { writeExecutable } from "./support/executable.ts";
import { ENV as BASE_ENV } from "./support/fixture.ts";
import { holdSessionLease, installFakeOmp, stopSessionLeaseHolders } from "./support/session-lease-holder.ts";

const SKILLS = join(import.meta.dir, "..", "plugin", "skills");
const CLEANUP = join(SKILLS, "vstack-clean", "scripts", "cleanup-run.ts");
const CLEAN = join(SKILLS, "vstack-tmp", "scripts", "clean.ts");
const FAULT = join(import.meta.dir, "support", "cleanup-fault.ts");
const DAY = 86_400_000;
const WITNESS = "019abcde-1234-7abc-8def-000000000001";
const OTHER = "019abcde-1234-7abc-8def-00000000000a";
const READY = [{ id: "vstack-clean", status: "ready", window: true, blocks: [{ id: "popup" }, { id: "window" }] }];

type Row = {
  id: number; kind: string; state: string; ticked: boolean; name: string; project: string;
  age_seconds: number; size: number; reason?: string; freed?: number; failures?: { path: string; reason: string }[];
};
type View = {
  gone?: boolean; refused?: string; finished?: boolean; ended?: boolean; deleting?: boolean;
  scans: Record<string, { state: string; done?: number; total?: number; error?: string }>;
  rows: Row[]; kept: { state: string; reason: string; count: number }[];
};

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
  ternLog = join(dir, "tern.log");
  writeFileSync(ternLog, "");
  writeExecutable(join(bin, "tern"), "sh", `echo "$*" >> '${ternLog}'
if [ "$1" = plugin ]; then printf '%s' "$FAKE_TERN_PLUGINS"; exit 0; fi
if [ -n "$FAKE_TERN_OPEN_FAILS" ]; then echo 'tern open: no window' >&2; exit 1; fi
printf '{"blocks":[]}'`);
  env = {
    ...BASE_ENV, PATH: `${bin}:${BASE_ENV.PATH}`, HOME: home, PI_SESSION_ID: WITNESS, TERN_PANE: "7",
    TERN_EXE: join(bin, "tern"), FAKE_TERN_PLUGINS: JSON.stringify({ plugins: READY }), FAKE_TERN_OPEN_FAILS: "",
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
  return { code, stdout, stderr, json: code === 0 ? JSON.parse(stdout) as { run: string; message: string } : undefined };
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
function jobPid(job: "scan" | "delete", run: string) {
  const out = Bun.spawnSync(["ps", "-axww", "-o", "pid=,args="]).stdout.toString();
  return Number(out.split("\n").find(line => line.includes(CLEANUP) && line.includes(` ${job} ${run}`))!.trim().split(" ")[0]);
}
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
  expect(view.kept).toEqual([expect.objectContaining({ state: "kept", reason: "Newer than the TTL", count: 1 })]);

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
  ["a plugin without the window block", [], { FAKE_TERN_PLUGINS: JSON.stringify({ plugins: [{ ...READY[0], blocks: [{ id: "popup" }] }] }) }, /plugin is not ready/],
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
  expect(row(done, "changed")).toMatchObject({ state: "skipped", reason: "Newer than the TTL" });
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
  process.kill(jobPid("scan", run), "SIGKILL");
  await window.until(view => view.scans?.["old-file"]?.state === "failed");
  window.send({ do: "finish" });
  await window.until(view => view.finished === true);
});
