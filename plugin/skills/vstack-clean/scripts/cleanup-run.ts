import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { compareCopy, packageEvidence, removeCheckouts, scanCheckouts } from "./checkouts.ts";
import { readFinding } from "./finding.ts";
import { deleteOldFiles, scanOldFiles } from "./old-files.ts";
import { runIsOpen } from "./owner.ts";
import { openRecord, type Kind, type Run, type RunRecord } from "./record.ts";
import { conditions, currentScope } from "./scope.ts";

const USAGE = `usage: bun cleanup-run.ts [--home <dir>] start [--age <age>]
       bun cleanup-run.ts [--home <dir>] package <run> <package>
       bun cleanup-run.ts [--home <dir>] compare <run> <row> <repository>
       bun cleanup-run.ts [--home <dir>] finding <run> <row> < finding.json
       bun cleanup-run.ts [--home <dir>] close <run>
       bun cleanup-run.ts [--home <dir>] follow <run>`;
const SCANS: Record<Kind, (record: RunRecord, run: Run) => Promise<void>> = { checkout: scanCheckouts, "old-file": scanOldFiles };
const KINDS = Object.keys(SCANS) as Kind[];
const AGE = /^(\d+)([hdw]?)$/;
const OWNER_POLL_MS = 3_000;
const REFUSED = 3;
const ROW = /^\d+$/;
const LOGIN_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
let standing = "Nothing was scanned and nothing was deleted.";

function usage(message: string): never {
  process.stderr.write(`cleanup-run.ts: ${message}\n${USAGE}\n`);
  process.exit(2);
}

/** An omp that quits ends the detached scans it started. */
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

/** Starts bun as cleanup.luau does. The PATH is the one that macOS gives an app, because omp's own PATH says nothing about Tern's. */
function requireBun() {
  const { HOME, USER, LOGNAME, SHELL } = process.env;
  const shell = process.platform === "darwin" ? "/bin/zsh" : SHELL || "/bin/sh";
  const found = Bun.spawnSync([shell, "-lc", 'exec bun "$@"', "vstack-clean", "--version"], {
    env: { HOME, USER, LOGNAME, SHELL, PATH: LOGIN_PATH }, stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: 30_000,
  });
  if (!found.success) throw new Error(`the cleanup window needs bun, and the login shell ${shell} does not find it; add bun to the PATH of that login shell`);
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

function summary({ rows, scans, investigation: investigationOf }: View, where: string): string {
  const count = (accept: (row: View["rows"][number]) => boolean) => rows.filter(accept).length;
  const failed = KINDS.filter(kind => scans[kind]!.state === "failed");
  const { state: investigation, unfinished } = investigationOf;
  const unjudged = count(row => row.unjudged && row.state === "unchecked");
  const packed = count(row => row.state === "unchecked" && row.package !== undefined && investigation !== "ready") - unjudged;
  const unchecked = count(({ state }) => state === "unchecked") - packed - unjudged;
  const open = ([["checkout", "checkout"], ["old-file", "old file row"]] as const).flatMap(([kind, one]) => {
    const rows = count(row => row.kind === kind && row.state === "open");
    return rows ? [{ rows, text: plural(rows, one) }] : [];
  });
  const deleted = count(({ automatic, state }) => automatic && state === "deleted"), stayed = count(({ automatic, state }) => automatic && state !== "deleted");
  const said = failed.map(kind => `The ${kind === "checkout" ? "checkout" : "old file"} scan failed. The window beside this shows why.`);
  if (packed && investigation === "open") said.push(`${plural(unfinished, "agent")} ${unfinished === 1 ? "is" : "are"} still looking at ${plural(packed, "checkout")}.`);
  if (open.length) said.push(`${open.map(({ text }) => text).join(" and ")} ${open.length === 1 && open[0]!.rows === 1 ? "waits" : "wait"} for you ${where}.`);
  else if (!failed.length && !said.length) said.push("Nothing needs you.");
  if (packed && investigation === "closed") said.push(`${plural(unfinished, "agent")} stopped early, so ${plural(packed, "checkout")} ${packed === 1 ? "stays" : "stay"}.`);
  if (unjudged) said.push(unjudged === 1 ? "1 partly deleted copy stays, because no agent could judge it." : `${unjudged} partly deleted copies stay, because no agent could judge them.`);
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
    : view.investigation.state === "comparing" ? "It is comparing the leftover checkouts with their repos."
    : summary(view, "there");
  const age = typed && hours(typed) !== hours(view.age)
    ? ` It lists files of ${view.age} or older, not ${typed}. Finish it to start with another age.` : "";
  return `The open cleanup is back in the window beside this. ${now}${age}`;
}

async function takeRun(record: RunRecord, wanted: Run): Promise<Run> {
  for (;;) {
    const last = record.unfinished();
    if (last?.session === wanted.session) record.ownerOpen(last.id, true);
    else if (last) await runIsOpen(record, last, wanted.session);
    const id = record.begin(wanted, KINDS);
    const run = id === undefined ? undefined : record.run(id);
    if (run) return run;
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
  requireBun();

  const wanted: Run = {
    id: randomBytes(8).toString("hex"), session, age, home, ompHome: home, path: process.env.PATH ?? "", scope: currentScope(), base: null,
  };
  const record = openRecord(home);
  const run = await takeRun(record, wanted);
  if (run.id !== wanted.id) {
    standing = "The open cleanup did not change.";
    openWindow(run, pane);
    record.settle(run.id);
    const view = record.view(run.id);
    const message = view ? reopened(view, typed) : "Another start replaced this cleanup.";
    const unclosed = run.session === session && view?.investigation.state === "open";
    process.stdout.write(`${JSON.stringify({ run: run.id, message, ...(unclosed ? { unclosed } : {}) })}\n`);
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
    standing = "The cleanup had already started. Its window shows what it did.";
    const exited = new Promise<void>(done => { scan.once("exit", () => done()); });
    record.scanStarted(run.id, kind, scan.pid);
    return exited;
  }));
  record.settle(run.id);
  const view = record.view(run.id);
  const packages = record.takePackages(run.id);
  const leftovers = packages.reduce((sum, { checkouts }) => sum + checkouts.length, 0);
  const message = !view ? "Another start replaced this cleanup."
    : packages.length ? `${plural(leftovers, "checkout")} with leftover work ${leftovers === 1 ? "needs" : "need"} ${plural(packages.length, "agent")}.`
    : summary(view, "in the window beside this");
  process.stdout.write(`${JSON.stringify({ run: run.id, message, ...(packages.length ? { packages } : {}) })}\n`);
}

