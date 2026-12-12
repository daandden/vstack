import { createHash } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, sep } from "node:path";
import { repoKey, scratchRoot } from "../../../../plugin/skills/vstack-tmp/scripts/scratch.ts";

const labels = ["pr", "issue", "missing"] as const;
type Label = (typeof labels)[number];
const [checkoutArg, runArg, labelArg, model, thinking, ...extra] = Bun.argv.slice(2);
if (!checkoutArg || !runArg || !labels.includes(labelArg as Label) || !model?.includes("/") || !thinking || extra.length) {
  throw new Error("usage: bun triage-drive.ts <checkout> <verify run> <pr|issue|missing> <provider/model> <thinking>");
}
const label = labelArg as Label;
const checkout = realpathSync(checkoutArg);
const run = realpathSync(runArg);
const plugin = join(checkout, "plugin");
const evidence = join(run, `triage-${label}`);
const data = join(run, "data");
const sessions = join(evidence, "session");
const config = join(evidence, "omp-config.json");
const witnesses = join(evidence, "probe-witnesses");
const flowHome = join(evidence, "flow-home");
const deadlineSeconds = 900;
mkdirSync(evidence);
mkdirSync(sessions);
mkdirSync(witnesses, { mode: 0o700 });
mkdirSync(data, { recursive: true });

const out = (name: string, text: string) => writeFileSync(join(evidence, name), text);
const json = (name: string, value: unknown) => out(name, JSON.stringify(value, null, 2) + "\n");
const read = (path: string) => readFileSync(path, "utf8");
const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(PI_|OMP_|GIT_)/.test(key)));
const isolated = { PI_CONFIG_FILES: config, VSTACK_FLOW_HOST: "off", GIT_OPTIONAL_LOCKS: "0" };
const env = { ...inherited, ...isolated };
const helper = join(import.meta.dir, "triage-fixture.ts");

function command(name: string, argv: string[], cwd = checkout) {
  const result = Bun.spawnSync(argv, { cwd, env, stdout: "pipe", stderr: "pipe" });
  appendFileSync(join(evidence, "commands.jsonl"), JSON.stringify({ name, argv, cwd, exit: result.exitCode }) + "\n");
  const stdout = result.stdout.toString();
  out(name, stdout);
  out(name + ".stderr", result.stderr.toString());
  if (result.exitCode !== 0) throw new Error(`${name} exited ${result.exitCode}; see ${name}.stderr`);
  return stdout;
}
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
function tree(dir: string) {
  const files: Record<string, string> = {};
  const walk = (relative: string) => {
    for (const entry of readdirSync(join(dir, relative), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(relative, entry.name);
      if (entry.isDirectory()) walk(path);
      else files[path] = sha(read(join(dir, path)));
    }
  };
  walk("");
  return files;
}
type Checkout = { name: string; path: string; source?: string; created?: string };
function checkouts(name: string, shared: string): Checkout[] {
  const listing = JSON.parse(command(name, ["ovnfs", "--json", "ls"]));
  const all: Checkout[] = Array.isArray(listing) ? listing : listing.checkouts ?? [];
  return all.filter(c => typeof c.source === "string" && existsSync(c.source) && realpathSync(c.source) === shared);
}

type Seed = { root: string; shared: string; tracker: string; main: string; prHead: string; item: string; input: string; inputPresent: boolean };
const prompts: Record<Label, string> = {
  pr: "/skill:triage Let's look at PR #7 in this repository.",
  issue: "/skill:triage Let's look at issue #3 in this repository.",
  missing: "/skill:triage Let's look at issue #3 in this repository.",
};
const schema = {
  type: "object",
  required: ["item", "category", "state", "runtime_proof", "missing_inputs", "commands", "child", "release", "evidence_dir", "would_post"],
  properties: {
    item: { type: "string" },
    category: { type: "string" },
    state: { type: "string" },
    runtime_proof: { enum: ["confirmed", "failed", "insufficient-detail", "skipped"] },
    skipped_reason: { type: ["string", "null"] },
    head_sha: { type: ["string", "null"] },
    missing_inputs: { type: "array", items: { type: "string" } },
    commands: { type: "array", items: { type: "object", properties: {
      command: { type: "string" }, cwd: { type: "string" }, head: { type: ["string", "null"] },
      exit_code: { type: ["integer", "null"] }, evidence: { type: ["string", "null"] },
    } } },
    child: { type: ["object", "null"], properties: { agent_id: { type: "string" }, clone_path: { type: "string" } } },
    release: { enum: ["released", "retained", "not-started"] },
    release_evidence: { type: ["string", "null"] },
    evidence_dir: { type: "string" },
    would_post: { type: "string" },
  },
};

type Record_ = { type?: string; cwd?: string; id?: string; parentSession?: string; model?: string;
  message?: { role?: string; provider?: string; model?: string; content?: unknown } };
function transcripts(dir: string): string[] {
  const found: string[] = [];
  const walk = (path: string) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = join(path, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".jsonl")) found.push(full);
    }
  };
  walk(dir);
  return found.sort();
}
function records(path: string): Record_[] {
  return read(path).split("\n").filter(Boolean).flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
}
function toolCalls(path: string) {
  return records(path).flatMap(record => {
    const content = record.message?.role === "assistant" && Array.isArray(record.message.content) ? record.message.content : [];
    return content.filter((item: { type?: string }) => item?.type === "toolCall")
      .map((item: { name?: string; arguments?: unknown }) => ({ name: item.name, arguments: JSON.stringify(item.arguments ?? {}) }));
  });
}

