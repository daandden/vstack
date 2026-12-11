import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "..", "plugin", "skills", "setup-vstack", "scripts", "machine.ts");
const FAKE_OMP = join(import.meta.dir, "support", "fake-omp-machine.ts");
const FAKE_TERN = join(import.meta.dir, "support", "fake-tern-machine.ts");
const TERN_PLUGINS = {
  "vstack-flow": realpathSync(join(import.meta.dir, "..", "plugin", "tern", "vstack-flow")),
  "vstack-clean": realpathSync(join(import.meta.dir, "..", "plugin", "tern", "vstack-clean")),
};
const TERN_IDS = ["vstack-flow", "vstack-clean"] as const;
const TERN_CHECKS = { "vstack-flow": 12, "vstack-clean": 13 } as const;
const CONFIGURED = `modelRoles:
  judge: typesafe/jev-latest
ratchet:
  enabled: true
task:
  isolation:
    enabled: true
worktree:
  clone: true
isolation:
  backend: auto
bash:
  gitGuard: true
`;
const KEY = { TYPESAFE_API_KEY: "fake-typesafe-key" };
const DOOP_SCRIPT = join(import.meta.dir, "..", "plugin", "skills", "doop", "scripts", "doop-service.ts");
const RUN_COMMAND = join(import.meta.dir, "..", "plugin", "skills", "doop", "scripts", "run-command.ts");
const DOOP_PLIST = "/Users/maintainer/doop/.doop-local/design.doop.local.plist";
const DOOP_HEALTHY = {
  state: "running",
  plist: DOOP_PLIST,
  dir: "/Users/maintainer/doop",
  release: { current: "v0.17.0", stable: true, latest: "v0.17.0", newer: false },
  listener: { addresses: ["127.0.0.1:4400"], loopbackOnly: true },
  health: { url: "http://127.0.0.1:4400/healthz", ok: true },
  problems: [],
  remedy: [],
};
const doopReport = (patch: Record<string, unknown>) => ({ ...DOOP_HEALTHY, ...patch });

