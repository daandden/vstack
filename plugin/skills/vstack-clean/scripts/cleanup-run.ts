import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { removeCheckouts, scanCheckouts } from "./checkouts.ts";
import { deleteOldFiles, scanOldFiles } from "./old-files.ts";
import { runIsOpen } from "./owner.ts";
import { openRecord, type Kind, type Run, type RunRecord } from "./record.ts";
import { conditions, currentScope } from "./scope.ts";

const USAGE = `usage: bun cleanup-run.ts [--home <dir>] start [--age <age>]
       bun cleanup-run.ts [--home <dir>] follow <run>`;
const SCANS: Record<Kind, (record: RunRecord, run: Run) => Promise<void>> = { checkout: scanCheckouts, "old-file": scanOldFiles };
const KINDS = Object.keys(SCANS) as Kind[];
const AGE = /^(\d+)([hdw]?)$/;
const OWNER_POLL_MS = 3_000;
/** The exit code of a delete whose rows were no longer the ones in the list. */
const REFUSED = 3;

function usage(message: string): never {
  process.stderr.write(`cleanup-run.ts: ${message}\n${USAGE}\n`);
  process.exit(2);
}

/** A process of its own session. Closing the window or stopping the agent's command does not end it. An omp that quits still ends the scans it started. */
function detach(run: Run, job: "scan" | "delete", args: (Kind | number)[]): ChildProcess & { pid: number } {
  const child = spawn(process.execPath, [import.meta.filename, "--home", run.home, job, run.id, ...args.map(String)], {
    cwd: run.home, env: conditions(run), detached: true, stdio: "ignore",
  });
  if (child.pid === undefined) throw new Error(`could not start the ${job}`);
  return child as ChildProcess & { pid: number };
}

