// check only reads: it exits 0 for every state and 2 for a usage error.
// update exits 0 when Doop runs healthy at the newest stable release, 1 on a refusal or failure, 2 on a usage error.
// DOOP_BACKUP_DIR overrides the backup root.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

const LABEL = "design.doop.local";
const STABLE = /^v(\d+)\.(\d+)\.(\d+)$/;
const LOOPBACK = new Set(["127.0.0.1", "::1", "[::1]", "localhost"]);
const SCRIPT = realpathSync(import.meta.path);
const HEALTH_ATTEMPTS = 20;
const LS_REMOTE_MS = 10_000;
const INSTALL_REMEDY = "check the path, or install Doop with its own self-hosting instructions linked from skill://doop";
// Doop's server/env.ts keeps the database in ./data/pg and uploads in ./data/assets only while these are unset.
const EXTERNAL_STORAGE = ["DATABASE_URL", "BUCKET"];

const USAGE = `Usage: doop-service.ts check [--plist <path> | --dir <install dir>] [--json]
       doop-service.ts update [--plist <path> | --dir <install dir>] [--json]
Without --plist or --dir, both commands use the loaded ${LABEL} launchd job.`;

function usage(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(2);
}

export type State = "running" | "stopped" | "missing" | "not-found" | "not-supported";
export type Target = { kind: "plist"; path: string } | { kind: "dir"; path: string } | { kind: "loaded" };
export type Release =
  | { current: string; stable: true; latest: string; newer: boolean }
  | { current: string; stable: true; latest: null; newer: null }
  | { current: string | null; stable: false; latest: string | null; newer: null };
export type Health = { url: string; ok: true } | { url: string; ok: false; detail: string };
export type Listener = { addresses: string[]; loopbackOnly: boolean };
type Found = { plist: string; dir: string; release: Release; problems: string[]; remedy: string[] };
export type Report =
  | ({ state: "running"; listener: Listener; health: Health } & Found)
  | ({ state: "stopped" } & Found)
  | { state: "missing" | "not-found" | "not-supported"; plist: string | null; dir: string | null; problems: string[]; remedy: string[] };
type Latest = { kind: "tag"; tag: string } | { kind: "none" } | { kind: "unreadable" };
type Job = { owner: "ours"; pid: number | null } | { owner: "foreign"; path: string } | { owner: "unloaded" };
type Install = { plist: string; dir: string; envFile: string | null; job: Job };
type Outcome = { result: "unchanged" | "started"; release: string } | { result: "updated"; from: string; to: string; backup: string };

class FailedAfterBackup extends Error {
  constructor(message: string, readonly backup: string) {
    super(message);
  }
}

