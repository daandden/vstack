import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fixtureEnv } from "../../../../tests/support/fixture.ts";
import { serveStubModel, type Reply, type Script } from "./stub-model.ts";

const [runArg, pane, repliesPath, ...extra] = process.argv.slice(2);
if (!runArg || !pane || !/^\d+$/.test(pane) || !repliesPath || extra.length) {
  process.stderr.write("usage: bun tern-omp.ts <run> <pane id> <replies.json>\n");
  process.exit(2);
}
const run = resolve(runArg), data = join(run, "data"), home = join(data, "home");
if (process.env.TERN_VERIFY_HOME !== home || realpathSync(home) !== home ||
  JSON.parse(readFileSync(join(data, "tern-fixture.json"), "utf8")).run !== run) {
  throw new Error("Use a started tern-verify run with TERN_VERIFY_HOME=RUN/data/home");
}
const checkout = resolve(import.meta.dir, "../../../..");
const project = join(data, "project");
if (!existsSync(project)) mkdirSync(project);
const omp = Bun.which("omp"), tern = Bun.which("tern"), ovnfs = Bun.which("ovnfs");
if (!omp || !tern) throw new Error("omp and tern must be on PATH");
const path = [join(data, "omp-bin"), ...new Set([process.execPath, omp, tern, ...ovnfs ? [ovnfs] : []].map(dirname)), "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":");

const link = Bun.spawnSync([omp, "plugin", "link", join(checkout, "plugin")], {
  cwd: project, env: { PATH: path, HOME: home, TERM: "dumb" }, stdout: "pipe", stderr: "pipe",
});
if (link.exitCode !== 0) throw new Error(`omp plugin link failed: ${link.stderr}${link.stdout}`);
const requests = join(run, "omp-model-requests.jsonl");
const stub = serveStubModel(home, requests, JSON.parse(readFileSync(repliesPath, "utf8")) as Reply[] | Script);
writeFileSync(join(home, ".omp", "agent", "config.yml"), "setupVersion: 3\n");

writeFileSync(join(data, "omp-started"), "");
const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
const inherited = ["PI_CONFIG_DIR", "PI_PROFILE", "OMP_PROFILE", "PI_SESSION_ID", "PI_SESSION_FILE", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_DATA_HOME",
  "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_CONFIG_GLOBAL"].map(name => `-u ${name}`).join(" ");
const folders = `OMP_WORKTREE_DIR=${quote(join(home, ".omp/wt"))} PI_CODING_AGENT_DIR=${quote(join(home, ".omp/agent"))}`;
const daemon = `OVNFS_STATE=${quote(join(data, "ov/s"))} OVNFS_MOUNT=${quote(join(data, "ov/m"))}`;
const command = `cd ${quote(project)} && env ${inherited} HOME=${quote(home)} ${folders} ${daemon} PATH=${quote(path)} ${quote(omp)} --no-title --model stub/stub-model`;
const typed = Bun.spawnSync([join(import.meta.dir, "tern-verify"), "tern", run, "run", pane, command], { env: fixtureEnv(), stdout: "pipe", stderr: "pipe" });
if (typed.exitCode !== 0) throw new Error(`tern run failed: ${typed.stderr}`);
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => {
  console.log(JSON.stringify({ served: stub.served(), agents: stub.agents() }));
  stub.stop();
  process.exit(0);
});
console.log(JSON.stringify({ project, pane: Number(pane), requests, omp }));