function tern(...args: string[]) {
  // A Tern update can remove the binary an older daemon put in TERN_EXE. The PATH `tern` still reaches the daemon.
  const exe = process.env.TERN_EXE;
  const result = Bun.spawnSync([exe && existsSync(exe) ? exe : "tern", ...args], { stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(result.stderr.toString().trim() || `tern ${args[0]} exited ${result.exitCode}`);
  return JSON.parse(result.stdout.toString()) as unknown;
}

function requireWindow() {
  const { plugins } = tern("plugin", "list", "--json") as { plugins: { id: string; status: string; window: boolean; blocks: { id: string }[] }[] };
  const ready = plugins.some(plugin =>
    plugin.id === "vstack-clean" && plugin.status === "ready" && plugin.window && plugin.blocks.some(block => block.id === "window"));
  if (!ready) throw new Error("the vstack-clean Tern plugin is not ready in this Tern; run /skill:setup-vstack to link it");
}

/** The plugin claims this path, which never exists. An open that no plugin claimed fails or reports a file block. */
function openWindow(run: Run, pane: string) {
  try {
    const { blocks } = tern("open", "--json", `${run.home}/.vstack/clean-window/${pane}/${run.id}`) as { blocks: unknown[] };
    if (blocks.length === 0) return;
  } catch (error) {
    throw new Error(`could not open the cleanup window: ${(error as Error).message}`);
  }
  throw new Error("could not open the cleanup window: no Tern plugin claimed it");
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

const hours = (age: string) => {
  const [, count, unit] = AGE.exec(age)!;
  return Number(count) * (unit === "h" ? 1 : unit === "w" ? 168 : 24);
};

type View = NonNullable<ReturnType<RunRecord["view"]>>;

/** What the scans and the run's own deletions left, and what waits for the user `where` the window is. */
function summary({ rows, scans }: View, where: string): string {
  const count = (accept: (row: View["rows"][number]) => boolean) => rows.filter(accept).length;
  const failed = KINDS.filter(kind => scans[kind]!.state === "failed");
  const open = count(({ state }) => state === "open"), unchecked = count(({ state }) => state === "unchecked");
  const deleted = count(({ automatic, state }) => automatic && state === "deleted"), stayed = count(({ automatic, state }) => automatic && state !== "deleted");
  const said = failed.map(kind => `The ${kind === "checkout" ? "checkout" : "old file"} scan failed. The window beside this shows why.`);
  if (open) said.push(`${plural(open, "old file row")} ${open === 1 ? "waits" : "wait"} for you ${where}.`);
  else if (!failed.length) said.push("Nothing needs you.");
  if (deleted) said.push(`${plural(deleted, "proven safe checkout")} ${deleted === 1 ? "was" : "were"} deleted.`);
  else if (failed.length && rows.every(({ state }) => state === "open" || state === "unchecked")) said.push("Nothing was deleted.");
  if (stayed) said.push(`${plural(stayed, "proven safe checkout")} ${stayed === 1 ? "has" : "have"} another result, which the window shows.`);
  if (unchecked) said.push(`${plural(unchecked, "checkout")} with leftover work ${unchecked === 1 ? "stays" : "stay"}.`);
  return said.join(" ");
}

function reopened(view: View, typed: string | undefined) {
  const now = Object.values(view.scans).some(scan => scan.state === "running") ? "It is still scanning."
    : view.deleting ? "It is deleting the rows you confirmed."
    : view.rows.some(({ state }) => ["confirmed", "deleting", "removed"].includes(state)) ? "It is deleting the proven safe checkouts."
    : summary(view, "there");
  const age = typed && hours(typed) !== hours(view.age)
    ? ` It lists files of ${view.age} or older, not ${typed}. Finish it to start with another age.` : "";
  return `The open cleanup is back in the window beside this. ${now}${age}`;
}

/** The open run after its omp session was checked, or a new one. Two starts at the same moment get the same run. */
async function takeRun(record: RunRecord, wanted: Run): Promise<Run> {
  for (;;) {
    const last = record.unfinished();
    // The session that starts cleanup is open itself.
    if (last?.session === wanted.session) record.ownerOpen(last.id, true);
    else if (last) await runIsOpen(record, last, wanted.session);
    const id = record.begin(wanted, KINDS);
    const run = id === undefined ? undefined : record.run(id);
    if (run) return run;
    // A closed run still deletes its last row.
    if (last) record.settle(last.id);
    await Bun.sleep(200);
  }
}

async function start(home: string, typed: string | undefined) {
  const age = typed ?? "15d";
  if (!AGE.test(age)) throw new Error(`age must look like 15d, 15, 36h, or 2w, got ${JSON.stringify(age)}`);
  const pane = process.env.TERN_PANE;
  if (!pane || !/^\d+$/.test(pane)) throw new Error("it needs Tern with the vstack-clean plugin; run it from omp in a Tern pane");
  const session = process.env.PI_SESSION_ID;
  if (!session) throw new Error("it needs the omp session that starts it, and PI_SESSION_ID is not set");
  requireWindow();

  const wanted: Run = {
    id: randomBytes(8).toString("hex"), session, age, home, ompHome: home, path: process.env.PATH ?? "", scope: currentScope(), base: null,
  };
  const record = openRecord(home);
  const run = await takeRun(record, wanted);
  if (run.id !== wanted.id) {
    openWindow(run, pane);
    record.settle(run.id);
    const view = record.view(run.id);
    const message = view ? reopened(view, typed) : "Another start replaced this cleanup.";
    process.stdout.write(`${JSON.stringify({ run: run.id, message })}\n`);
    return;
  }
  try {
    openWindow(run, pane);
  } catch (error) {
    record.discard(run.id);
    throw error;
  }
  await Promise.all(KINDS.map(kind => {
    const scan = detach(run, "scan", [kind]);
    // The process of the checkout scan also deletes the proven safe checkouts.
    const exited = new Promise<void>(done => { scan.once("exit", () => done()); });
    record.scanStarted(run.id, kind, scan.pid);
    return exited;
  }));
  record.settle(run.id);
  const view = record.view(run.id);
  const message = view ? summary(view, "in the window beside this") : "Another start replaced this cleanup.";
  process.stdout.write(`${JSON.stringify({ run: run.id, message })}\n`);
}

type Command = { do: "tick"; rows: number[]; on: boolean } | { do: "delete"; rows: number[] } | { do: "finish" };

/** The window's connection: one view per line on stdout whenever the run changes, one command per line on stdin. */
async function follow(record: RunRecord, id: string) {
  const say = (line: object) => { process.stdout.write(`${JSON.stringify(line)}\n`); };
  let shown = "";
  let over = false;
  const end = () => process.exit(0);
  const show = () => {
    if (over) return;
    const view = record.view(id);
    const line = JSON.stringify(view ?? { gone: true });
    if (line === shown) return;
    shown = line;
    over = !view || view.finished;
    // A long list does not fit in the pipe, so the last line has to be taken before the process exits.
    process.stdout.write(`${line}\n`, over ? end : undefined);
  };
  const obey = (command: Command) => {
    if (command.do === "tick") return record.tick(id, command.rows, command.on);
    if (command.do === "finish") {
      if (!record.finish(id)) say({ refused: "Finish waits until the scans and the deletion are done." });
      return;
    }
    const refuse = () => say({ refused: "The list changed after you opened the confirm step. Nothing was deleted." });
    const run = record.run(id);
    if (!run || !command.rows.length) return refuse();
    // The process that deletes also takes the rows, so no moment exists in which confirmed rows have no process.
    detach(run, "delete", command.rows).on("exit", code => { if (code === REFUSED) refuse(); });
  };
  /** Closes the list while its omp session is not open. While omp cannot answer, the list stays as it is. */
  const watchOwner = async (run: Run) => {
    for (;;) {
      await runIsOpen(record, run).then(show, () => {});
      await Bun.sleep(OWNER_POLL_MS);
    }
  };

  let version = -1;
  let ticks = 0;
  const poll = () => {
    // `version` does not count what this connection writes.
    if (ticks++ % 10 === 0) { record.settle(id); show(); }
    const now = record.version();
    if (now === version) return;
    version = now;
    show();
  };
  poll();
  show();
  setInterval(poll, 100);
  const run = record.run(id);
  if (run) void watchOwner(run);
  for await (const line of createInterface({ input: process.stdin })) {
    obey(JSON.parse(line) as Command);
    show();
  }
  process.exit(0);
}

let parsed;
try {
  parsed = parseArgs({ args: Bun.argv.slice(2), options: { home: { type: "string" }, age: { type: "string" } }, allowPositionals: true });
} catch (error) {
  usage((error as Error).message);
}
const { values, positionals: [command, id, ...rest] } = parsed;
const home = resolve(values.home ?? (process.env.HOME || homedir()));
if ((command === "start") !== (id === undefined) || (command === "scan" ? rest.length !== 1 || !KINDS.includes(rest[0] as Kind) : command !== "delete" && rest.length)) usage("wrong arguments");

if (command === "start") {
  try {
    await start(home, values.age);
  } catch (error) {
    process.stderr.write(`vstack-clean: ${(error as Error).message}. Nothing was scanned and nothing was deleted.\n`);
    process.exit(1);
  }
} else if (command === "follow") {
  await follow(openRecord(home), id!);
} else if (command === "scan" || command === "delete") {
  const record = openRecord(home);
  const run = record.run(id!);
  if (run && command === "scan") await SCANS[rest[0] as Kind](record, run);
  if (command === "delete") {
    if (!run || !record.confirm(run.id, rest.map(Number))) process.exit(REFUSED);
    await removeCheckouts(record, run, record.confirmed(run.id, "checkout"));
    await deleteOldFiles(record, run, record.confirmed(run.id, "old-file"));
  }
} else {
  usage(`unknown command ${command}`);
}