function run(cmd: string[], options: { cwd?: string; timeout?: number; env?: Record<string, string> } = {}): { code: number; stdout: string; stderr: string } {
  try {
    const r = Bun.spawnSync(cmd, { cwd: options.cwd, env: options.env && { ...process.env, ...options.env }, timeout: options.timeout, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
    if (r.exitedDueToTimeout) return { code: 124, stdout: "", stderr: `${cmd.join(" ")} did not finish within ${options.timeout} ms` };
    return { code: r.exitCode ?? 1, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
  } catch (error) {
    return { code: 127, stdout: "", stderr: (error as Error).message };
  }
}

const quote = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);
const words = (state: State) => state.replace("-", " ");
const domain = () => `gui/${process.getuid!()}`;
const job = () => `${domain()}/${LABEL}`;
const git = (dir: string, ...args: string[]) => run(["git", "-C", dir, ...args]);
const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
};
const inside = (path: string, dir: string) => {
  const rel = relative(real(dir), real(path));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

function loadedJob(): { path: string; pid: number | null } | null {
  const r = run(["launchctl", "print", job()]);
  if (r.code !== 0) return null;
  const path = /^\s*path = (.+)$/m.exec(r.stdout)?.[1]?.trim();
  const pid = /^\s*pid = (\d+)$/m.exec(r.stdout)?.[1];
  return path ? { path, pid: pid ? Number(pid) : null } : null;
}

type Resolved = { install: Install } | { report: Report };

function resolveInstall(target: Target): Resolved {
  const targetDir = target.kind === "dir" ? target.path : null;
  const fail = (state: "missing" | "not-found" | "not-supported", plist: string | null, problem: string, remedy: string[] = [], dir = targetDir): Resolved => ({
    report: { state, plist, dir, problems: [problem], remedy },
  });
  if (!Bun.which("launchctl") || !Bun.which("plutil")) {
    return fail("not-supported", null, "launchctl or plutil is not on PATH, so this machine has no launchd service to check");
  }
  const loaded = loadedJob();
  const plist = target.kind === "plist" ? target.path : target.kind === "dir" ? join(target.path, ".doop-local", `${LABEL}.plist`) : loaded?.path;
  if (!plist) {
    return fail("not-found", null, `no ${LABEL} job is loaded and no install path was given`, [
      `pass --plist <path to ${LABEL}.plist> or --dir <Doop install dir>`,
    ]);
  }
  if (!existsSync(plist)) return fail("missing", plist, `no Doop launchd plist at ${plist}`, [INSTALL_REMEDY]);
  const converted = run(["plutil", "-convert", "json", "-o", "-", plist]);
  let doc: { ProgramArguments?: unknown; WorkingDirectory?: unknown };
  try {
    if (converted.code !== 0) throw new Error(converted.stderr.trim());
    doc = JSON.parse(converted.stdout);
  } catch (error) {
    return fail("missing", plist, `cannot read ${plist} as a launchd plist: ${(error as Error).message}`);
  }
  const args = Array.isArray(doc.ProgramArguments) ? doc.ProgramArguments.filter((a): a is string => typeof a === "string") : [];
  if (args[0] && /^docker(-compose)?$/.test(basename(args[0]))) {
    return fail("not-supported", plist, `${plist} runs Doop through ${basename(args[0])}; this script manages only a launchd checkout install`);
  }
  const dir = typeof doc.WorkingDirectory === "string" ? doc.WorkingDirectory : null;
  if (!dir || !existsSync(dir) || !statSync(dir).isDirectory() || git(dir, "rev-parse", "--is-inside-work-tree").stdout.trim() !== "true") {
    return fail("missing", plist, `${plist} names WorkingDirectory ${dir ?? "(none)"}, which is not a git checkout of Doop`, [INSTALL_REMEDY], dir);
  }
  const envArg = args.find((a) => a.startsWith("--env-file="))?.slice("--env-file=".length) ?? null;
  const envFile = envArg ? (isAbsolute(envArg) ? envArg : join(dir, envArg)) : null;
  const owned: Job = !loaded ? { owner: "unloaded" } : real(loaded.path) === real(plist) ? { owner: "ours", pid: loaded.pid } : { owner: "foreign", path: loaded.path };
  return { install: { plist, dir, envFile, job: owned } };
}

const version = (tag: string) => STABLE.exec(tag)!.slice(1).map(Number);
function compare(a: string, b: string) {
  const [x, y] = [version(a), version(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

function latestStable(dir: string): Latest {
  const r = run(["git", "-C", dir, "ls-remote", "--refs", "--tags", "origin"], { timeout: LS_REMOTE_MS, env: { GIT_TERMINAL_PROMPT: "0" } });
  if (r.code !== 0) return { kind: "unreadable" };
  const tag = r.stdout.split("\n").map((line) => line.split("\t")[1]?.replace(/^refs\/tags\//, "") ?? "").filter((t) => STABLE.test(t)).sort(compare).at(-1);
  return tag ? { kind: "tag", tag } : { kind: "none" };
}

const unknownLatest = (origin: Exclude<Latest, { kind: "tag" }>) =>
  origin.kind === "unreadable" ? "could not read stable release tags from origin" : "origin has no stable vX.Y.Z release tags";

function release(dir: string, origin: Latest): Release {
  const described = git(dir, "describe", "--tags", "--exact-match", "HEAD");
  const current = described.code === 0 ? described.stdout.trim() : null;
  if (current === null || !STABLE.test(current)) return { current, stable: false, latest: origin.kind === "tag" ? origin.tag : null, newer: null };
  if (origin.kind !== "tag") return { current, stable: true, latest: null, newer: null };
  return { current, stable: true, latest: origin.tag, newer: compare(origin.tag, current) > 0 };
}

function listener(pid: number): string[] {
  const r = run(["lsof", "-nP", "-a", "-p", String(pid), "-iTCP", "-sTCP:LISTEN"]);
  return [...new Set(r.stdout.split("\n").flatMap((line) => /\s(\S+) \(LISTEN\)\s*$/.exec(line)?.[1] ?? []))];
}

const host = (address: string) => address.slice(0, address.lastIndexOf(":"));
const port = (address: string) => address.slice(address.lastIndexOf(":") + 1);

function health(addresses: string[]): Health {
  const address = addresses.find((a) => LOOPBACK.has(host(a))) ?? addresses[0];
  if (!address) return { url: "", ok: false, detail: "the job has no TCP listener" };
  const h = host(address);
  const url = `http://${LOOPBACK.has(h) && h !== "localhost" ? (h === "::1" ? "[::1]" : h) : "127.0.0.1"}:${port(address)}/healthz`;
  const r = run(["curl", "-fsS", "--max-time", "5", url]);
  try {
    if (r.code === 0 && JSON.parse(r.stdout).ok === true) return { url, ok: true };
  } catch {}
  return { url, ok: false, detail: r.stderr.trim() || r.stdout.trim() || `curl exited ${r.code}` };
}

const probe = (pid: number) => health(listener(pid));
const unhealthy = (h: Extract<Health, { ok: false }>) => `${h.url || "/healthz"} did not answer {"ok":true}: ${h.detail}`;

const pathFlag = (target: Target) => (target.kind === "loaded" ? "" : ` --${target.kind} ${quote(target.path)}`);
const updateCommand = (target: Target) => `bun ${quote(SCRIPT)} update${pathFlag(target)}`;

function check(target: Target): Report {
  const resolved = resolveInstall(target);
  if ("report" in resolved) return resolved.report;
  const { install } = resolved;
  const origin = latestStable(install.dir);
  const found: Found = { plist: install.plist, dir: install.dir, release: release(install.dir, origin), problems: [], remedy: [] };
  const { problems, remedy } = found;
  const r = found.release;
  if (!r.stable) problems.push(r.current ? `HEAD is at ${r.current}, not a stable vX.Y.Z release` : "HEAD is not at a release tag");
  if (origin.kind !== "tag") problems.push(`${unknownLatest(origin)}, so the latest release is unknown`);
  if (r.stable && r.newer) {
    problems.push(`a newer stable release ${r.latest} exists (installed ${r.current})`);
    remedy.push(updateCommand(target));
  }
  const { job: owner } = install;
  if (owner.owner === "foreign") {
    problems.push(`${LABEL} is loaded from another plist, ${owner.path}`);
    remedy.push(`launchctl bootout ${job()}, then launchctl bootstrap ${domain()} ${quote(install.plist)}`);
    return { state: "stopped", ...found };
  }
  if (owner.owner === "unloaded") {
    problems.push(`Doop is stopped: ${LABEL} is not loaded`);
    remedy.push(`launchctl bootstrap ${domain()} ${quote(install.plist)}`);
    return { state: "stopped", ...found };
  }
  if (!owner.pid) {
    problems.push(`${LABEL} is loaded but not running`);
    remedy.push(`launchctl kickstart -k ${job()}`);
    return { state: "stopped", ...found };
  }
  const addresses = listener(owner.pid);
  const loopbackOnly = addresses.length > 0 && addresses.every((a) => LOOPBACK.has(host(a)));
  if (!loopbackOnly) {
    problems.push(addresses.length ? `Doop listens on ${addresses.join(", ")}, not only on loopback` : "Doop has no TCP listener");
    if (addresses.length) remedy.push(`set HOST=127.0.0.1 in the env file that ${install.plist} passes with --env-file, then launchctl kickstart -k ${job()}`);
  }
  const h = health(addresses);
  if (!h.ok) problems.push(unhealthy(h));
  return { state: "running", listener: { addresses, loopbackOnly }, health: h, ...found };
}

function printReport(r: Report) {
  console.log(`Doop: ${words(r.state)}${r.plist ? ` (plist ${r.plist})` : ""}${r.dir ? `, install ${r.dir}` : ""}`);
  if (r.state === "running" || r.state === "stopped") {
    const { current, stable, latest, newer } = r.release;
    const latestText = latest === null ? "latest stable release unknown" : newer ? `newer stable release ${latest} available` : `latest stable release ${latest}`;
    console.log(`Release: ${current ?? "no tag"}${stable ? "" : " (not a stable release)"}; ${latestText}`);
  }
  if (r.state === "running") {
    console.log(`Listener: ${r.listener.addresses.join(", ") || "none"}${r.listener.loopbackOnly ? " (loopback only)" : ""}`);
    console.log(`Health: ${r.health.ok ? "ok" : `failed (${r.health.detail})`}`);
  }
  for (const p of r.problems) console.log(`Problem: ${p}`);
  for (const m of r.remedy) console.log(`Remedy: ${m}`);
}

async function waitHealthy(): Promise<Health> {
  let last: Health = { url: "", ok: false, detail: `${LABEL} did not start` };
  for (let attempt = 0; attempt < HEALTH_ATTEMPTS; attempt++) {
    const pid = loadedJob()?.pid;
    if (pid) {
      last = probe(pid);
      if (last.ok) return last;
    }
    await Bun.sleep(1000);
  }
  return last;
}

function externalStorage(envFile: string): string[] {
  const text = readFileSync(envFile, "utf8");
  return EXTERNAL_STORAGE.filter((key) => {
    const value = new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=(.*)$`, "m").exec(text)?.[1];
    return value !== undefined && value.trim().replace(/^(['"])(.*)\1$/, "$2") !== "";
  });
}

async function update(target: Target, say: (line: string) => void): Promise<Outcome> {
  const resolved = resolveInstall(target);
  if ("report" in resolved) {
    const { state, problems, remedy } = resolved.report;
    throw new Error(`cannot update: Doop is ${words(state)}. ${problems.join("; ")}${remedy.length ? `. Remedy: ${remedy.join("; ")}` : ""}`);
  }
  const { install } = resolved;
  const { dir, plist, job: owner } = install;
  if (owner.owner === "foreign") throw new Error(`${LABEL} is loaded from ${owner.path}, not ${plist}; refusing to replace another Doop install's job`);
  if (git(dir, "status", "--porcelain", "--untracked-files=no").stdout.trim()) throw new Error(`${dir} has tracked changes; commit or stash them before updating`);
  if (install.envFile && !existsSync(install.envFile)) throw new Error(`the env file ${install.envFile} named in ${plist} does not exist; Doop was not changed`);
  const external = install.envFile ? externalStorage(install.envFile) : [];
  if (external.length) throw new Error(`${install.envFile} sets ${external.join(" and ")}, so Doop keeps data outside ${join(dir, "data")} and the backup would miss it; Doop was not changed`);
  const backupRoot = resolve(process.env.DOOP_BACKUP_DIR || join(homedir(), ".local", "share", "doop-backups"));
  if (inside(backupRoot, dir)) throw new Error(`the backup directory ${backupRoot} is inside the install ${dir}; set DOOP_BACKUP_DIR outside it. Doop was not changed`);
  const origin = latestStable(dir);
  const r = release(dir, origin);
  if (!r.stable) throw new Error(`HEAD in ${dir} is ${r.current ? `at ${r.current}, not a stable vX.Y.Z release` : "not at a release tag"}, so a downgrade cannot be ruled out`);
  if (origin.kind !== "tag") throw new Error(`${unknownLatest(origin)}; Doop was not changed`);
  const { current } = r;
  const latest = origin.tag;
  if (compare(latest, current) < 0) throw new Error(`refusing to downgrade from ${current} to ${latest}`);
  if (!Bun.which("bun")) throw new Error("bun is not on PATH; Doop was not changed");

  if (latest === current) {
    if (owner.owner === "ours" && owner.pid && probe(owner.pid).ok) {
      say(`Doop ${current} is the newest stable release and is running.`);
      return { result: "unchanged", release: current };
    }
    if (owner.owner === "ours") run(["launchctl", "bootout", job()]);
    const started = run(["launchctl", "bootstrap", domain(), plist]);
    if (started.code !== 0) throw new Error(`launchctl bootstrap failed: ${started.stderr.trim()}`);
    const h = await waitHealthy();
    if (!h.ok) throw new Error(`Doop ${current} started but ${unhealthy(h)}`);
    say(`Doop ${current} is the newest stable release and is running again.`);
    return { result: "started", release: current };
  }

  const fetched = git(dir, "fetch", "origin", `refs/tags/${latest}:refs/tags/${latest}`);
  if (fetched.code !== 0) throw new Error(`git fetch of ${latest} failed; Doop was not changed: ${fetched.stderr.trim()}`);
  if (git(dir, "cat-file", "-e", `refs/tags/${latest}:bun.lock`).code !== 0) throw new Error(`${latest} has no bun.lock; Doop was not changed`);
  const data = join(dir, "data");
  if (!existsSync(data)) throw new Error(`${data} does not exist; Doop was not changed`);

  const loaded = owner.owner === "ours";
  if (loaded) {
    const stopped = run(["launchctl", "bootout", job()]);
    if (stopped.code !== 0) throw new Error(`launchctl bootout failed; Doop was not changed: ${stopped.stderr.trim()}`);
    say(`Stopped ${LABEL}.`);
  }
  mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
  const backup = join(mkdtempSync(join(backupRoot, `doop-${current}-`)), "state.tar.gz");
  const members = [data, ...(install.envFile ? [install.envFile] : [])].map((p) => relative("/", p));
  const archived = run(["tar", "-czf", backup, "-C", "/", ...members]);
  if (archived.code !== 0) {
    if (loaded) run(["launchctl", "bootstrap", domain(), plist]);
    throw new Error(`backup failed; the release was not changed${loaded ? " and Doop was started again" : ""}: ${archived.stderr.trim()}`);
  }
  say(`Backup saved: ${backup}`);
  const step = (what: string, result: { code: number; stderr: string }) => {
    if (result.code !== 0) throw new FailedAfterBackup(`${what} failed: ${result.stderr.trim()}`, backup);
  };
  step(`git switch --detach ${latest}`, git(dir, "switch", "--detach", latest));
  step("bun install --frozen-lockfile", run(["bun", "install", "--frozen-lockfile"], { cwd: dir }));
  step("bun run build", run(["bun", "run", "build"], { cwd: dir }));
  step("launchctl bootstrap", run(["launchctl", "bootstrap", domain(), plist]));
  const h = await waitHealthy();
  if (!h.ok) throw new FailedAfterBackup(`Doop ${latest} started but ${unhealthy(h)}`, backup);
  say(`Doop ${latest} is running (was ${current}).`);
  return { result: "updated", from: current, to: latest, backup };
}

async function main(argv: string[]) {
  const [command, ...rest] = argv;
  if (command === "--help" || command === "-h") {
    console.log(USAGE);
    return 0;
  }
  if (command !== "check" && command !== "update") usage(command ? `unknown command ${command}` : "missing command");
  let values: { plist?: string; dir?: string; json?: boolean; help?: boolean };
  try {
    ({ values } = parseArgs({ args: rest, options: { plist: { type: "string" }, dir: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean" } }, strict: true }));
  } catch (error) {
    usage((error as Error).message);
  }
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  if (values.plist && values.dir) usage("give --plist or --dir, not both");
  const target: Target = values.plist ? { kind: "plist", path: resolve(values.plist) } : values.dir ? { kind: "dir", path: resolve(values.dir) } : { kind: "loaded" };

  if (command === "check") {
    const report = check(target);
    if (values.json) console.log(JSON.stringify(report));
    else printReport(report);
    return 0;
  }
  const say = (line: string) => (values.json ? console.error(line) : console.log(line));
  try {
    const outcome = await update(target, say);
    if (values.json) console.log(JSON.stringify(outcome));
    return 0;
  } catch (error) {
    const message = (error as Error).message;
    const backup = error instanceof FailedAfterBackup ? error.backup : null;
    console.error(`Doop update: ${message}${backup ? `\nThe backup is kept at ${backup}.` : ""}`);
    if (values.json) console.log(JSON.stringify(backup ? { error: message, backup } : { error: message }));
    return 1;
  }
}

process.exit(await main(process.argv.slice(2)));