let dir: string;
let n = 0;
beforeAll(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "vstack-machine-test-")));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Check = { id: number; name: string; status: "ok" | "fail" | "warn" | "note"; detail?: string; remedy?: string };
function machineFixture(options: {
  daemon?: "stopped" | "mismatched";
  ovnfs?: "path" | "config" | "missing" | "invalid-config";
  backend?: string;
  gitGuard?: boolean;
  config?: string;
  credentials?: boolean;
  tern?: "missing" | "foreign" | "correct";
  doop?: Record<string, unknown> | "crash" | "stall" | "service";
} = {}) {
  const root = join(dir, `case-${++n}`);
  const home = join(root, "home");
  const cwd = join(root, "proj");
  const bin = join(root, "bin");
  const configDir = join(home, ".omp", "agent");
  mkdirSync(configDir, { recursive: true });
  mkdirSync(cwd);
  mkdirSync(bin);
  const configPath = join(configDir, "config.yml");
  const config = Bun.YAML.parse(options.config ?? CONFIGURED) as any;
  if (options.backend !== undefined) config.isolation = { backend: options.backend };
  if (options.gitGuard !== undefined) config.bash = { gitGuard: options.gitGuard };
  writeFileSync(join(bin, "omp"), `#!/bin/sh\nexec "${process.execPath}" "${FAKE_OMP}" "$@"\n`, { mode: 0o755 });
  const ovnfs = join(options.ovnfs === "config" ? home : bin, "ovnfs");
  const ovnfsLog = join(root, "ovnfs.log");
  const doopLog = join(root, "doop.log");
  const doopReport = typeof options.doop === "string" ? "" : JSON.stringify(options.doop ?? DOOP_HEALTHY);
  const doopBody = options.doop === "crash" ? "echo 'doop-service crashed' >&2; exit 3"
    : options.doop === "stall" ? `echo "$$" > '${doopLog}.pid'; exec '${process.execPath}' '${join(root, "nested.ts")}'`
    : options.doop === "service" ? `exec '${process.execPath}' "$@"`
    : `printf '%s\\n' '${doopReport}'`;
  writeFileSync(join(bin, "bun"), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${doopLog}'\n${doopBody}\n`, { mode: 0o755 });
  const status = options.daemon === "stopped"
    ? "printf '%s\\n' 'not running' >&2; exit 1"
    : `printf '%s\\n' '${JSON.stringify({ version: 5, build_version: options.daemon === "mismatched" ? "v0.10.0" : "v0.11.0" })}'`;
  if (options.ovnfs !== "missing") {
    writeFileSync(ovnfs, `#!/bin/sh
printf '%s\\n' "$*" >> '${ovnfsLog}'
case "$*" in
  '--json version') printf '%s\\n' '{"version":"v0.11.0"}' ;;
  '--json status') ${status} ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });
  }
  if (options.ovnfs === "config") config.ovnfs = { path: ovnfs };
  if (options.ovnfs === "invalid-config") config.ovnfs = { path: join(root, "missing-ovnfs") };
  writeFileSync(configPath, Bun.YAML.stringify(config));
  const ternDir = join(home, ".config", "tern", "plugins");
  if (options.tern) {
    writeFileSync(join(bin, "tern"), `#!/bin/sh\nexec "${process.execPath}" "${FAKE_TERN}" "$@"\n`, { mode: 0o755 });
    mkdirSync(ternDir, { recursive: true });
    writeFileSync(join(ternDir, "other-plugin.path"), "/other/plugin\n");
    if (options.tern !== "missing") {
      for (const id of TERN_IDS) writeFileSync(join(ternDir, `${id}.path`), `${options.tern === "correct" ? TERN_PLUGINS[id] : `/old/tern-plugins/${id}`}\n`);
    }
  }
  const invoke = (args: string[] = ["--json"], extraEnv: Record<string, string> = {}) => {
    const env = { PATH: bin, HOME: home, TERM: "dumb", ...(options.credentials === false ? {} : KEY), ...extraEnv };
    const r = Bun.spawnSync([process.execPath, SCRIPT, ...args], { cwd, env, stdout: "pipe", stderr: "pipe" });
    return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
  };
  const readConfig = () => Bun.YAML.parse(readFileSync(configPath, "utf8")) as any;
  const checks = (): Check[] => JSON.parse(invoke().stdout).checks;
  const ovnfsCalls = () => existsSync(ovnfsLog) ? readFileSync(ovnfsLog, "utf8").trim().split("\n") : [];
  const writes = () => {
    const file = join(configDir, "writes.jsonl");
    return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];
  };
  const ternWrites = () => {
    const file = join(ternDir, "writes.jsonl");
    return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line)) : [];
  };
  const ternPlugins = () => {
    const r = Bun.spawnSync([process.execPath, FAKE_TERN, "plugin", "list", "--json"], { env: { HOME: home } });
    expect(r.exitCode).toBe(0);
    return JSON.parse(r.stdout.toString()).plugins;
  };
  const doopCalls = () => existsSync(doopLog) ? readFileSync(doopLog, "utf8").trim().split("\n") : [];
  return { root, home, cwd, bin, configPath, ovnfs, invoke, readConfig, checks, ovnfsCalls, writes, ternWrites, ternPlugins, doopCalls };
}

const problems = (checks: Check[]) => checks.filter((c) => c.status === "fail" || c.status === "warn").map((c) => [c.id, c.status]);

test("a configured machine passes all required checks and never prints credentials", () => {
  const f = machineFixture();
  const r = f.invoke();
  expect(r.code).toBe(0);
  expect(problems(JSON.parse(r.stdout).checks)).toEqual([]);
  expect(f.checks().find((c) => c.id === 4)?.status).toBe("note");
  expect(r.stdout).not.toContain(KEY.TYPESAFE_API_KEY);
  const text = f.invoke([]);
  expect(text.code).toBe(0);
  expect(text.stdout.split("\n").filter(Boolean)).toHaveLength(2);
  expect(f.writes()).toEqual([]);
});

