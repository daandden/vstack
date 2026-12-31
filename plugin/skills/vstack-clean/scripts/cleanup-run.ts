import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { deleteOldFiles, scanOldFiles } from "./old-files.ts";
import { openRecord, type Run, type RunRecord } from "./record.ts";

const USAGE = `usage: bun cleanup-run.ts [--home <dir>] start [--age <age>]
       bun cleanup-run.ts [--home <dir>] follow <run>`;
const AGE = /^\d+[hdw]?$/;

function usage(message: string): never {
  process.stderr.write(`cleanup-run.ts: ${message}\n${USAGE}\n`);
  process.exit(2);
}

/** A process of its own session. Closing the window or stopping the agent's command does not end it. */
function detach(run: Run, job: "scan" | "delete"): number {
  const child = spawn(process.execPath, [import.meta.filename, "--home", run.home, job, run.id], {
    cwd: run.home, env: { ...process.env, HOME: run.home, PATH: run.path }, detached: true, stdio: "ignore",
  });
  child.unref();
  if (child.pid === undefined) throw new Error(`could not start the ${job}`);
  return child.pid;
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

async function start(home: string, age: string) {
  if (!AGE.test(age)) throw new Error(`age must look like 15d, 15, 36h, or 2w, got ${JSON.stringify(age)}`);
  const pane = process.env.TERN_PANE;
  if (!pane || !/^\d+$/.test(pane)) throw new Error("it needs Tern with the vstack-clean plugin; run it from omp in a Tern pane");
  const session = process.env.PI_SESSION_ID;
  if (!session) throw new Error("it needs the omp session that starts it, and PI_SESSION_ID is not set");
  requireWindow();

  const run: Run = { id: randomBytes(8).toString("hex"), session, age, home, ompHome: home, path: process.env.PATH ?? "" };
  const record = openRecord(home);
  if (!record.begin(run, ["old-file"])) throw new Error("the last cleanup is still deleting; start again when it is done");
  try {
    openWindow(run, pane);
  } catch (error) {
    record.discard(run.id);
    throw error;
  }
  record.scanStarted(run.id, "old-file", detach(run, "scan"));

  for (;;) {
    record.settleScans(run.id);
    const view = record.view(run.id);
    const scan = view?.scans["old-file"];
    if (scan?.state === "running") { await Bun.sleep(200); continue; }
    const message = !view || !scan ? "Another start replaced this cleanup."
      : scan.state === "failed" ? "The old file scan failed. The window beside this shows why. Nothing was deleted."
      : view.rows.length ? `${plural(view.rows.length, "old file row")} ${view.rows.length === 1 ? "waits" : "wait"} for you in the window beside this.`
      : "Nothing needs you.";
    process.stdout.write(`${JSON.stringify({ run: run.id, message })}\n`);
    return;
  }
}

type Command = { do: "tick"; rows: number[]; on: boolean } | { do: "delete"; rows: number[] } | { do: "finish" };

/** The window's connection: one view per line on stdout whenever the run changes, one command per line on stdin. */
async function follow(record: RunRecord, id: string) {
  const say = (line: object) => { process.stdout.write(`${JSON.stringify(line)}\n`); };
  let shown = "";
  const show = () => {
    const view = record.view(id);
    const line = JSON.stringify(view ?? { gone: true });
    if (line !== shown) process.stdout.write(`${line}\n`);
    shown = line;
    if (!view || view.finished) process.exit(0);
  };
  const obey = (command: Command) => {
    if (command.do === "tick") return record.tick(id, command.rows, command.on);
    if (command.do === "finish") {
      if (!record.finish(id)) say({ refused: "Finish waits until the scan and the deletion are done." });
      return;
    }
    const run = record.run(id);
    if (!run || !record.confirm(id, command.rows)) return say({ refused: "The list changed after you opened the confirm step. Nothing was deleted." });
    detach(run, "delete");
  };

  let version = -1;
  let ticks = 0;
  const poll = () => {
    if (ticks++ % 10 === 0) record.settleScans(id);
    const now = record.version();
    if (now === version) return;
    version = now;
    show();
  };
  poll();
  show();
  setInterval(poll, 100);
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
const { values, positionals: [command, id, ...extra] } = parsed;
const home = resolve(values.home ?? (process.env.HOME || homedir()));
if (extra.length || (command === "start") !== (id === undefined)) usage("wrong arguments");

if (command === "start") {
  try {
    await start(home, values.age ?? "15d");
  } catch (error) {
    process.stderr.write(`vstack-clean: ${(error as Error).message}. Nothing was scanned and nothing was deleted.\n`);
    process.exit(1);
  }
} else if (command === "follow") {
  await follow(openRecord(home), id!);
} else if (command === "scan" || command === "delete") {
  const record = openRecord(home);
  const run = record.run(id!);
  if (run && command === "scan") await scanOldFiles(record, run);
  if (run && command === "delete") await deleteOldFiles(record, run, record.confirmed(run.id, "old-file"));
} else {
  usage(`unknown command ${command}`);
}
