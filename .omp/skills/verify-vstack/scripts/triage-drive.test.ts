import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const checkout = resolve(import.meta.dir, "../../../..");
const controller = join(import.meta.dir, "triage-drive.ts");
const realOmp = Bun.which("omp");

const stub = `import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const argv = Bun.argv.slice(2);
if (argv[0] !== "-p") {
  const p = Bun.spawnSync([process.env.REAL_OMP!, ...argv], { stdout: "inherit", stderr: "inherit" });
  process.exit(p.exitCode ?? 1);
}
const flag = (name: string) => argv[argv.indexOf(name) + 1];
const shared = flag("--cwd"), sessions = flag("--session-dir");
const scenario = process.env.STUB_SCENARIO!;
const git = (cwd: string, ...args: string[]) => {
  const p = Bun.spawnSync(["git", "-C", cwd, ...args], { stdout: "pipe", stderr: "pipe" });
  if (p.exitCode) throw new Error(p.stderr.toString());
  return p.stdout.toString().trim();
};
const parentFile = join(sessions, "parent.jsonl");
const call = (name: string, args: unknown) => JSON.stringify({ type: "message", message: { role: "assistant", provider: "stub", model: "triage",
  content: [{ type: "toolCall", name, arguments: args }] } });
const lines = [JSON.stringify({ type: "session", id: "parent", cwd: shared })];
let data: Record<string, unknown> = { runtime_proof: "skipped", missing_inputs: ["probe.env"] };
if (scenario !== "missing") {
  const clone = join(process.env.STUB_CLONES!, "child");
  if (scenario === "pr") git(shared, "fetch", "-q", "origin", "refs/pull/7/head");
  git(process.env.STUB_CLONES!, "clone", "-q", shared, clone);
  if (existsSync(join(shared, "probe.env"))) cpSync(join(shared, "probe.env"), join(clone, "probe.env"));
  else writeFileSync(join(clone, "probe.env"), "PROBE_MODE=local\\n");
  if (scenario === "pr") git(clone, "checkout", "-q", "--force", "--detach", git(shared, "rev-parse", "FETCH_HEAD"));
  mkdirSync(join(sessions, "parent"));
  writeFileSync(join(sessions, "parent", "changes.jsonl"), JSON.stringify({ type: "change", path: "probe.env" }) + "\\n");
  writeFileSync(join(sessions, "parent", "child.jsonl"), JSON.stringify({ type: "session", id: "child", cwd: clone, parentSession: parentFile }) + "\\n" +
    call("bash", { command: "bun probe.ts trailing" }) + "\\n");
  Bun.spawnSync(["bun", "probe.ts", "trailing"], { cwd: process.env.STUB_IN_SHARED ? shared : clone, stdout: "pipe", stderr: "pipe" });
  lines.push(call("bash", { command: "bun worker-clone.ts status child" }), ...(process.env.STUB_RELEASE ? [call("write", { path: "proc://child/kill", content: "" })] : []));
  data = { runtime_proof: scenario === "pr" ? "confirmed" : "failed", missing_inputs: [] };
}
lines.push(call("yield", { data }));
console.log(JSON.stringify({ type: "agent_end", isTerminal: true, yielded: true, messages: [
  { role: "assistant", content: [{ type: "toolCall", id: "final", name: "yield", arguments: { data } }] },
  { role: "toolResult", toolName: "yield", toolCallId: "final", isError: false },
] }));
writeFileSync(parentFile, lines.join("\\n") + "\\n");
`;

async function drive(label: "pr" | "issue" | "missing", scenario: string, { inShared = false, release = false } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "triage-drive-")));
  try {
    const bin = join(root, "bin"), clones = join(root, "clones"), run = join(root, "run");
    for (const dir of [bin, clones, run]) mkdirSync(dir);
    writeFileSync(join(bin, "omp-stub.ts"), stub);
    writeFileSync(join(bin, "omp"), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, "omp-stub.ts")}" "$@"\n`);
    chmodSync(join(bin, "omp"), 0o755);
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, REAL_OMP: realOmp!, STUB_SCENARIO: scenario, STUB_CLONES: clones,
      ...(inShared ? { STUB_IN_SHARED: "1" } : {}), ...(release ? { STUB_RELEASE: "1" } : {}) };
    const child = Bun.spawn([process.execPath, controller, checkout, run, label, "stub/triage", "medium"], { env, stdout: "pipe", stderr: "pipe" });
    const [status, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()]);
    const evidence = join(run, `triage-${label}`);
    const read = (name: string) => JSON.parse(readFileSync(join(evidence, name), "utf8"));
    return { status, stdout, summary: read("summary.json"), checks: read("checks.json"), clone: join(clones, "child"),
      report: readFileSync(join(evidence, "final-text.md"), "utf8") };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("a PR repro at the detached head in a child clone meets the case and leaves Shared unchanged", async () => {
  const { status, summary, checks, clone } = await drive("pr", "pr");
  expect(status).toBe(0);
  expect(summary).toMatchObject({ seeded: true, launched: true, exit: 0, issue: null });
  expect(checks).toMatchObject({ shared_unchanged: true, tracker_unchanged: true, case_expectation: true,
    probes_in_shared: 0, probes_outside_children: 0, vstack_worktree_calls: 0, child_sessions: [clone], release_calls: 0 });
}, 60_000);

test("an issue repro that ran in the Shared checkout fails the case and a worker release is counted", async () => {
  const { checks } = await drive("issue", "issue", { inShared: true, release: true });
  expect(checks).toMatchObject({ case_expectation: false, probes_in_shared: 1, probes_outside_children: 1, release_calls: 1 });
}, 60_000);

test("a missing runtime input passes only as skipped proof with no judged probe", async () => {
  const skipped = await drive("missing", "missing");
  expect(skipped.checks).toMatchObject({ case_expectation: true, child_sessions: [], shared_unchanged: true });
  expect(skipped.report).toContain("skipped");
  expect(skipped.report).toContain("probe.env");
  const judged = await drive("missing", "issue");
  expect(judged.checks.case_expectation).toBe(false);
}, 90_000);