test("the machine CLI reports missing ovnfs as a required failure without changing settings", () => {
  const f = machineFixture({ ovnfs: "missing" });
  const before = readFileSync(f.configPath, "utf8");
  const r = f.invoke();
  expect(r.code).toBe(1);
  expect(f.checks().find((c) => c.name === "ovnfs")).toMatchObject({ status: "fail", remedy: expect.stringContaining("ovnfs") });
  expect(readFileSync(f.configPath, "utf8")).toBe(before);
  expect(f.writes()).toEqual([]);
});

test.each(["path", "config"] as const)("the machine CLI finds ovnfs through %s", (ovnfs) => {
  const f = machineFixture({ ovnfs });
  expect(f.invoke().code).toBe(0);
  const checks = f.checks();
  expect(checks).toContainEqual({ id: 9, name: "ovnfs", status: "ok" });
  expect(checks).toContainEqual({ id: 10, name: "isolation backend", status: "ok" });
  expect(checks).toContainEqual({ id: 14, name: "ovnfs build", status: "ok" });
});

test.each(["path", "config"] as const)("the machine CLI names the %s executable in the build mismatch remedy", ovnfs => {
  const f = machineFixture({ daemon: "mismatched", ovnfs });
  const r = f.invoke();
  expect(r.code).toBe(1);
  const { checks } = JSON.parse(r.stdout);
  expect(problems(checks)).toEqual([[14, "fail"]]);
  expect(checks.find((c: Check) => c.id === 14)).toMatchObject({
    detail: expect.stringMatching(/CLI.*v0\.11\.0.*daemon.*v0\.10\.0/),
    remedy: `run ${f.ovnfs} restart`,
  });
  expect(f.ovnfsCalls().sort()).toEqual(["--json status", "--json version"]);
  expect(f.writes()).toEqual([]);
});

test("the machine CLI reports a stopped ovnfs daemon separately from a build mismatch", () => {
  const f = machineFixture({ daemon: "stopped" });
  const r = f.invoke();
  expect(r.code).toBe(1);
  const { checks } = JSON.parse(r.stdout);
  expect(problems(checks)).toEqual([[14, "fail"]]);
  expect(checks.find((c: Check) => c.id === 14)?.detail).toContain("not running");
  expect(r.stdout).not.toContain("ovnfs restart");
  expect(f.ovnfsCalls()).toContain("--json status");
  expect(f.ovnfsCalls().every(call => call === "--json status" || call === "--json version")).toBe(true);
  expect(f.writes()).toEqual([]);
});

test("an invalid configured ovnfs executable fails even when PATH has another binary", () => {
  const f = machineFixture({ ovnfs: "invalid-config" });
  expect(f.invoke().code).toBe(1);
  expect(f.checks().find((c) => c.name === "ovnfs")?.status).toBe("fail");
});

test("the machine CLI changes a non-auto backend only when its setter is explicitly selected", () => {
  const f = machineFixture({ backend: "apfs" });
  const before = readFileSync(f.configPath, "utf8");
  expect(f.invoke().code).toBe(1);
  expect(f.checks().find((c) => c.name === "isolation backend")).toMatchObject({ status: "fail", remedy: expect.stringContaining("auto") });
  expect(readFileSync(f.configPath, "utf8")).toBe(before);
  expect(f.writes()).toEqual([]);
  expect(f.invoke(["--set", "isolation"]).code).toBe(0);
  expect(f.readConfig().isolation.backend).toBe("apfs");
  expect(f.invoke(["--set", "backend"]).code).toBe(0);
  expect(f.readConfig().isolation.backend).toBe("auto");
  expect(f.writes()).toEqual([["task.isolation.enabled", "true"], ["isolation.backend", "auto"]]);
  expect(f.invoke().code).toBe(0);
});

