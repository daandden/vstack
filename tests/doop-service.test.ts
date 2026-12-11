import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "..", "plugin", "skills", "doop", "scripts", "doop-service.ts");
const GIT = Bun.which("git")!;
const TAR = Bun.which("tar")!;
const UID = process.getuid!();
const JOB = `gui/${UID}/design.doop.local`;

const ORIGIN_TAGS = ["v0.17.0", "v0.18.0", "v0.20.9", "v0.100.0", "v1.0.0-rc.1", "desktop-v9.0.0", "ios-v9.0.0"];
const LATEST = "v0.100.0";

let dir: string;
let origin: string;
let n = 0;

const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync([GIT, ...args], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", HOME: dir } });
  if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString()}`);
  return r.stdout.toString().trim();
};

beforeAll(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "vstack-doop-service-test-")));
  writeFileSync(join(dir, ".gitconfig"), "[user]\n\tname = Fixture\n\temail = fixture@example.com\n[init]\n\tdefaultBranch = main\n[advice]\n\tdetachedHead = false\n");
  const work = join(dir, "origin-work");
  mkdirSync(work);
  git(work, "init", "-q");
  writeFileSync(join(work, ".gitignore"), "data/\n.doop-local/\n");
  writeFileSync(join(work, "shared.txt"), "same in every release\n");
  for (const tag of ORIGIN_TAGS) {
    writeFileSync(join(work, "bun.lock"), `{"release":"${tag}"}\n`);
    writeFileSync(join(work, "VERSION"), `${tag}\n`);
    git(work, "add", "-A");
    git(work, "commit", "-qm", tag);
    git(work, "tag", tag);
  }
  origin = join(dir, "origin.git");
  git(dir, "clone", "-q", "--bare", work, origin);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Options = {
  job?: "loaded" | "unloaded";
  at?: string;
  listener?: string;
  launchd?: boolean;
  program?: string;
};

function install(options: Options = {}) {
  const root = join(dir, `case-${++n}`);
  const home = join(root, "home");
  const bin = join(root, "bin");
  const state = join(root, "state");
  const doop = join(root, "doop");
  mkdirSync(home, { recursive: true });
  mkdirSync(bin);
  mkdirSync(state);
  git(root, "clone", "-q", "--no-tags", origin, doop);
  const at = options.at ?? "v0.17.0";
  git(doop, "fetch", "-q", "origin", `refs/tags/${at}:refs/tags/${at}`);
  git(doop, "switch", "-q", "--detach", at);
  mkdirSync(join(doop, "data", "pg"), { recursive: true });
  writeFileSync(join(doop, "data", "pg", "PG_VERSION"), "17\n");
  mkdirSync(join(doop, "data", "uploads"));
  writeFileSync(join(doop, "data", "uploads", "logo.png"), "png-bytes");
  mkdirSync(join(doop, ".doop-local"));
  const envFile = join(doop, ".doop-local", ".env");
  writeFileSync(envFile, "BETTER_AUTH_SECRET=fixture-secret\n");
  const plist = join(doop, ".doop-local", "design.doop.local.plist");
  writeFileSync(plist, JSON.stringify({
    Label: "design.doop.local",
    ProgramArguments: [options.program ?? "/usr/local/bin/node", `--env-file=${envFile}`, "server/index.ts"],
    WorkingDirectory: doop,
    RunAtLoad: true,
  }));

  const log = join(root, "calls.log");
  writeFileSync(join(state, "job"), options.job === "loaded" ? plist : "");
  writeFileSync(join(state, "listener"), options.listener ?? "127.0.0.1:4400");
  const stub = (name: string, body: string) => writeFileSync(join(bin, name), `#!/bin/sh\nprintf '%s\\n' "${name} $*" >> '${log}'\n${body}\n`, { mode: 0o755 });
  if (options.launchd !== false) {
    stub("launchctl", `case "$1" in
  print)
    plist=$(cat '${state}/job')
    if [ -z "$plist" ]; then echo "Could not find service \\"design.doop.local\\" in domain for user gui: ${UID}" >&2; exit 113; fi
    printf '%s\\n' "${JOB} = {" "	active count = 1" "	path = $plist" "	state = running" "	pid = 4242" "}" ;;
  bootout) : > '${state}/job' ;;
  bootstrap)
    [ ! -e '${state}/fail-bootstrap' ] || { echo "fixture bootstrap refused" >&2; exit 65; }
    '${GIT}' -C '${doop}' describe --tags --exact-match HEAD >> '${state}/bootstrap-tags'
    printf '%s' "$3" > '${state}/job' ;;
  *) exit 64 ;;
esac`);
    stub("plutil", `exec cat "$5"`);
  }
  stub("lsof", `printf '%s\\n' 'COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME' "node 4242 doop 20u IPv4 0x1 0t0 TCP $(cat '${state}/listener') (LISTEN)"`);
  stub("curl", `[ -e '${state}/unhealthy' ] && exit 7
if [ -e '${state}/unhealthy-once' ] && [ ! -e '${state}/health-probed' ]; then
  : > '${state}/health-probed'
  printf '%s' '{"ok":false}'
  exit 0
fi
printf '%s' '{"ok":true}'`);
  stub("bun", `case "$1" in */doop-service.ts) exec '${process.execPath}' "$@" ;; esac
tag=$(cat VERSION)
printf '%s %s\\n' "$1" "$tag" >> '${state}/release-steps'
if [ -e "${state}/fail-$1-$tag" ]; then
  if [ -n "$RELEASE_DIRTY" ]; then printf 'partial build' > "$RELEASE_DIRTY"; fi
  if [ -n "$LOCK_ROLLBACK" ]; then : > .git/index.lock; fi
  echo "fixture $1 refused at $tag" >&2
  exit 66
fi`);
  stub("git", `[ -e '${state}/fail-fetch' ] && [ "$3" = fetch ] && { echo "fatal: unable to access origin" >&2; exit 128; }
[ -e '${state}/fail-ls-files' ] && [ "$3" = ls-files ] && { echo "fixture ls-files refused" >&2; exit 128; }
[ -e '${state}/slow-ls-remote' ] && [ "$3" = ls-remote ] && exec '${Bun.which("sleep")}' 30
exec '${GIT}' "$@"`);
  stub("tar", `[ ! -e '${state}/fail-tar' ] || { echo "fixture tar refused" >&2; exit 64; }
exec '${TAR}' "$@"`);
  // GNU tar runs gzip from PATH for -z; macOS bsdtar compresses in-process.
  for (const tool of ["cat", "gzip"]) symlinkSync(Bun.which(tool)!, join(bin, tool));

  const backups = join(root, "backups");
  const env: Record<string, string> = { DOOP_BACKUP_DIR: backups };
  const exec = (...args: string[]) => {
    const r = Bun.spawnSync(args, {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
      env: { PATH: bin, HOME: home, GIT_CONFIG_GLOBAL: join(dir, ".gitconfig"), GIT_CONFIG_NOSYSTEM: "1", ...env },
    });
    return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
  };
  const run = (...args: string[]) => exec(process.execPath, SCRIPT, ...args);
  const check = (...args: string[]) => {
    const r = run("check", "--json", ...args);
    expect(r.code).toBe(0);
    return JSON.parse(r.stdout);
  };
  const calls = () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
  const head = () => git(doop, "rev-parse", "HEAD");
  const tagAt = (tag: string) => git(doop, "rev-parse", `refs/tags/${tag}^{commit}`);
  const refs = () => git(doop, "for-each-ref", "--format=%(refname) %(objectname)");
  const job = () => readFileSync(join(state, "job"), "utf8");
  const flag = (name: "fail-fetch" | "fail-ls-files" | "fail-tar" | "fail-bootstrap" | "unhealthy" | "unhealthy-once" | "slow-ls-remote" | `fail-${"install" | "run"}-${string}`) =>
    writeFileSync(join(state, name), "");
  const events = (name: "bootstrap-tags" | "release-steps") => {
    const file = join(state, name);
    return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
  };
  return { root, doop, plist, envFile, backups, env, exec, run, check, calls, head, tagAt, refs, job, flag, events };
}

