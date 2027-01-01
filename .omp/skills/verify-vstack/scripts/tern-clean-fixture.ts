import { existsSync, mkdirSync, readFileSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { cleanupCheckouts } from "../../../../tests/support/cleanup-checkouts.ts";
import { fixtureEnv } from "../../../../tests/support/fixture.ts";
import { holdSessionLease, installFakeOmp, installFixtureLsof, stopSessionLeaseHolders } from "../../../../tests/support/session-lease-holder.ts";
import { legacyFlowFixture, legacyFlow } from "../../../../tests/support/flow-store.ts";

const run = resolve(process.argv[2] ?? "."), checkout = resolve(import.meta.dir, "../../../..");
const data = join(run, "data"), home = join(data, "home");
if (process.argv.length !== 3 || realpathSync(home) !== home ||
    JSON.parse(readFileSync(join(data, "tern-fixture.json"), "utf8")).run !== run ||
    process.env.TERN_VERIFY_HOME !== home || existsSync(join(home, ".vstack"))) {
  throw new Error("Use a new isolated tern-verify run with TERN_VERIFY_HOME=RUN/data/home");
}
const scratch = join(home, ".vstack/tmp/verify-591");
const WITNESS = "019ac000-0000-7000-8000-000000000001";
const DELETED = "019ac001-0000-7000-8000-000000000002";
const SKIPPED = "019ac002-0000-7000-8000-000000000003";
const PARTIAL = "019ac003-0000-7000-8000-000000000004";
const bun = process.execPath;
const project = join(data, "project");
function exec(argv: string[], cwd = data) {
  const p = Bun.spawnSync(argv, { cwd, env: { ...fixtureEnv(), HOME: join(data, "driver-home"), VSTACK_FLOW_HOST: "off" }, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(p.stderr.toString() || `exit ${p.exitCode}`);
  return p.stdout.toString();
}
function file(path: string, text: string, days: number) {
  const date = new Date(Date.now() - days * 86_400_000);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  utimesSync(path, date, date);
}
for (const [session, title, kinds] of [
  [WITNESS, "Live verification witness", ["verify"]],
  [DELETED, "Done with diagnostic checks", ["verify", "explain"]],
  [SKIPPED, "Scratch changed after listing", ["verify"]],
  [PARTIAL, "Partly removable run", ["verify", "explain"]],
] as const) {
  for (const kind of kinds) {
    const dir = exec([bun, join(checkout, "plugin/skills/vstack-tmp/scripts/path.ts"), "--scratch-dir", scratch, "--session-id", session, kind]).trim();
    file(join(dir, "report.txt"), `${kind}\n`, 25);
  }
  file(join(home, ".omp/agent/sessions/project", `2026-10-22T12-00-00_${session}.jsonl`),
    `${JSON.stringify({ type: "title", title })}\n${JSON.stringify({ type: "session", id: session, cwd: project })}\n`, 25);
}
file(join(scratch, "to-tickets/native-fixture/approved.json"), "{}\n", 20);
for (const name of ["fresh-one", "fresh-two"]) file(join(scratch, "to-tickets", name, "approved.json"), "{}\n", 1);
mkdirSync(join(scratch, "to-tickets/empty-fixture"));
mkdirSync(project);
exec(["git", "init", "-q"], project);
const open = legacyFlowFixture(home, project), closed = "closed-native-fixture";
writeFileSync(join(open.folder, "observation-project.json"), JSON.stringify({ cwd: project, stage: "stage-1", revision: 1 }));
legacyFlow(home, project, closed, {
  ...open.state, flow: { ...open.state.flow, id: closed, slug: closed, title: "Closed native fixture" },
  lifecycle: [{ event: "closed", time: new Date(Date.now() - 30 * 86_400_000).toISOString() }],
});
const second = "second-open-fixture";
legacyFlow(home, project, second, { ...open.state, flow: { ...open.state.flow, id: second, slug: second, title: "Second open fixture" } });
exec([bun, join(checkout, "plugin/skills/flow-page/scripts/flow-page.ts"), "show", "--session", "verify-seed", "--agent", "main", "--home", home, "--flow", closed], project);

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
const bin = join(data, "bin"), qHome = quote(home);
installFakeOmp(bin);
const fault = join(checkout, "tests/support/cleanup-fault.ts");
writeFileSync(join(bin, "bun"), `#!/bin/sh
set -eu
if [ "$*" = --version ]; then exec ${quote(bun)} --version; fi
if [ "\${2:-}" != --home ] || [ "\${3:-}" != ${qHome} ]; then
  echo 'cleanup fixture refuses to run on a different home' >&2; exit 20
fi
printf '%s\\n' "$*" >> ${quote(join(run, "process-argv.txt"))}
if [ -f ${quote(join(data, "fault"))} ]; then
  export CLEAN_FAULT="$(cat ${quote(join(data, "fault"))})"
  export CLEAN_FAULT_PATH="$(cat ${quote(join(data, "fault-path"))})"
  export BUN_OPTIONS=${quote(`--preload=${fault}`)}
fi
exec ${quote(bun)} "$@"
`, { mode: 0o755 });
writeFileSync(join(home, ".zprofile"), `export PATH=${quote(`${bin}:${dirname(bun)}:/usr/bin:/bin:/usr/sbin:/sbin`)}\n`);
const holder = await holdSessionLease(WITNESS, { home });

mkdirSync(join(data, "omp-bin"));
for (const dir of [bin, join(data, "omp-bin")]) installFixtureLsof(dir, data);
// Both cleaners need the live witness's real lease answer. Delay their return, not the window's session check.
writeFileSync(join(data, "omp-bin/omp"), `#!/bin/sh
real=${quote(Bun.which("omp")!)}
bin=${quote(bin)}
if [ "$1 $2" != "session lease" ]; then exec "$real" "$@"; fi
case "$(ps -o command= -p "$PPID")" in
  *vstack-clean/scripts/checkout-cleaner.ts*) hold=$bin/hold-checkouts;;
  *vstack-tmp/scripts/clean.ts*) hold=$bin/hold-old-files;;
esac
if [ ! -f "$hold" ]; then exec "$real" "$@"; fi
"$real" "$@" || exit $?
touch "$hold.waiting"
while [ -f "$hold" ]; do sleep 0.05; done
`, { mode: 0o755 });
const holdFiles = join(bin, "hold-old-files"), omp = readFileSync(join(bin, "omp"), "utf8");
writeFileSync(join(bin, "omp"), omp.replace("exec ", `case "$*" in "session lease"*)
  while [ -e ${quote(holdFiles)} ] && ps -o command= -p "$PPID" | grep -q vstack-tmp/scripts/clean.ts; do sleep 0.05; done;;
esac
exec `));
const ovnfs = Bun.which("ovnfs")!;
const daemon = { OVNFS_STATE: join(data, "ov/s"), OVNFS_MOUNT: join(data, "ov/m") };
function ovnfsJson(...args: string[]) {
  const p = Bun.spawnSync([ovnfs, "--json", "--state", daemon.OVNFS_STATE, "--mount", daemon.OVNFS_MOUNT, ...args], { cwd: data, env: { ...fixtureEnv(), HOME: home }, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`ovnfs ${args.join(" ")}: ${p.stderr}${p.stdout}`);
  return p.stdout.toString();
}
// Tern gives a pane the user's login environment, so this pins what a run reads from it.
writeFileSync(join(bin, "cleanup"), `#!/bin/sh
witness=\${WITNESS:-${WITNESS}}
for name in $(env | sed -nE 's/^((GIT|OMP|PI|OVNFS|XDG)_[A-Za-z0-9_]*)=.*/\\1/p'); do unset "$name"; done
export HOME=${qHome} PATH=${quote(`${bin}:${[bun, ovnfs, Bun.which("tern")!].map(dirname).join(":")}:/usr/bin:/bin:/usr/sbin:/sbin`)} PI_SESSION_ID="$witness"
export OMP_WORKTREE_DIR=${quote(join(home, ".omp/wt"))} PI_CODING_AGENT_DIR=${quote(join(home, ".omp/agent"))} OVNFS_STATE=${quote(daemon.OVNFS_STATE)} OVNFS_MOUNT=${quote(daemon.OVNFS_MOUNT)}
exec ${quote(bun)} ${quote(join(checkout, "plugin/skills/vstack-clean/scripts/cleanup-run.ts"))} --home ${qHome} "$@"
`, { mode: 0o755 });
mkdirSync(join(data, "ov"));
ovnfsJson("start");
const status = JSON.parse(ovnfsJson("status"));
if (realpathSync(status.mount) !== realpathSync(daemon.OVNFS_MOUNT) || JSON.parse(ovnfsJson("ls")).checkouts.length) {
  throw new Error("The ovnfs daemon of this fixture is not isolated");
}
const checkouts = cleanupCheckouts({
  dir: data, base: join(home, ".omp/wt"), bin, ovnfs: quote(ovnfs),
  open: (source, name) => JSON.parse(ovnfsJson("new", source, "--name", name)).checkout.path,
});
const leftovers = [
  ...checkouts.leftover, checkouts.addLeftover("sync-cache", { files: 5 }),
  ...["port-scan", "menu-icons"].map(name => checkouts.addLeftover(name, { source: checkouts.tools, files: 3 })),
  checkouts.addPartlyDeleted("lost-git", { "draft.txt": "draft\n", "node_modules/a.js": "a\n", "node_modules/b.js": "b\n", "pkg/node_modules/c.js": "c\n" }),
  JSON.parse(ovnfsJson("new", checkouts.repo, "--name", "omp-old-theme-eeeeee")).checkout.path as string,
];
for (const n of [1, 2, 3, 4]) writeFileSync(join(leftovers.at(-1)!, `draft-${n}.txt`), "draft\n");
const used = new Date(Date.now() - 16 * 86_400_000);
// An ovnfs mount refuses a new time for its root.
for (const path of leftovers.slice(0, -1)) utimesSync(path, used, used);
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, async () => {
  await Promise.all([stopSessionLeaseHolders([holder]), checkouts.stop()]);
  ovnfsJson("stop");
  process.exit(0);
});
console.log(JSON.stringify({ home, scratch, ids: { WITNESS, DELETED, SKIPPED, PARTIAL }, holder: holder.pid, env: daemon, holdFiles, checkouts, leftovers }));
await holder.exited;