test("the machine CLI offers gitGuard without writing it and sets only an explicitly selected gitGuard", () => {
  const f = machineFixture({ gitGuard: false });
  const before = readFileSync(f.configPath, "utf8");
  expect(f.invoke().code).toBe(0);
  expect(f.checks().find((c) => c.name === "bash.gitGuard")).toMatchObject({ status: "warn" });
  expect(readFileSync(f.configPath, "utf8")).toBe(before);
  expect(f.writes()).toEqual([]);
  expect(f.invoke(["--set", "backend"]).code).toBe(0);
  expect(f.readConfig().bash.gitGuard).toBe(false);
  expect(f.invoke(["--set", "gitGuard"]).code).toBe(0);
  expect(f.readConfig().bash.gitGuard).toBe(true);
  expect(f.writes()).toEqual([["isolation.backend", "auto"], ["bash.gitGuard", "true"]]);
  expect(f.checks().find((c) => c.name === "bash.gitGuard")?.status).toBe("ok");
});

test("unconfigured required settings fail and optional settings warn without any writes", () => {
  const f = machineFixture({ config: `worktree:\n  clone: false\neval:\n  py: false\ndisabledExtensions:\n  - extension-module:vstack\n` });
  const before = readFileSync(f.configPath, "utf8");
  expect(f.invoke().code).toBe(1);
  expect(problems(f.checks())).toEqual([[2, "fail"], [4, "fail"], [5, "warn"], [6, "fail"], [7, "fail"], [8, "warn"], [11, "warn"]]);
  expect(f.checks().find(c => c.id === 7)).toMatchObject({
    status: "fail", detail: expect.stringMatching(/\/wt.*PR checkouts/),
    remedy: expect.stringContaining("worktree.clone"),
  });
  for (const check of f.checks()) if (check.status === "fail" || check.status === "warn") expect(check.remedy).toBeTruthy();
  expect(readFileSync(f.configPath, "utf8")).toBe(before);
  expect(f.writes()).toEqual([]);
});

test("explicit setters preserve unrelated settings and model roles", () => {
  const f = machineFixture({ config: `modelRoles:\n  default: smoke/smoke-model\ntask:\n  agentModelOverrides:\n    reviewer: smoke/reviewer-model\ntheme:\n  dark: catppuccin-mocha\n` });
  expect(f.invoke(["--set", "judge", "isolation", "clone", "ratchet", "backend", "gitGuard"]).code).toBe(0);
  expect(f.readConfig()).toEqual({
    modelRoles: { default: "smoke/smoke-model", judge: "typesafe/jev-latest" },
    task: { agentModelOverrides: { reviewer: "smoke/reviewer-model" }, isolation: { enabled: true } },
    theme: { dark: "catppuccin-mocha" },
    worktree: { clone: true }, ratchet: { enabled: true }, isolation: { backend: "auto" }, bash: { gitGuard: true },
  });
  expect(f.invoke().code).toBe(0);
});

test("disabled optional Ratchet warns, passes, and stays disabled until selected", () => {
  const f = machineFixture({ config: CONFIGURED.replace("ratchet:\n  enabled: true", "ratchet:\n  enabled: false") });
  expect(f.invoke().code).toBe(0);
  expect(problems(f.checks())).toEqual([[8, "warn"]]);
  expect(f.readConfig().ratchet.enabled).toBe(false);
  expect(f.writes()).toEqual([]);
});

test("agent model overrides and other judge providers are notes, not failures", () => {
  const f = machineFixture({ config: CONFIGURED.replace("typesafe/jev-latest", "openrouter/decisions-model").replace("task:\n", "task:\n  agentModelOverrides:\n    vstack-explorer: smoke/smoke-model\n    reviewer: smoke/other-model\n"), credentials: false });
  expect(f.invoke().code).toBe(0);
  expect(f.checks().filter((c) => c.status === "note").map((c) => c.id)).toEqual([2, 3, 4]);
  expect(problems(f.checks())).toEqual([]);
});

test.each([
  [" openrouter/typesafe-ai/jev-1.13 , typesafe/jev-1.13.0 ", 0],
  [" typesafe/jev-1.13.0 , openrouter/decisions-model ", 1],
  ["typesafe/jev-latest", 1],
])("the first judge candidate's provider controls credentials for %s", (judge, code) => {
  const f = machineFixture({ config: CONFIGURED.replace("typesafe/jev-latest", JSON.stringify(judge)), credentials: false });
  expect(f.invoke().code).toBe(code);
  expect(f.checks().find((c) => c.id === 1)?.status).toBe(code ? "fail" : "ok");
});