const steps = (calls: string[]) => calls.flatMap((call) => {
  if (/^git .*\bfetch\b/.test(call)) return ["fetch"];
  if (/^git .*\bswitch\b/.test(call)) return ["switch"];
  if (call.startsWith("launchctl bootout")) return ["bootout"];
  if (call.startsWith("launchctl bootstrap")) return ["bootstrap"];
  if (/^tar .*-c/.test(call)) return ["backup"];
  if (call === "bun install --frozen-lockfile") return ["install"];
  if (call === "bun run build") return ["build"];
  if (/^curl .*\/healthz/.test(call)) return ["healthz"];
  return [];
});

test("check reports a loaded, loopback, healthy Doop at a stable release and the newest stable tag without changing refs", () => {
  const f = install({ job: "loaded" });
  const before = f.refs();
  const report = f.check();
  expect(report.state).toBe("running");
  expect(report.plist).toBe(f.plist);
  expect(report.dir).toBe(f.doop);
  expect(report.release).toEqual({ current: "v0.17.0", stable: true, latest: LATEST, newer: true });
  expect(report.listener).toEqual({ addresses: ["127.0.0.1:4400"], loopbackOnly: true });
  expect(report.health.ok).toBe(true);
  expect(f.refs()).toBe(before);
  expect(f.calls().some((call) => /^git .*\bfetch\b/.test(call))).toBe(false);
  expect(f.calls().some((call) => /^(launchctl (bootout|bootstrap|kickstart)|bun )/.test(call))).toBe(false);
});

