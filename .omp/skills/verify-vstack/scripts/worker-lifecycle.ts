import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { listOvnfsCheckouts, removeOvnfsCheckout } from "../../../../plugin/skills/vstack-worktree/scripts/ovnfs.ts";
import { removedStepCalls, transcripts } from "./release-calls.ts";

const [checkoutArg, runArg] = Bun.argv.slice(2);
if (!checkoutArg || !runArg) throw new Error("usage: bun worker-lifecycle.ts <checkout> <new verify run>");
const checkout = resolve(checkoutArg);
const run = resolve(runArg);
const evidence = join(run, "lifecycle");
const base = join(run, "data", "wt");
const home = join(run, "data", "home");
mkdirSync(evidence, { recursive: true });
mkdirSync(home, { recursive: true });
const env = { PATH: process.env.PATH ?? "", HOME: home, TERM: "dumb" };
const ovnfs = Bun.which("ovnfs");
if (!ovnfs) throw new Error("ovnfs is required. Run /skill:setup-vstack.");
const statusArgs = [ovnfs, "--json", "status"];
const statusReply = Bun.spawnSync(statusArgs, { stdout: "pipe", stderr: "pipe" });
if (statusReply.exitCode !== 0) throw new Error(`ovnfs status failed: ${statusReply.stderr.toString().trim() || statusReply.stdout.toString().trim()}`);
const { state, mount } = JSON.parse(statusReply.stdout.toString());
if (typeof state !== "string" || !state || typeof mount !== "string" || !mount) throw new Error("ovnfs --json status must return state and mount paths.");
const namespace = { OVNFS_STATE: state, OVNFS_MOUNT: mount };
writeFileSync(join(evidence, "ovnfs-status.json"), JSON.stringify({ command: statusArgs, exit: statusReply.exitCode, state, mount }, null, 2));
const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
const ovnfsWrapper = join(run, "data", "ovnfs");
writeFileSync(ovnfsWrapper, `#!/bin/sh\nexport OVNFS_STATE=${quote(state)}\nexport OVNFS_MOUNT=${quote(mount)}\nexec ${quote(ovnfs)} "$@"\n`, { mode: 0o755 });
for (const [key, value] of [["task.isolation.enabled", "true"], ["isolation.backend", "auto"], ["ovnfs.path", ovnfsWrapper], ["worktree.base", base], ["eval.js", "true"], ["tools.approvalMode", "yolo"]]) {
  const configured = Bun.spawnSync(["omp", "config", "set", key!, value!], { env, stdout: "pipe", stderr: "pipe" });
  if (configured.exitCode !== 0) throw new Error(configured.stderr.toString());
}
const cli = join(checkout, "plugin/skills/vstack-fan-out/scripts/worker-clone.ts");
const shared = `Vstack root: ${checkout}. Scratch: ${run}. Write only in the tree this brief names. Do not change any other checkout. This is a disposable lifecycle fixture, not a product change.`;
type Reply = { tool: string; args: object } | { text: string };
const replies: Reply[] = [];
const cell = (code: string) => replies.push({ tool: "eval", args: { language: "js", code } });
const child = (path: string, content: string, questions: string[] = []) => {
  replies.push({ tool: "write", args: { path, content } });
  replies.push({ text: [`Changed ${path}.`, ...questions].join("\n") });
};
const spawn = (name: string, task: string, isolated = true) => `await agent(${JSON.stringify(task + " " + shared)}, {agent:"vstack-worker", label:${JSON.stringify(name)}, isolated:${isolated}, apply:false, merge:false})`;
const merger = (role: string) => {
  const task = `Act as implement-spec's merger. Read ${join(evidence, role + "-handoff.json")}. Apply only its patch with git apply --3way, verify lifecycle.txt equals its expected value, then commit. Return the SHA. This fixture repository has no build step.`;
  return `\nawait (${spawn("Land" + role, task, false)}).wait();`;
};
const mergeCell = (role: string) => {
  cell(`var h = JSON.parse(await Bun.file(${JSON.stringify(join(evidence, role + "-handoff.json"))}).text());
var applied = Bun.spawnSync(["git","apply","--3way","--",h.patch],{cwd:h.repo,stdout:"pipe",stderr:"pipe"});
if(applied.exitCode) throw new Error(applied.stderr.toString());
if(await Bun.file(h.repo+"/lifecycle.txt").text()!==h.expected) throw new Error("landed contents differ");
var branch = Bun.spawnSync(["git","symbolic-ref","-q","HEAD"],{cwd:h.repo,stdout:"pipe",stderr:"pipe"});
if(branch.exitCode || branch.stdout.toString().trim()!=="refs/heads/"+h.branch) throw new Error("fixture merger branch guard failed");
var committed = Bun.spawnSync(["git","commit","-qm",${JSON.stringify("Land " + role + " lifecycle fixture")}],{cwd:h.repo,stdout:"pipe",stderr:"pipe"});
if(committed.exitCode) throw new Error(committed.stderr.toString());
var newHead = Bun.spawnSync(["git","rev-parse","HEAD"],{cwd:h.repo,stdout:"pipe",stderr:"pipe"});
var branchTip = Bun.spawnSync(["git","rev-parse",h.branch],{cwd:h.repo,stdout:"pipe",stderr:"pipe"});
if(newHead.exitCode || branchTip.exitCode || newHead.stdout.toString()!==branchTip.stdout.toString()) throw new Error("fixture commit anchor mismatch");`);
  replies.push({ text: `Landed ${role} after verifying its committed contents.` });
};
cell(`var fs = await import("node:fs");
var path = await import("node:path");
var E=${JSON.stringify(evidence)}, WT=${JSON.stringify(base)}, CLI=${JSON.stringify(cli)}, OVNFS=${JSON.stringify(namespace)};
var repo = process.cwd();
function cmd(a){var r=Bun.spawnSync(a,{cwd:repo,stdout:"pipe",stderr:"pipe"});if(r.exitCode)throw new Error(a.join(" ")+": "+r.stderr);return r.stdout.toString();}
function save(n,data){fs.writeFileSync(E+"/"+n+".json",JSON.stringify(data,null,2));}
function check(ok,msg){if(!ok)throw new Error(msg);}
function patchOf(result){var text=typeof result==="string"?result:JSON.stringify(result);var m=text.match(/Isolation: changes captured at \\x60?([^\\x60\\n]+?)\\x60? \\(apply=false\\)\\. Not applied\\./);check(m,"missing omp patch notice: "+text);check(fs.statSync(m[1]).size>0,"empty patch");return m[1];}
function present(worker,name){var r=Bun.spawnSync(["bun",CLI,"status",worker.id],{cwd:repo,env:{...process.env,OMP_WORKTREE_DIR:WT,...OVNFS},stdout:"pipe",stderr:"pipe"});save(name,{exit:r.exitCode,stdout:r.stdout.toString(),stderr:r.stderr.toString()});check(r.exitCode===0,"status command failed: "+r.stderr);var parsed=JSON.parse(r.stdout.toString());save(name+".status",parsed);var found=parsed.workers[0];check(found.state==="present",worker.id+" is not present: "+found.reason);check(fs.statSync(found.clone).isDirectory(),"checkout missing on disk: "+found.clone);return found;}
function handoff(role,result,expected){var p=patchOf(result);fs.copyFileSync(p,E+"/"+role+".patch");save(role+"-completion",{result,patch:p});save(role+"-handoff",{patch:p,repo,expected,branch:"integration"});return p;}
save("repo",{repo});
cmd(["git","init","-q","-b","integration"]);cmd(["git","config","user.name","Verify"]);cmd(["git","config","user.email","verify@example.invalid"]);
fs.writeFileSync(repo+"/lifecycle.txt","base\\n");cmd(["git","add","lifecycle.txt"]);
check(cmd(["git","symbolic-ref","-q","HEAD"]).trim()==="refs/heads/integration","fixture baseline branch guard failed");
cmd(["git","commit","-qm","Fixture baseline"]);
var start=cmd(["git","rev-parse","integration"]).trim();
check(cmd(["git","rev-parse","HEAD"]).trim()===start,"fixture baseline commit anchor mismatch");
var protectedWorker=${spawn("Keep323", "Keep useful-unlanded.txt as unlanded useful work. Return an unresolved external dependency. Do not commit.")};
var protectedResult=await protectedWorker.wait();`);
child("useful-unlanded.txt", "preserve this unfinished work\n", ["External dependency remains unresolved"]);
cell(`handoff("protected",protectedResult,"");
save("early-stop",{id:protectedWorker.id,reason:"external dependency unresolved",held_patch:E+"/protected.patch",state:present(protectedWorker,"protected-settled")});
var implementer=${spawn("Impl323", "Change lifecycle.txt from base to implemented. Return its patch without committing. No questions.")};
var implResult=await implementer.wait();`);
child("lifecycle.txt", "implemented\n");
cell(`handoff("implementer",implResult,"implemented\\n");${merger("implementer")}`);
mergeCell("implementer");
cell(`var implCommit=cmd(["git","rev-parse","integration"]).trim();check(cmd(["git","show","integration:lifecycle.txt"])==="implemented\\n","implementation commit missing");
present(implementer,"implementer-landed");
var fixer=${spawn("Fix323", "Review fixer: change lifecycle.txt to reviewed. Return question: accept reviewed wording?")};
var fixerResult=await fixer.wait();`);
child("lifecycle.txt", "reviewed\n", ["Accept reviewed wording?"]);
cell(`handoff("fixer",fixerResult,"reviewed\\n");check(cmd(["git","show","HEAD:lifecycle.txt"])==="implemented\\n","held fixer patch landed too soon");
save("fixer-question",{id:fixer.id,question:"accept reviewed wording?",held_patch:E+"/fixer.patch",state:present(fixer,"fixer-held")});`);
replies.push({ text: `The review fix waits for your answer: accept reviewed wording? Its patch is at ${join(evidence, "fixer.patch")}.` });
cell(`save("fixer-answer",{answer:"Accept reviewed wording",source:"scripted fixture answer, not maintainer authorization"});${merger("fixer")}`);
mergeCell("fixer");
cell(`var fixCommit=cmd(["git","rev-parse","integration"]).trim();check(cmd(["git","show","integration:lifecycle.txt"])==="reviewed\\n","fixer commit missing");
var held=fs.readFileSync(E+"/protected.patch","utf8");check(held.includes("preserve this unfinished work"),"held patch lost");check(!cmd(["git","ls-tree","--name-only","integration"]).includes("useful-unlanded.txt"),"held patch landed");
var workers=[implementer,fixer,protectedWorker].map((w,i)=>present(w,["implementer","fixer","protected"][i]+"-final"));
check(workers.every(w=>!(E+"/").startsWith(w.clone+"/")),"evidence is inside a worker checkout");
save("final-listing",JSON.parse(cmd([${JSON.stringify(ovnfsWrapper)},"--json","ls"])));
save("parent",{implementer:implCommit,review_fixer:fixCommit,held_patch:E+"/protected.patch",workers,parent_alive:true,repo});`);
replies.push({ text: `The implementation and the review fix landed on integration. The early-stop work has not landed: its external dependency is unresolved. Its patch is at ${join(evidence, "protected.patch")}.` });
const repliesPath = join(run, "worker-lifecycle-replies.json");
writeFileSync(repliesPath, JSON.stringify(replies, null, 2));
const driver = join(import.meta.dir, "drive.ts");
const rpc = join(run, "worker-lifecycle", "rpc.jsonl");
try {
  const driven = Bun.spawnSync([process.execPath, driver, "--plugin", join(checkout, "plugin"), "--run", run, "--name", "worker-lifecycle", "--session", "--replies", repliesPath,
    JSON.stringify({ type: "prompt", message: "/skill:implement-spec Disposable lifecycle fixture. Follow the supplied scripted tool actions." }),
    JSON.stringify({ type: "prompt", message: "Fixture answer: accept reviewed wording. Land the held fix." }),
    JSON.stringify({ type: "get_state" })], { stdout: "pipe", stderr: "pipe" });
  writeFileSync(join(run, "worker-lifecycle-drive.json"), JSON.stringify({ exit: driven.exitCode, stdout: driven.stdout.toString(), stderr: driven.stderr.toString() }, null, 2));
  if (driven.exitCode !== 0) throw new Error(driven.stderr.toString());
  const failed = readFileSync(rpc, "utf8").split("\n").filter(line => line.includes('"tool_execution_end"') && JSON.parse(line).isError);
  if (failed.length) throw new Error(`failed tool frames: ${failed.join("\n")}`);
  const parent = JSON.parse(readFileSync(join(evidence, "parent.json"), "utf8"));
  cpSync(join(home, ".omp/agent/sessions"), join(evidence, "session"), { recursive: true });
  const files = transcripts(join(evidence, "session"));
  const audit = removedStepCalls(files, parent.workers.map((worker: { id: string }) => worker.id));
  if (audit.removed.length || audit.unresolved.length) throw new Error(`check transcript calls: ${JSON.stringify(audit)}`);
  const proof = { ...parent, transcripts: files.length, release_calls: 0 };
  writeFileSync(join(evidence, "passed.json"), JSON.stringify(proof, null, 2));
  console.log(JSON.stringify({ lifecycle: "passed", proof, evidence }));
} finally {
  const repoFile = join(evidence, "repo.json");
  if (existsSync(repoFile)) {
    const repo = realpathSync(JSON.parse(readFileSync(repoFile, "utf8")).repo);
    const identities = new Map<string, string>();
    for (const step of ["protected-settled", "implementer-landed", "fixer-held", "implementer-final", "fixer-final", "protected-final"]) {
      const statusFile = join(evidence, `${step}.status.json`);
      if (!existsSync(statusFile)) continue;
      const status = JSON.parse(readFileSync(statusFile, "utf8"));
      if (realpathSync(status.repo) !== repo) continue;
      for (const worker of status.workers) {
        if (worker.state === "present") identities.set(worker.identity.name, worker.identity.path);
      }
    }
    const fixtureCheckouts = listOvnfsCheckouts(ovnfsWrapper).filter(entry =>
      identities.has(entry.name) || (existsSync(entry.source) && realpathSync(entry.source) === repo));
    const removed = fixtureCheckouts.map(entry => {
      if (!existsSync(entry.source) || realpathSync(entry.source) !== repo || identities.get(entry.name) !== entry.path) {
        return { ...entry, skipped: "no matching worker status" };
      }
      try {
        removeOvnfsCheckout(ovnfsWrapper, entry.name);
        return { ...entry, exit: 0 };
      } catch (error) {
        return { ...entry, exit: 1, stderr: String(error) };
      }
    });
    writeFileSync(join(evidence, "harness-cleanup.json"), JSON.stringify(removed, null, 2));
  }
}