test("an unavailable Python interpreter warns without failing the machine", () => {
  const f = machineFixture();
  const r = f.invoke(["--json"], { FAKE_OMP_PYTHON_FAIL: "1" });
  expect(r.code).toBe(0);
  expect(problems(JSON.parse(r.stdout).checks)).toEqual([[5, "warn"]]);
});

test("usage errors and a missing omp exit 2 without writing settings", () => {
  const f = machineFixture();
  for (const args of [["--extension-loaded", "yes"], ["--set", "everything"], ["--set"], ["--set", "backend", "everything"]]) {
    expect(f.invoke(args).code).toBe(2);
  }
  expect(f.invoke(["--json"], { PATH: join(dir, "empty-path") }).code).toBe(2);
  expect(f.writes()).toEqual([]);
});

test.each(TERN_IDS)("a missing Tern %s link warns with a link remedy without writing", (id) => {
  const f = machineFixture({ tern: "missing" });
  const r = f.invoke();
  expect(r.code).toBe(0);
  expect(JSON.parse(r.stdout).checks.find((c: Check) => c.name === `Tern ${id}`)).toMatchObject({
    id: TERN_CHECKS[id],
    status: "warn",
    remedy: expect.stringContaining(`tern plugin link '${TERN_PLUGINS[id]}'`),
  });
  expect(f.ternWrites()).toEqual([]);
  expect(f.ternPlugins()).toEqual([{ id: "other-plugin", path: "/other/plugin" }]);
});

test.each(["missing", "foreign"] as const)("the Tern setter replaces %s links only when selected and preserves other plugins", (tern) => {
  const f = machineFixture({ tern });
  const before = f.ternPlugins();
  expect(f.checks().filter(c => c.id === 12 || c.id === 13).map(c => c.status)).toEqual(["warn", "warn"]);
  expect(f.ternWrites()).toEqual([]);
  expect(f.invoke(["--set", "backend"]).code).toBe(0);
  expect(f.ternPlugins()).toEqual(before);
  expect(f.ternWrites()).toEqual([]);
  const r = f.invoke(["--set", "tern", "tern"]);
  expect(r.code).toBe(0);
  expect(r.stdout).toContain("SET Tern vstack-flow");
  expect(r.stdout).toContain("SET Tern vstack-clean");
  expect(f.ternPlugins()).toEqual([
    { id: "other-plugin", path: "/other/plugin" },
    { id: "vstack-clean", path: TERN_PLUGINS["vstack-clean"] },
    { id: "vstack-flow", path: TERN_PLUGINS["vstack-flow"] },
  ]);
  expect(f.ternWrites()).toEqual(TERN_IDS.flatMap(id => [
    ...(tern === "foreign" ? [["unlink", id]] : []),
    ["link", TERN_PLUGINS[id]],
  ]));
  expect(f.checks().filter(c => c.id === 12 || c.id === 13).map(c => c.status)).toEqual(["ok", "ok"]);
});

test("Tern passes when both plugins link the installed vstack copies and changes nothing", () => {
  const f = machineFixture({ tern: "correct" });
  expect(f.invoke().code).toBe(0);
  for (const id of TERN_IDS) {
    expect(f.checks().find(c => c.id === TERN_CHECKS[id])).toMatchObject({ name: `Tern ${id}`, status: "ok" });
    expect(f.ternPlugins()).toContainEqual({ id, path: TERN_PLUGINS[id] });
  }
  expect(f.ternWrites()).toEqual([]);
  expect(f.writes()).toEqual([]);
});

test("without Tern the machine CLI omits the plugin check and refuses its setter before writing", () => {
  const f = machineFixture();
  const r = f.invoke();
  expect(r.code).toBe(0);
  expect(JSON.parse(r.stdout).checks.some((c: Check) => c.id === 12 || c.name.includes("Tern"))).toBe(false);
  expect(f.invoke([]).stdout).not.toContain("Tern");
  const setter = f.invoke(["--set", "backend", "tern"]);
  expect(setter.code).toBe(2);
  expect(setter.stderr).toContain("tern is not on PATH");
  expect(f.writes()).toEqual([]);
  expect(f.ternWrites()).toEqual([]);
});

