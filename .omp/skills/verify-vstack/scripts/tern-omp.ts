// Runs omp in a shell pane of an isolated tern-verify window, against the scripted stub model of drive.ts.
//
//   TERN_VERIFY_HOME=<run>/data/home bun tern-omp.ts <run> <pane id> <replies.json>
//
// drive.ts has no Tern, so use this for a skill that opens or needs a Tern window. The run must be a started
// tern-verify run with its own home. The script links the checkout's vstack plugin into that home, starts omp in
// <run>/data/project with a saved session, prints one ready line of JSON, and serves the model until SIGTERM. Type into
// the pane with tern-verify's `ctl`. Every model request is one line of <run>/omp-model-requests.jsonl, and
// `served` replies are counted in it. <replies.json> has drive.ts's format, or the Script format of stub-model.ts for a
// drive with several subagents. On SIGTERM the last line on stdout says how many of those `agents` started.

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { serveStubModel, type Reply, type Script } from "./stub-model.ts";

const [runArg, pane, repliesPath, ...extra] = process.argv.slice(2);
if (!runArg || !pane || !/^\d+$/.test(pane) || !repliesPath || extra.length) {
  process.stderr.write("usage: bun tern-omp.ts <run> <pane id> <replies.json>\n");
  process.exit(2);
}
const run = resolve(runArg), data = join(run, "data"), home = join(data, "home");
// The pane inherits this home. A real one would let the driven skill delete the user's files.
if (process.env.TERN_VERIFY_HOME !== home || realpathSync(home) !== home ||
  JSON.parse(readFileSync(join(data, "tern-fixture.json"), "utf8")).run !== run) {
  throw new Error("Use a started tern-verify run with TERN_VERIFY_HOME=RUN/data/home");
}
const checkout = resolve(import.meta.dir, "../../../..");
const project = join(data, "project");
if (!existsSync(project)) mkdirSync(project);
const omp = Bun.which("omp"), tern = Bun.which("tern"), ovnfs = Bun.which("ovnfs");
if (!omp || !tern) throw new Error("omp and tern must be on PATH");
// `omp-bin` holds the stand-ins that a fixture gives to a real omp.
const path = [join(data, "omp-bin"), ...new Set([process.execPath, omp, tern, ...ovnfs ? [ovnfs] : []].map(dirname)), "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":");

const link = Bun.spawnSync([omp, "plugin", "link", join(checkout, "plugin")], {
  cwd: project, env: { PATH: path, HOME: home, TERM: "dumb" }, stdout: "pipe", stderr: "pipe",
});
if (link.exitCode !== 0) throw new Error(`omp plugin link failed: ${link.stderr}${link.stdout}`);
const requests = join(run, "omp-model-requests.jsonl");
const stub = serveStubModel(home, requests, JSON.parse(readFileSync(repliesPath, "utf8")) as Reply[] | Script);
writeFileSync(join(home, ".omp", "agent", "config.yml"), "setupVersion: 3\n");

// tern-verify restart refuses such a run, because Tern would resume this omp with the real home.
writeFileSync(join(data, "omp-started"), "");
const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
// The driven skill can delete ovnfs checkouts, so it gets the daemon of the run's fixture and never the shared one.
const daemon = `OVNFS_STATE=${quote(join(data, "ov/s"))} OVNFS_MOUNT=${quote(join(data, "ov/m"))}`;
const command = `cd ${quote(project)} && env HOME=${quote(home)} ${daemon} PATH=${quote(path)} ${quote(omp)} --no-title --model stub/stub-model`;
const typed = Bun.spawnSync([join(import.meta.dir, "tern-verify"), "tern", run, "run", pane, command], { stdout: "pipe", stderr: "pipe" });
if (typed.exitCode !== 0) throw new Error(`tern run failed: ${typed.stderr}`);
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => {
  console.log(JSON.stringify({ served: stub.served(), agents: stub.agents() }));
  stub.stop();
  process.exit(0);
});
console.log(JSON.stringify({ project, pane: Number(pane), requests, omp }));