function submitFinding(record: RunRecord, id: string, row: number) {
  // `Bun.stdin.text()` never ends on a heredoc or a pipe from omp's own shell.
  const input = readFileSync(0, "utf8");
  let refused: string | undefined;
  try {
    refused = record.accept(id, row, readFinding(JSON.parse(input), "finding"));
  } catch (error) {
    refused = (error as Error).message;
  }
  if (refused === undefined) return void process.stdout.write(`The finding for row ${row} is accepted.\n`);
  process.stderr.write(`The finding for row ${row} was refused: ${refused}.\n`);
  process.exit(1);
}

async function compareWith(record: RunRecord, id: string, row: number, repository: string) {
  const run = record.run(id);
  try {
    if (!run) throw new Error("the investigation is closed");
    process.stdout.write(`${JSON.stringify(await compareCopy(record, run, row, repository), null, 1)}\n`);
  } catch (error) {
    process.stderr.write(`Row ${row} was not compared: ${(error as Error).message.replace(/^checkout-cleaner: (--source )?/, "")}.\n`);
    process.exit(1);
  }
}

type Command = { do: "tick"; rows: number[]; on: boolean } | { do: "delete"; rows: number[] } | { do: "finish" };

/** Only a whole, known command counts, because a deletion is one of them. */
function readCommand(line: string): Command | undefined {
  let sent: { do?: unknown; rows?: unknown; on?: unknown } | null;
  try {
    sent = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (sent?.do === "finish") return { do: "finish" };
  const rows = sent?.rows;
  if (!Array.isArray(rows) || !rows.length || !rows.every(row => Number.isSafeInteger(row) && row > 0)) return undefined;
  if (sent!.do === "delete") return { do: "delete", rows };
  return sent!.do === "tick" && typeof sent!.on === "boolean" ? { do: "tick", rows, on: sent!.on } : undefined;
}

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
  const obey = (command: Command | undefined) => {
    if (!command) return say({ refused: "The window sent a command that this cleanup does not know. Nothing was changed." });
    if (command.do === "tick") return record.tick(id, command.rows, command.on);
    if (command.do === "finish") {
      if (!record.finish(id)) say({ refused: "Finish waits until the scans and the deletion are done." });
      return;
    }
    const refuse = () => say({ refused: "The list changed after you opened the confirm step. Nothing was deleted." });
    const run = record.run(id);
    if (!run) return refuse();
    detach(run, "delete", command.rows).on("exit", code => { if (code === REFUSED) refuse(); });
  };
  const watchOwner = async (run: Run) => {
    for (;;) {
      await runIsOpen(record, run).then(show, () => {});
      await Bun.sleep(OWNER_POLL_MS);
    }
  };

  let version = -1;
  let ticks = 0;
  const poll = () => {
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
    obey(readCommand(line));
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
if ((command === "start") !== (id === undefined) || (command === "scan" ? rest.length !== 1 || !KINDS.includes(rest[0] as Kind)
  : command === "package" || command === "finding" ? rest.length !== 1 || !ROW.test(rest[0]!) : command === "compare" ? rest.length !== 2 || !ROW.test(rest[0]!)
  : command === "delete" ? !rest.length || !rest.every(row => ROW.test(row)) : rest.length)) usage("wrong arguments");

if (command === "start") {
  try {
    await start(home, values.age);
  } catch (error) {
    process.stderr.write(`vstack-clean: ${(error as Error).message}. ${standing}\n`);
    process.exit(1);
  }
} else if (command === "follow") {
  await follow(openRecord(home), id!);
} else if (command === "package") {
  const checkouts = packageEvidence(openRecord(home), id!, Number(rest[0]));
  if (!checkouts.length) usage(`cleanup ${id} has no package ${rest[0]}`);
  process.stdout.write(`${JSON.stringify({ checkouts }, null, 1)}\n`);
} else if (command === "compare") {
  await compareWith(openRecord(home), id!, Number(rest[0]), resolve(rest[1]!));
} else if (command === "finding") {
  submitFinding(openRecord(home), id!, Number(rest[0]));
} else if (command === "close") {
  const record = openRecord(home);
  if (!record.closeInvestigation(id!)) usage(`cleanup ${id} has no investigation to close`);
  process.stdout.write(`${JSON.stringify({ message: summary(record.view(id!)!, "in the window beside this") })}\n`);
} else if (command === "scan" || command === "delete") {
  const record = openRecord(home);
  const run = record.run(id!);
  if (run && command === "scan") await SCANS[rest[0] as Kind](record, run);
  if (command === "delete") {
    if (!run || !record.confirm(run.id, rest.map(Number))) process.exit(REFUSED);
    await removeCheckouts(record, run, "user");
    await deleteOldFiles(record, run, record.confirmed(run.id, "old-file"));
  }
} else {
  usage(`unknown command ${command}`);
}