test("local Doop passes when the Doop Utility reports it running, loopback-only, healthy, and at the newest stable release", () => {
  const f = machineFixture();
  const r = f.invoke();
  expect(r.code).toBe(0);
  expect(JSON.parse(r.stdout).checks.find((c: Check) => c.id === 15)).toEqual({ id: 15, name: "local Doop", status: "ok" });
  expect(f.doopCalls()).toEqual([`${DOOP_SCRIPT} check --json`]);
});

test.each([
  ["stopped", doopReport({ state: "stopped", listener: undefined, health: undefined, problems: ["Doop is stopped"], remedy: [`launchctl bootstrap gui/501 ${DOOP_PLIST}`] })],
  ["missing", { state: "missing", plist: "/nowhere/design.doop.local.plist", dir: null, problems: ["no Doop launchd plist"], remedy: ["check the path"] }],
  ["not-found", { state: "not-found", plist: null, dir: null, problems: ["no job is loaded"], remedy: ["pass --plist"] }],
  ["not-supported", { state: "not-supported", plist: null, dir: null, problems: ["no launchd"], remedy: [] }],
  ["exposed", doopReport({ listener: { addresses: ["0.0.0.0:4400"], loopbackOnly: false }, problems: ["not only on loopback"], remedy: ["set HOST=127.0.0.1"] })],
  ["unhealthy", doopReport({ health: { url: "http://127.0.0.1:4400/healthz", ok: false, detail: "curl exited 7" }, problems: ["/healthz did not answer"] })],
  ["not at a stable release", doopReport({ release: { current: null, stable: false, latest: "v0.18.0", newer: null }, problems: ["HEAD is not at a release tag"] })],
  ["newer release", doopReport({ release: { current: "v0.17.0", stable: true, latest: "v0.18.0", newer: true }, problems: ["a newer stable release v0.18.0 exists"] })],
  ["latest unknown", doopReport({ release: { current: "v0.17.0", stable: true, latest: null, newer: null }, problems: ["latest release is unknown"] })],
  ["running with another reported problem", doopReport({ problems: ["an unlisted problem"] })],
  ["unknown state", doopReport({ state: "exploded" })],
  ["crash", "crash" as const],
])("a %s Doop warns with a remedy and never fails the machine", (_case, doop) => {
  const f = machineFixture({ doop });
  const r = f.invoke();
  expect(r.code).toBe(0);
  const check = JSON.parse(r.stdout).checks.find((c: Check) => c.id === 15);
  expect(check).toMatchObject({ id: 15, name: "local Doop", status: "warn" });
  expect(check.detail.length).toBeGreaterThan(0);
  expect(check.remedy.length).toBeGreaterThan(0);
  expect(problems(JSON.parse(r.stdout).checks)).toEqual([[15, "warn"]]);
  expect(f.invoke([]).stdout).toContain("WARN 15 local Doop: ");
});

test("without a path or loaded job, the not-found remedy names machine.ts's path flags", () => {
  const f = machineFixture({ doop: { state: "not-found", plist: null, dir: null, problems: ["no job is loaded"], remedy: ["pass --plist"] } });
  const remedy = f.checks().find((c) => c.id === 15)?.remedy ?? "";
  expect(remedy).toContain("--doop-plist");
  expect(remedy).toContain("--doop-dir");
});

const processExists = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    return false;
  }
};

