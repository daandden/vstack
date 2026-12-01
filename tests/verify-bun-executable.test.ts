import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { writeExecutable } from "./support/executable.ts";

const checkout = resolve(import.meta.dir, "..");
const scripts = join(checkout, ".omp/skills/verify-vstack/scripts");
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

type Call = { home: string; args: string };
type OmpCall = { args: string[]; home: string; exit: number; bun: string };

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "verify-bun-"));
  dirs.push(root);
  const bin = join(root, "bin"), caller = join(root, "caller");
  const sentinelLog = join(root, "sentinel.log"), ompLog = join(root, "omp.log");
  mkdirSync(bin); mkdirSync(caller);
  writeExecutable(join(bin, "bun"), "sh", `
printf '%s\\t%s\\n' "$HOME" "$(printf '%s ' "$@" | tr '\\n' ' ')" >> '${sentinelLog}'
[ "$HOME" = '${caller}' ] && exec '${process.execPath}' "$@"
echo "sentinel: bun called with HOME=$HOME" >&2
exit 97`);
  writeExecutable(join(bin, "omp"), "bun", `
    const { appendFileSync } = await import("node:fs");
    const args = Bun.argv.slice(2);
    if (args[0] === "--version") { console.log("omp/19.3.0"); process.exit(0); }
    if (args[0] === "plugin" && args[1] === "list") { console.log("fixture plugins"); process.exit(0); }
    const probe = Bun.spawnSync(["bun", "-p", "process.execPath"], { env: process.env, stdout: "pipe", stderr: "pipe" });
    appendFileSync(${JSON.stringify(ompLog)}, JSON.stringify({ args, home: process.env.HOME, exit: probe.exitCode, bun: probe.stdout.toString().trim() }) + "\\n");
    console.error("fixture omp stops here");
    process.exit(1);
  `);
  const env = { PATH: `${bin}:${process.env.PATH}`, HOME: caller, TERM: "dumb", TMPDIR: root, PYTHONDONTWRITEBYTECODE: "1" };
  const sentinelCalls = (): Call[] => existsSync(sentinelLog)
    ? readFileSync(sentinelLog, "utf8").trim().split("\n").map(line => { const [home, args] = line.split("\t"); return { home, args }; })
    : [];
  const ompCalls = (): OmpCall[] => readFileSync(ompLog, "utf8").trim().split("\n").map(line => JSON.parse(line));
  return { root, bin, caller, env, sentinelCalls, ompCalls };
}

test("the RPC drive hands omp's children the real Bun executable under the disposable HOME", () => {
  const { root, caller, env, sentinelCalls, ompCalls } = fixture();
  const run = join(root, "run");
  const proc = Bun.spawnSync([process.execPath, join(scripts, "drive.ts"), "--plugin", join(checkout, "plugin"), "--run", run,
    "--name", "bun-executable", '{"type":"get_state"}'], { cwd: root, env, stdout: "pipe", stderr: "pipe" });
  expect(proc.exitCode).toBe(1);
  expect(proc.stderr.toString()).toContain("omp plugin link failed");
  expect(sentinelCalls().filter(call => call.home !== caller)).toEqual([]);
  expect(ompCalls()).toEqual([{ args: ["plugin", "link", join(checkout, "plugin")], home: join(run, "data", "home"), exit: 0, bun: process.execPath }]);
}, 60_000);

function runPython(root: string, env: Record<string, string>) {
  const run = join(root, "run");
  mkdirSync(run);
  const proc = Bun.spawnSync(["python3", join(scripts, "flow-questions-tui.py"), "--checkout", checkout, "--run", run, "--case", "native"],
    { cwd: root, env, stdout: "pipe", stderr: "pipe" });
  return { run, proc };
}

test("the Python TUI driver stages, records, and launches with the real Bun executable", () => {
  const { root, caller, env, sentinelCalls, ompCalls } = fixture();
  const { run, proc } = runPython(root, env);
  const out = join(run, "flow-questions-native");
  expect(sentinelCalls().filter(call => call.home !== caller)).toEqual([]);
  expect(proc.exitCode).toBe(1);
  const summary = JSON.parse(readFileSync(join(out, "summary.json"), "utf8"));
  expect(summary.ok).toBe(false);
  expect(summary.cleanup.ok).toBe(true);
  const identity = JSON.parse(readFileSync(join(out, "identity.json"), "utf8"));
  expect(identity.bun).toBe(process.execPath);
  expect(identity.env.PATH.split(":")[0]).toBe(dirname(process.execPath));
  const launch = ompCalls().filter(call => call.args.includes("--no-title"));
  expect(launch.map(({ home, exit, bun }) => ({ home, exit, bun }))).toEqual([{ home: identity.home, exit: 0, bun: process.execPath }]);
}, 120_000);

test("the Python TUI driver creates no run data when the caller's Bun cannot report its executable", () => {
  const { root, bin, env } = fixture();
  writeExecutable(join(bin, "bun"), "sh", "exit 97");
  const { run, proc } = runPython(root, env);
  expect(proc.exitCode).not.toBe(0);
  expect(readdirSync(run)).toEqual([]);
  expect(readdirSync(root).filter(name => name.startsWith("vstack-verify-"))).toEqual([]);
}, 60_000);