test("check at the newest stable release reports no newer release", () => {
  const f = install({ job: "loaded", at: LATEST });
  expect(f.check().release).toEqual({ current: LATEST, stable: true, latest: LATEST, newer: false });
});

test.each(["0.0.0.0:4400", "*:4400", "192.168.1.20:4400"])("check reports a listener on %s as not loopback-only", (address) => {
  const f = install({ job: "loaded", listener: address });
  const report = f.check();
  expect(report.state).toBe("running");
  expect(report.listener).toEqual({ addresses: [address], loopbackOnly: false });
  expect(report.problems.length).toBeGreaterThan(0);
});

test.each(["--plist", "--dir"] as const)("check finds a stopped install through %s, names the start command, and still reports a newer tag", (flag) => {
  const f = install({ job: "unloaded" });
  const before = f.refs();
  const report = f.check(flag, flag === "--plist" ? f.plist : f.doop);
  expect(report.state).toBe("stopped");
  expect(report.plist).toBe(f.plist);
  expect(report.release).toEqual({ current: "v0.17.0", stable: true, latest: LATEST, newer: true });
  expect(report.remedy.join("\n")).toContain(`launchctl bootstrap gui/${UID} ${f.plist}`);
  expect(report.listener).toBeUndefined();
  expect(f.refs()).toBe(before);
});

test("check reports missing for a plist path with nothing there and for a directory that is not a git checkout", () => {
  const f = install({ job: "unloaded" });
  expect(f.check("--plist", join(f.root, "nowhere", "design.doop.local.plist")).state).toBe("missing");
  const plain = join(f.root, "plain");
  mkdirSync(join(plain, ".doop-local"), { recursive: true });
  writeFileSync(join(plain, ".doop-local", "design.doop.local.plist"), JSON.stringify({ Label: "design.doop.local", ProgramArguments: ["/usr/local/bin/node", "server/index.ts"], WorkingDirectory: plain }));
  expect(f.check("--dir", plain).state).toBe("missing");
});