test("a stalled lsof cannot outlive the real Doop check", () => {
  const f = machineFixture({ doop: "service" });
  const plist = join(f.root, "fixture.plist");
  const pidFile = join(f.root, "lsof.pid");
  writeFileSync(plist, JSON.stringify({ WorkingDirectory: f.cwd, ProgramArguments: ["bun", "server/index.ts"] }));
  const stub = (name: string, body: string) => writeFileSync(join(f.bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  stub("launchctl", `printf '%s\\n' 'path = ${plist}' 'pid = 4242'`);
  stub("plutil", `exec '${Bun.which("cat")}' "$5"`);
  stub("git", `case "$3" in
    rev-parse) echo true ;;
    describe) echo v0.17.0 ;;
    ls-remote) printf 'fixture\\trefs/tags/v0.17.0\\n' ;;
    *) exit 2 ;;
  esac`);
  stub("lsof", `echo "$$" > '${pidFile}'; trap '' TERM; exec '${Bun.which("sleep")}' 40`);
  const started = performance.now();
  try {
    const r = f.invoke(["--json"]);
    const elapsed = performance.now() - started;
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout).checks.find((c: Check) => c.id === 15)).toMatchObject({ status: "warn" });
    expect(processExists(Number(readFileSync(pidFile, "utf8")))).toBe(false);
    expect(elapsed).toBeLessThan(20_000);
  } finally {
    if (existsSync(pidFile)) {
      const pid = Number(readFileSync(pidFile, "utf8"));
      if (processExists(pid)) process.kill(pid, "SIGKILL");
    }
  }
}, 30_000);

test("the Doop deadline warns and stops even a separately detached probe", () => {
  const f = machineFixture({ doop: "stall" });
  const probePid = join(f.root, "probe.pid");
  writeFileSync(join(f.root, "nested.ts"), `
    import { runCommand } from ${JSON.stringify(RUN_COMMAND)};
    await runCommand(["/bin/sh", "-c", ${JSON.stringify(`echo "$$" > '${probePid}'; trap '' TERM; exec '${Bun.which("sleep")}' 40`)}], { timeout: 40_000 });
  `);
  const started = performance.now();
  try {
    const r = f.invoke(["--json"]);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(20_000);
    expect(elapsed).toBeLessThan(30_000);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout).checks.find((c: Check) => c.id === 15)).toMatchObject({
      id: 15, name: "local Doop", status: "warn", detail: expect.stringContaining("did not finish within 20 seconds"),
    });
    expect(processExists(Number(readFileSync(join(f.root, "doop.log.pid"), "utf8")))).toBe(false);
    const pid = readFileSync(probePid, "utf8").trim();
    const state = Bun.spawnSync(["/bin/ps", "-o", "state=", "-p", pid]).stdout.toString().trim();
    expect(state === "" || state.startsWith("Z")).toBe(true);
  } finally {
    if (existsSync(probePid)) {
      const pid = Number(readFileSync(probePid, "utf8"));
      if (processExists(pid)) process.kill(pid, "SIGKILL");
    }
  }
}, 35_000);

test.each([
  ["--doop-plist", DOOP_PLIST, "--plist"],
  ["--doop-dir", "/Users/maintainer/doop", "--dir"],
] as const)("%s reaches the Doop Utility's check and its update remedy", (flag, path, scriptFlag) => {
  const f = machineFixture({ doop: doopReport({ release: { current: "v0.17.0", stable: true, latest: "v0.18.0", newer: true }, problems: ["a newer stable release v0.18.0 exists"], remedy: [`bun '${DOOP_SCRIPT}' update ${scriptFlag} '${path}'`] }) });
  const r = f.invoke(["--json", flag, path]);
  expect(r.code).toBe(0);
  expect(f.doopCalls()).toEqual([`${DOOP_SCRIPT} check --json ${scriptFlag} ${path}`]);
  const remedy = JSON.parse(r.stdout).checks.find((c: Check) => c.id === 15).remedy as string;
  expect(remedy).toMatch(new RegExp(`doop-service\\.ts'? update ${scriptFlag} '?${path.replaceAll(".", "\\.")}'?`));
  expect(f.invoke([flag, path]).code).toBe(0);
});

test("Doop path flags are exclusive and need a value", () => {
  const f = machineFixture();
  for (const args of [["--doop-plist", DOOP_PLIST, "--doop-dir", "/Users/maintainer/doop"], ["--json", "--doop-plist"], ["--doop-dir"]]) {
    expect(f.invoke(args).code).toBe(2);
  }
  expect(f.doopCalls()).toEqual([]);
});