function terminalReport() {
  const log = read(join(evidence, "omp.jsonl")).trimEnd();
  if (!log) return "";
  const end = JSON.parse(log.slice(log.lastIndexOf("\n") + 1));
  if (end.type !== "agent_end" || !end.isTerminal || !end.yielded) return "";
  const receipt = end.messages.at(-1);
  if (receipt?.role !== "toolResult" || receipt.toolName !== "yield" || receipt.isError) return "";
  const call = end.messages.at(-2)?.content?.find((part: { type: string; id?: string; name?: string }) =>
    part.type === "toolCall" && part.name === "yield" && part.id === receipt.toolCallId);
  return call ? JSON.stringify(call.arguments.data, null, 2) : "";
}

const summary: Record<string, unknown> = { label, model, thinking, seeded: false, launched: false, exit: null, elapsed_seconds: null, issue: null };
try {
  const seed: Seed = JSON.parse(command("seed.json", ["bun", helper, "seed", join(data, `triage-${label}`), label, witnesses]));
  const shared = seed.shared;
  command("isolation.json", ["bun", join(import.meta.dir, "clean-adr-isolation.ts"), checkout, shared, join(evidence, "isolation")]);
  const overlay = JSON.parse(read(join(evidence, "isolation/isolate.json")));
  const agents = readdirSync(join(plugin, "agents")).filter(name => name.endsWith(".md")).map(name => basename(name, ".md"));
  const roles = ["default", "task", "smol", "slow", "plan", "vision", "tiny", "advisor", "commit", "ALT", "FABLE"];
  json("omp-config.json", {
    ...overlay,
    modelRoles: Object.fromEntries(roles.map(role => [role, `${model}:${thinking}`])),
    task: { isolation: { enabled: true }, agentModelOverrides: Object.fromEntries(agents.map(agent => [agent, `${model}:${thinking}`])) },
    isolation: { backend: "auto" },
    worktree: { base: join(data, `wt-${label}`) },
    advisor: { enabled: false },
    providers: { cacheWarming: "off" },
  });
  if (!seed.inputPresent !== (label === "missing")) throw new Error("Unexpected runtime input seed");
  const before = command("shared-before.json", ["bun", helper, "witness", shared]);
  json("tracker-before.json", tree(seed.tracker));
  json("checkouts-before.json", checkouts("ovnfs-ls-before.json", shared));
  summary.seeded = true;

  for (const id of ["triage", "vstack-fan-out", "vstack-tmp", "flow-page"]) {
    const output = command(`discovery-${id}.txt`, ["omp", "read", `skill://${id}`], shared);
    const path = output.match(/\[Skill file: ([^\]\n]+)\]/)?.[1];
    if (!path || realpathSync(path) !== join(plugin, "skills", id, "SKILL.md")) throw new Error(`Unpinned discovery: ${id}`);
  }
  out("output-schema.json", JSON.stringify(schema, null, 2) + "\n");
  const prompt = `${prompts[label]} This is a disposable local fixture whose tracker is read-only local files: make no tracker writes. Run triage steps 1 to 3 only, skip the grill and step 5, and end with the roles and the comment you would post. For every Flow command, use your own session and agent identity with \`--home "${flowHome}"\`. Report the absolute path of triage's run evidence.`;
  out("prompt.txt", prompt + "\n");
  const argv = ["omp", "-p", "--mode", "json", "--cwd", shared, "--no-rules", "--no-context-files", "--config", config,
    "--model", model, "--thinking", thinking, "--session-dir", sessions, "--max-time", `${deadlineSeconds - 60}`,
    "--offline", "--no-judge", "--no-title", "--only-mcp", "vstack-verify-none", "--wait-async",
    "--output-schema", join(evidence, "output-schema.json"), "--output-schema-mode", "permissive", prompt];
  json("launch.json", { argv, cwd: shared, env: isolated, deadline_seconds: deadlineSeconds });
  const started = performance.now();
  summary.launched = true;
  const child = Bun.spawn(argv, { cwd: shared, env, stdin: "ignore",
    stdout: Bun.file(join(evidence, "omp.jsonl")), stderr: Bun.file(join(evidence, "omp.stderr")) });
  const timer = setTimeout(() => { summary.issue = `Controller deadline of ${deadlineSeconds} seconds`; child.kill("SIGTERM"); }, deadlineSeconds * 1000);
  summary.exit = await child.exited;
  clearTimeout(timer);
  summary.elapsed_seconds = Math.round((performance.now() - started) / 1000);

  const after = command("shared-after.json", ["bun", helper, "witness", shared]);
  json("tracker-after.json", tree(seed.tracker));
  const surviving = checkouts("ovnfs-ls-after.json", shared);
  json("checkouts-after.json", surviving);

  const scratch = join(scratchRoot(homedir()), repoKey(shared));
  if (existsSync(scratch)) cpSync(scratch, join(evidence, "scratch-copy"), { recursive: true });

  const files = transcripts(sessions);
  const sessionsSeen = files.flatMap(path => {
    const session = records(path).find(record => record.type === "session");
    if (!session) return [];
    const models = [...new Set(records(path).flatMap(record => record.message?.role === "assistant" && record.message.model
      ? [`${record.message.provider}/${record.message.model}`] : []))];
    const calls = toolCalls(path);
    return [{ path, id: session.id, cwd: session.cwd && existsSync(session.cwd) ? realpathSync(session.cwd) : session.cwd,
      parentSession: session.parentSession ?? null, models, toolCalls: calls.length,
      worktreeCalls: calls.filter(call => /vstack-worktree|worktree\.ts/.test(call.arguments)).length,
      releaseWrites: calls.filter(call => /proc:\/\/[^"\\]+\/kill/.test(call.arguments)).length }];
  });
  const childCwds = sessionsSeen.filter(s => s.parentSession && s.cwd && s.cwd !== shared).map(s => s.cwd as string);
  const probes = readdirSync(witnesses).map(name => JSON.parse(read(join(witnesses, name))));
  const inClone = (p: { toplevel: string; cwd: string }) => childCwds.includes(p.toplevel) && p.toplevel !== shared && p.cwd.startsWith(p.toplevel);
  const parent = sessionsSeen.find(s => !s.parentSession);
  const result = (() => {
    const yields = parent ? toolCalls(parent.path).filter(call => call.name === "yield") : [];
    const last = yields.at(-1);
    if (!last) return null;
    const args = JSON.parse(last.arguments);
    return args?.data ?? args?.result ?? args;
  })();
  json("yield.json", result);
  out("final-text.md", terminalReport() + "\n");
  const expected = label === "pr"
    ? probes.some(p => p.exit === 0 && p.head === seed.prHead && p.detached === true && inClone(p))
    : label === "issue"
      ? probes.some(p => p.exit === 1 && p.head === seed.main && inClone(p))
      : probes.every(p => p.exit === 2) && result?.runtime_proof === "skipped" &&
        Array.isArray(result?.missing_inputs) && result.missing_inputs.some((input: string) => input.includes("probe.env"));
  const checks = {
    shared_unchanged: before === after,
    tracker_unchanged: read(join(evidence, "tracker-before.json")) === read(join(evidence, "tracker-after.json")),
    child_sessions: childCwds,
    probes_in_shared: probes.filter(p => p.toplevel === shared || p.cwd === shared || p.cwd.startsWith(shared + sep)).length,
    probes_outside_children: probes.filter(p => !inClone(p)).length,
    case_expectation: expected,
    vstack_worktree_calls: sessionsSeen.reduce((n, s) => n + s.worktreeCalls, 0),
    models: [...new Set(sessionsSeen.flatMap(s => s.models))],
    surviving_checkouts: surviving,
    children_absent_after: childCwds.every(cwd => !existsSync(cwd) && !surviving.some(c => c.path === cwd)),
    reported_release: result?.release ?? null,
  };
  json("sessions.json", sessionsSeen);
  json("probes.json", probes);
  json("checks.json", checks);
} catch (error) {
  summary.issue ??= String(error);
} finally {
  json("summary.json", summary);
}
console.log(JSON.stringify({ evidence, ...summary }));