test("check without a path or a loaded job reports not-found with a --plist remedy", () => {
  const f = install({ job: "unloaded" });
  const report = f.check();
  expect(report.state).toBe("not-found");
  expect(report.remedy.join("\n")).toContain("--plist");
});

test("check reports not-supported without launchd tools and for a Docker install", () => {
  expect(install({ launchd: false }).check().state).toBe("not-supported");
  const docker = install({ job: "unloaded", program: "/usr/local/bin/docker" });
  expect(docker.check("--plist", docker.plist).state).toBe("not-supported");
});

test("check reports the latest release as unknown when origin is unreachable", () => {
  const f = install({ job: "loaded" });
  git(f.doop, "remote", "set-url", "origin", join(f.root, "gone.git"));
  const report = f.check();
  expect(report.release).toEqual({ current: "v0.17.0", stable: true, latest: null, newer: null });
});

test("check reports the latest release as unknown when git ls-remote stalls past its deadline", () => {
  const f = install({ job: "loaded" });
  f.flag("slow-ls-remote");
  const started = performance.now();
  const report = f.check();
  const elapsed = performance.now() - started;
  expect(elapsed).toBeGreaterThanOrEqual(10_000);
  expect(elapsed).toBeLessThan(20_000);
  expect(report.release).toEqual({ current: "v0.17.0", stable: true, latest: null, newer: null });
}, 25_000);

