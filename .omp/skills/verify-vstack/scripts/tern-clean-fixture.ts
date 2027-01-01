import { existsSync, mkdirSync, readFileSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { cleanupCheckouts } from "../../../../tests/support/cleanup-checkouts.ts";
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
  const p = Bun.spawnSync(argv, { cwd, env: { ...process.env, HOME: join(data, "driver-home"), VSTACK_FLOW_HOST: "off" }, stdout: "pipe", stderr: "pipe" });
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
// Kept rows, at least two for each reason that the window names.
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

// Checkouts beside the old files, with an ovnfs daemon of this run only. Tern's own environment does not name that daemon.
mkdirSync(join(data, "omp-bin"));
for (const dir of [bin, join(data, "omp-bin")]) installFixtureLsof(dir, data);
// While this file exists, an old-file listing stops where it asks for leases, which is after its first progress.
const holdFiles = join(bin, "hold-old-files"), omp = readFileSync(join(bin, "omp"), "utf8");
writeFileSync(join(bin, "omp"), omp.replace("exec ", `case "$*" in "session lease"*)
  while [ -e ${quote(holdFiles)} ] && ps -o command= -p "$PPID" | grep -q vstack-tmp/scripts/clean.ts; do sleep 0.05; done;;
esac
exec `));
const ovnfs = Bun.which("ovnfs")!;
const daemon = { OVNFS_STATE: join(data, "ov/s"), OVNFS_MOUNT: join(data, "ov/m") };
function ovnfsJson(...args: string[]) {
  const p = Bun.spawnSync([ovnfs, "--json", "--state", daemon.OVNFS_STATE, "--mount", daemon.OVNFS_MOUNT, ...args], { cwd: data, env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`ovnfs ${args.join(" ")}: ${p.stderr}${p.stdout}`);
  return p.stdout.toString();
}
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
// Seven leftover checkouts of two repos, so that 5 agents have work and two of them have two checkouts. One is a partly
// deleted copy with three generated files. The ovnfs one can only be deleted with the daemon of this run, which Tern's
// own environment does not name.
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
