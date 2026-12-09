import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const [checkoutArg, runArg] = Bun.argv.slice(2);
if (!checkoutArg || !runArg) throw new Error("Use verifier-journal.ts <checkout> <new Verify run>.");
const checkout = resolve(checkoutArg), run = resolve(runArg);
const home = join(run, "data", "home"), evidence = join(run, "journal");
mkdirSync(home, { recursive: true });
mkdirSync(evidence);
const env = { PATH: process.env.PATH ?? "", HOME: home, TERM: "dumb" };
function cmd(args: string[], useEnv: NodeJS.ProcessEnv = env) {
  const result = Bun.spawnSync(args, { env: useEnv, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode) throw new Error(`${args[0]}: ${result.stderr.toString() || result.stdout.toString()}`);
  return result.stdout.toString();
}
const ovnfs = Bun.which("ovnfs");
if (!ovnfs) throw new Error("ovnfs is required. Run /skill:setup-vstack.");
const namespace = JSON.parse(cmd([ovnfs, "--json", "status"], process.env));
if (!namespace.state || !namespace.mount) throw new Error("Expected an observed ovnfs namespace.");
const quote = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;
const wrapper = join(run, "data", "ovnfs");
writeFileSync(wrapper, `#!/bin/sh\nexport OVNFS_STATE=${quote(namespace.state)} OVNFS_MOUNT=${quote(namespace.mount)}\nexec ${quote(ovnfs)} "$@"\n`, { mode: 0o755 });
for (const [key, value] of Object.entries({ "task.isolation.enabled": "true", "isolation.backend": "auto", "ovnfs.path": wrapper,
  "worktree.base": join(run, "data", "wt"), "async.enabled": "false", "eval.js": "true", "tools.approvalMode": "yolo" })) {
  cmd(["omp", "config", "set", key, value]);
}
const journal = join(checkout, "plugin/skills/ship/scripts/verifier-journal.ts");
const progress = join(dirname(journal), "verifier-progress.ts");
const ledger = join(evidence, "costly-uses.sqlite");
cmd([process.execPath, join(checkout, "plugin/skills/tdd/scripts/costly-use.ts"), "init", ledger]);
const drive = join(import.meta.dir, "drive.ts"), plugin = join(checkout, "plugin");
const appRun = `${run}-app`;
const localFixture = join(evidence, "local-replies.json");
const ask = (label: string) => `<form><label>${label}</label><label><input type="radio" name="answer" value="Proceed">Proceed</label><label><input type="radio" name="answer" value="Stop">Stop</label></form>`;
writeFileSync(localFixture, JSON.stringify([
  { tool: "ask", args: { html: ask("Waiting Verifier controller") } }, { text: "App fixture finished." },
]));
const firstBinding = join(evidence, "relay-binding.json"), lostBinding = join(evidence, "lost-binding.json");
const quoted = JSON.stringify;
const parent = `
var fs = await import("node:fs"), path = await import("node:path"), driver = await import(${quoted(journal)});
var ledger = ${quoted(ledger)}, script = ${quoted(journal)}, evidence = ${quoted(evidence)};
function save(name, data) { fs.writeFileSync(path.join(evidence, name+".json"), JSON.stringify(data,null,2)); }
function assert(ok, message) { if (!ok) throw new Error(message); }
function cmd(argv) { var r = Bun.spawnSync(argv,{stdout:"pipe",stderr:"pipe"}); assert(!r.exitCode,r.stderr.toString() || r.stdout.toString()); return r.stdout.toString().trim(); }
function call(action, input) { var r=Bun.spawnSync(["bun",script,action,ledger,JSON.stringify(input)],{stdout:"pipe",stderr:"pipe"}); return JSON.parse(r.stdout.toString()); }
function run(action, input) { var r=call(action,input); assert(r.ok,action+": "+JSON.stringify(r)); return r; }
async function watch(attempt, after) { var p=Bun.spawn(["bun",script,"watch",ledger,JSON.stringify({lease,attempt,after,wait_ms:22000})],{stdout:"pipe"}); var r=JSON.parse(await new Response(p.stdout).text()); assert(!(await p.exited) && r.ok,JSON.stringify(r)); return r; }
cmd(["git","init","-q","-b","proof"]);
cmd(["git","-c","user.name=Fixture","-c","user.email=fixture@example.invalid","commit","--allow-empty","-qm","Fixture baseline"]);
var head=cmd(["git","rev-parse","HEAD"]), proof={head,base:head,inputs:[],required:["fixture"]};
var old=run("open",{owner:"initial"}), lease=old.lease;
function start(attempt, binding) { var dir=path.join(evidence,attempt); fs.mkdirSync(dir); var ticket=run("start",{lease, attempt,lane:attempt,evidence:dir,proof});fs.writeFileSync(binding,JSON.stringify({ledger,attempt,verifier:ticket.verifier,evidence:dir}),{mode:0o600});return ticket; }
var relay=start("relay",${quoted(firstBinding)});
var worker=await driver.coordinatorEffect(ledger,"dispatch",{lease,attempt:"relay"},()=>agent("Disposable journal transport proof. Use binding "+${quoted(firstBinding)}+". Shared checkout: "+process.cwd()+". No product Verdict is requested from this fixture.",{agent:"vstack-verifier",label:"JournalRelay",isolated:true,apply:false,merge:false}));
var wake=await watch("relay",relay.cursor);save("pending",wake);
var form=wake.events.find(e=>e.type==="pending-form");assert(form && wake.wake==="pending-form","form never reached live coordinator");
var current=run("open",{owner:"replacement",replace:old.generation});lease=current.lease;
var stale=call("publish",{lease:old.lease,attempt:"relay",form:form.form});save("superseded-publication",stale);assert(stale.code==="not-coordinator","old coordinator could publish");
var denied=false;try{driver.coordinatorEffect(ledger,"publish",{lease:old.lease,attempt:"relay",form:form.form},()=>true);}catch(error){denied=error.code==="not-coordinator";}assert(denied,"old coordinator could begin publication");
var publication=run("publish",{lease,attempt:"relay",form:form.form});save("publication",publication);
var raw=await driver.coordinatorEffect(ledger,"publish",{lease,attempt:"relay",form:form.form},()=>tool.ask({html:${quoted(ask("Coordinator relay"))}}));
save("coordinator-answer",raw);
var picked=raw.details?.answers?.find(a=>a.name==="answer")?.answer;
assert(raw.text?.startsWith("User answers:") && picked==="Proceed","no submitted coordinator answer");
assert(publication.question.method==="form"&&publication.question.html.includes('name="answer"'),"app form controls changed");
var answer={status:"answered",source:path.join(evidence,"coordinator-answer.json"),value:{answer:picked}};
var refused=call("answer",{lease:old.lease,attempt:"relay",form:form.form,answer});save("superseded-answer",refused);assert(refused.code==="not-coordinator","old coordinator could answer");
run("answer",{lease,attempt:"relay",form:form.form,answer});
var completion=await worker.wait();save("relay-completion",completion);assert(typeof completion==="string" && completion.includes("Isolation: no changes captured."),"no actual isolation notice");
var settled=await watch("relay",wake.cursor);save("settled",settled);assert(settled.events.some(e=>e.type==="form-delivery")&&settled.events.some(e=>e.type==="complete"),"no completed relay");
var lost=start("lost",${quoted(lostBinding)});
var lostWorker=await driver.coordinatorEffect(ledger,"dispatch",{lease,attempt:"lost"},()=>agent("Disposable lost-kernel proof. Use binding "+${quoted(lostBinding)}+". Shared checkout: "+process.cwd()+". This fixture records no product Verdict.",{agent:"vstack-verifier",label:"JournalLost",isolated:true,apply:false,merge:false}));
var stopped=await watch("lost",lost.cursor);save("lost",stopped);assert(stopped.events.some(e=>e.type==="start" && e.kernel.started) && stopped.events.some(e=>e.reason==="dead-kernel"),"no observed lost kernel");
var lostResult=await lostWorker.wait();save("lost-completion",lostResult);
save("passed",{relay:worker.id,lost:lostWorker.id,wake:wake.wake,stop:stopped.wake});
`;
const relayChild = `
const {trackVerifier,readVerifierBinding}=await import(${quoted(progress)});
const binding=readVerifierBinding(${quoted(firstBinding)}), progress=trackVerifier(binding,error=>print(String(error)));
try {
  progress.append({type:"step-start",step:"fixture"});
  const args=["bun",${quoted(drive)},"--plugin",${quoted(plugin)},"--run",${quoted(appRun)},"--name","waiting-app","--rpc-ui","--replies",${quoted(localFixture)},"--journal-binding",${quoted(firstBinding)},${quoted(JSON.stringify({ type: "prompt", message: "Show the disposable app's pending form." }))}];
  const child=Bun.spawn(args,{stdout:"pipe",stderr:"pipe"});
  const [exit,stdout,stderr]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
  await Bun.write(binding.evidence+"/controller.json",JSON.stringify({exit,stdout,stderr}));
  const response=JSON.parse((await Bun.file(${quoted(join(appRun, "waiting-app/ui-responses.jsonl"))}).text()).trim());
  if(exit || response.response?.data?.answer!=="Proceed") throw new Error("Controller did not receive the coordinator answer: "+stderr);
  progress.append({type:"step-exit",step:"fixture",outcome:"passed"});
  progress.complete();
} finally {progress.stopHeartbeat();}
`;
const lostChild = `
const {trackVerifier,readVerifierBinding}=await import(${quoted(progress)});
trackVerifier(readVerifierBinding(${quoted(lostBinding)}),error=>print(String(error)));
setTimeout(()=>process.exit(78),1000);
await Bun.sleep(5000);
`;
const cell = (code: string) => ({ tool: "eval", args: { language: "js", code } });
const replies = join(evidence, "replies.json"), ui = join(evidence, "coordinator-ui.json");
writeFileSync(replies, JSON.stringify([cell(parent), cell(relayChild), { text: "The scripted controller finished." },
  cell(lostChild), { text: "The scripted loss provides no Verdict." }, { text: "Journal journey finished." }]));
writeFileSync(ui, JSON.stringify([{ data: { answer: "Proceed" } }]));
const result = Bun.spawnSync([process.execPath, drive, "--plugin", plugin, "--run", run, "--name", "verifier-journal", "--session", "--rpc-ui", "--replies", replies, "--ui-replies", ui,
  JSON.stringify({ type: "prompt", message: "Drive disposable Verifier journal transport through the supplied scripts." })], { stdout: "pipe", stderr: "pipe" });
writeFileSync(join(evidence, "drive.json"), JSON.stringify({ exit: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() }));
if (result.exitCode || !(await Bun.file(join(evidence, "passed.json")).exists())) throw new Error(`Journal journey incomplete. Read ${evidence} and the RPC log.`);
console.log(JSON.stringify({ journal: "passed", evidence }));