test("update switches to the newest stable tag in a safe order and backs up data and the env file first", () => {
  const f = install({ job: "loaded" });
  const r = f.run("update");
  expect(r.code).toBe(0);
  expect(steps(f.calls())).toEqual(["fetch", "bootout", "backup", "switch", "install", "build", "bootstrap", "healthz"]);
  expect(f.head()).toBe(f.tagAt(LATEST));
  expect(f.job()).toBe(f.plist);

  const [backup] = readdirSync(f.backups);
  expect(backup).toStartWith("doop-v0.17.0-");
  const archive = join(f.backups, backup, "state.tar.gz");
  const members = Bun.spawnSync([TAR, "-tzf", archive]).stdout.toString().trim().split("\n").map((m) => `/${m.replace(/^\/+/, "")}`);
  for (const file of [join(f.doop, "data", "pg", "PG_VERSION"), join(f.doop, "data", "uploads", "logo.png"), f.envFile]) expect(members).toContain(file);
  const env = Bun.spawnSync([TAR, "-xzOf", archive, f.envFile.replace(/^\//, "")]).stdout.toString();
  expect(env).toBe("BETTER_AUTH_SECRET=fixture-secret\n");
});

test("update starts a stopped install after switching, through --dir", () => {
  const f = install({ job: "unloaded" });
  const r = f.run("update", "--dir", f.doop);
  expect(r.code).toBe(0);
  expect(steps(f.calls())).toEqual(["fetch", "backup", "switch", "install", "build", "bootstrap", "healthz"]);
  expect(f.head()).toBe(f.tagAt(LATEST));
  expect(f.job()).toBe(f.plist);
});

test("update at the newest tag leaves a healthy running Doop alone and starts a stopped one", () => {
  const running = install({ job: "loaded", at: LATEST });
  expect(running.run("update").code).toBe(0);
  expect(steps(running.calls()).filter((s) => s !== "healthz")).toEqual([]);

  const stopped = install({ job: "unloaded", at: LATEST });
  expect(stopped.run("update", "--plist", stopped.plist).code).toBe(0);
  expect(steps(stopped.calls())).toEqual(["bootstrap", "healthz"]);
  expect(stopped.job()).toBe(stopped.plist);
});

test("update refuses a downgrade and leaves Doop running", () => {
  const f = install({ job: "loaded" });
  git(f.doop, "commit", "-q", "--allow-empty", "-m", "local release");
  git(f.doop, "tag", "v2.0.0");
  const head = f.head();
  const r = f.run("update");
  expect(r.code).toBe(1);
  expect(steps(f.calls())).toEqual([]);
  expect(f.head()).toBe(head);
  expect(f.job()).toBe(f.plist);
});

test("update refuses a dirty tracked tree and leaves Doop running", () => {
  const f = install({ job: "loaded" });
  writeFileSync(join(f.doop, "VERSION"), "local edit\n");
  const head = f.head();
  const r = f.run("update");
  expect(r.code).toBe(1);
  expect(steps(f.calls())).toEqual([]);
  expect(f.head()).toBe(head);
  expect(f.job()).toBe(f.plist);
});

test.each([
  ["leaves tracked files clean", null],
  ["edits bun.lock", "bun.lock"],
] as const)("update refuses an edit hidden by assume-unchanged before stopping Doop, so a failed build that %s cannot discard it", (_fault, dirty) => {
  const f = install({ job: "loaded" });
  f.flag(`fail-run-${LATEST}`);
  if (dirty) f.env.RELEASE_DIRTY = dirty;
  git(f.doop, "update-index", "--assume-unchanged", "shared.txt");
  writeFileSync(join(f.doop, "shared.txt"), "user edit hidden from status\n");
  expect(git(f.doop, "status", "--porcelain", "--untracked-files=no")).toBe("");
  const head = f.head();
  const r = f.run("update", "--json");
  expect(r.code).toBe(1);
  expect(JSON.parse(r.stdout).error).toContain("shared.txt");
  expect(steps(f.calls())).toEqual([]);
  expect(f.head()).toBe(head);
  expect(f.job()).toBe(f.plist);
  expect(readFileSync(join(f.doop, "shared.txt"), "utf8")).toBe("user edit hidden from status\n");
  expect(git(f.doop, "ls-files", "-v", "--", "shared.txt")).toBe("h shared.txt");
});

test("update keeps an edit hidden by skip-worktree through a failed build and rollback", () => {
  const f = install({ job: "loaded" });
  f.flag(`fail-run-${LATEST}`);
  f.env.RELEASE_DIRTY = "bun.lock";
  git(f.doop, "update-index", "--skip-worktree", "shared.txt");
  writeFileSync(join(f.doop, "shared.txt"), "user edit hidden from status\n");
  const r = f.run("update", "--json");
  expect(r.code).toBe(1);
  expect(JSON.parse(r.stdout).error).toContain("Doop was started again at v0.17.0");
  expect(readFileSync(join(f.doop, "shared.txt"), "utf8")).toBe("user edit hidden from status\n");
  expect(git(f.doop, "ls-files", "-v", "--", "shared.txt")).toBe("S shared.txt");
});

test("update refuses before stopping Doop when git cannot list files hidden from status", () => {
  const f = install({ job: "loaded" });
  f.flag("fail-ls-files");
  const head = f.head();
  const r = f.run("update", "--json");
  expect(r.code).toBe(1);
  expect(JSON.parse(r.stdout).error).toContain("fixture ls-files refused");
  expect(steps(f.calls())).toEqual([]);
  expect(f.head()).toBe(head);
  expect(f.job()).toBe(f.plist);
});

test("update stops before any bootout when the fetch fails", () => {
  const f = install({ job: "loaded" });
  f.flag("fail-fetch");
  const head = f.head();
  const r = f.run("update");
  expect(r.code).not.toBe(0);
  expect(steps(f.calls())).toEqual(["fetch"]);
  expect(f.head()).toBe(head);
  expect(f.job()).toBe(f.plist);
  expect(existsSync(f.backups) ? readdirSync(f.backups) : []).toEqual([]);
});

test("update refuses a backup root that is a file before stopping Doop", () => {
  const f = install({ job: "loaded" });
  const head = f.head();
  writeFileSync(f.backups, "not a directory");
  const r = f.run("update", "--json");
  expect(r.code).toBe(1);
  expect(r.stderr).toContain(f.backups);
  expect(f.calls().filter(call => call.startsWith("launchctl bootout"))).toEqual([]);
  expect(f.job()).toBe(f.plist);
  expect(f.head()).toBe(head);
});

test.each([true, false])("update reports the outcome of recovery after an archive failure (bootstrap succeeds: %s)", (recovers) => {
  const f = install({ job: "loaded" });
  const head = f.head();
  f.flag("fail-tar");
  if (!recovers) f.flag("fail-bootstrap");
  const r = f.run("update", "--json");
  expect(r.code).toBe(1);
  expect(steps(f.calls())).toEqual(["fetch", "bootout", "backup", "bootstrap", ...(recovers ? ["healthz"] : [])]);
  const { error } = JSON.parse(r.stdout);
  expect(error).toContain("fixture tar refused");
  if (recovers) {
    expect(error).toContain("Doop was started again");
  } else {
    expect(error).toContain("Doop is stopped");
    expect(error).toContain(`launchctl bootstrap gui/${UID} ${f.plist}`);
    expect(error).not.toContain("Doop was started again");
  }
  expect(f.job()).toBe(recovers ? f.plist : "");
  expect(f.head()).toBe(head);
});

test.each([
  ["install fails", "install", null],
  ["build fails", "run", null],
  ["build fails after editing bun.lock, which differs between releases", "run", "bun.lock"],
  ["build fails after editing shared.txt, which is unchanged between releases", "run", "shared.txt"],
] as const)("update rebuilds the previous release before restarting when %s", (_failure, command, dirty) => {
  const f = install({ job: "loaded" });
  const before = f.head();
  const fail = `fail-${command}-${LATEST}` as const;
  f.flag(fail);
  if (dirty) {
    f.env.RELEASE_DIRTY = dirty;
    f.flag("unhealthy-once");
  }
  const r = f.run("update", "--json");
  expect(r.code).toBe(1);
  expect(f.head()).toBe(before);
  expect(git(f.doop, "status", "--porcelain", "--untracked-files=no")).toBe("");
  expect(f.events("bootstrap-tags")).toEqual(["v0.17.0"]);
  expect(f.events("release-steps")).toEqual([
    `install ${LATEST}`, ...(command === "run" ? [`run ${LATEST}`] : []), "install v0.17.0", "run v0.17.0",
  ]);
  expect(steps(f.calls())).toEqual([
    "fetch", "bootout", "backup", "switch", "install", ...(command === "run" ? ["build"] : []),
    "switch", "install", "build", "bootstrap", "healthz",
    ...(dirty ? ["healthz"] : []),
  ]);
  const [backup] = readdirSync(f.backups);
  const archive = join(f.backups, backup, "state.tar.gz");
  expect(existsSync(archive)).toBe(true);
  expect(r.stderr).toContain(archive);
  expect(JSON.parse(r.stdout)).toMatchObject({ backup: archive, error: expect.stringContaining("Doop was started again at v0.17.0") });
  expect(f.job()).toBe(f.plist);
  if (dirty) {
    rmSync(join(f.root, "state", fail));
    const next = f.run("update", "--json");
    expect(next).toMatchObject({ code: 0 });
    expect(JSON.parse(next.stdout)).toMatchObject({ result: "updated", from: "v0.17.0", to: LATEST });
  }
});

test("update leaves Doop stopped and names the remaining commands when the previous release also fails to build", () => {
  const f = install({ job: "loaded" });
  const before = f.head();
  f.flag(`fail-run-${LATEST}`);
  f.flag("fail-run-v0.17.0");
  const r = f.run("update", "--json");
  expect(r.code).toBe(1);
  expect(f.events("bootstrap-tags")).toEqual([]);
  expect(f.job()).toBe("");
  expect(f.head()).toBe(before);
  expect(f.events("release-steps")).toEqual([`install ${LATEST}`, `run ${LATEST}`, "install v0.17.0", "run v0.17.0"]);
  const [backup] = readdirSync(f.backups);
  const archive = join(f.backups, backup, "state.tar.gz");
  expect(existsSync(archive)).toBe(true);
  expect(r.stderr).toContain(archive);
  const outcome = JSON.parse(r.stdout);
  expect(outcome.backup).toBe(archive);
  expect(outcome.error).toContain("Recovery failed: bun run build failed: fixture run refused at v0.17.0. Doop is stopped");
  expect(outcome.error).toContain(`cd ${f.doop} && bun run build && launchctl bootstrap gui/${UID} ${f.plist}`);
  expect(outcome.error).not.toContain("Doop was started again");
});

test("update's printed recovery command rolls back a dirty tree after Git stops refusing the switch", () => {
  const f = install({ job: "loaded" });
  const before = f.head();
  f.flag(`fail-run-${LATEST}`);
  f.env.RELEASE_DIRTY = "bun.lock";
  f.env.LOCK_ROLLBACK = "1";
  const r = f.run("update", "--json");
  expect(r.code).toBe(1);
  expect(f.head()).toBe(f.tagAt(LATEST));
  expect(f.job()).toBe("");
  const { error } = JSON.parse(r.stdout);
  expect(error).not.toContain("Doop was started again");
  const [, remedy] = error.split(". Doop is stopped. Run ");
  expect(remedy).toBeDefined();

  rmSync(join(f.doop, ".git", "index.lock"));
  const retry = f.exec("/bin/sh", "-c", remedy);
  expect(retry).toMatchObject({ code: 0 });
  expect(f.head()).toBe(before);
  expect(git(f.doop, "status", "--porcelain", "--untracked-files=no")).toBe("");
  expect(f.job()).toBe(f.plist);
  expect(retry.stdout).toContain("Health: ok");
});

test.each([
  ["DATABASE_URL", "postgres://doop@127.0.0.1:5432/doop"],
  ["BUCKET", "s3://doop-assets"],
])("update refuses an env file that sets %s, before fetching or stopping Doop", (key, value) => {
  const f = install({ job: "loaded" });
  writeFileSync(f.envFile, `BETTER_AUTH_SECRET=fixture-secret\n${key}=${value}\n`);
  const head = f.head();
  expect(f.run("update").code).toBe(1);
  expect(steps(f.calls())).toEqual([]);
  expect(f.head()).toBe(head);
  expect(f.job()).toBe(f.plist);
});

test("update refuses a DOOP_BACKUP_DIR inside the install, before fetching or stopping Doop", () => {
  const f = install({ job: "loaded" });
  f.env.DOOP_BACKUP_DIR = join(f.doop, "backups");
  expect(f.run("update").code).toBe(1);
  expect(steps(f.calls())).toEqual([]);
  expect(f.job()).toBe(f.plist);
  expect(existsSync(join(f.doop, "backups"))).toBe(false);
});

test.each([
  ["not-found", (f: ReturnType<typeof install>) => f.run("update")],
  ["missing", (f: ReturnType<typeof install>) => f.run("update", "--plist", join(f.root, "nowhere.plist"))],
])("update refuses a %s install without touching anything", (_state, invoke) => {
  const f = install({ job: "unloaded" });
  const head = f.head();
  expect(invoke(f).code).toBe(1);
  expect(steps(f.calls())).toEqual([]);
  expect(f.head()).toBe(head);
});

test("update refuses when the loaded job belongs to another plist", () => {
  const f = install({ job: "loaded" });
  const other = install({ job: "unloaded" });
  writeFileSync(join(other.root, "state", "job"), f.plist);
  const r = other.run("update", "--plist", other.plist);
  expect(r.code).toBe(1);
  expect(steps(other.calls())).toEqual([]);
});

test("usage errors exit 2", () => {
  const f = install({ job: "unloaded" });
  expect(f.run("check", "--plist", f.plist, "--dir", f.doop).code).toBe(2);
  expect(f.run("restart").code).toBe(2);
});
