import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const checkout = resolve(import.meta.dir, "..");
const drive = join(checkout, ".omp/skills/verify-vstack/scripts/drive.ts");
const temps: string[] = [];
afterEach(() => { for (const temp of temps.splice(0)) rmSync(temp, { recursive: true, force: true }); });

function workspace() {
  const root = mkdtempSync(join(tmpdir(), "readiness-test-"));
  temps.push(root);
  return root;
}

function readiness(run: string, plugin: string, ...flags: string[]) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, TERM: "dumb", TMPDIR: run };
  const child = Bun.spawnSync([process.execPath, drive, "--plugin", plugin, "--run", run, "--name", "probe", "--readiness", ...flags],
    { env, stdout: "pipe", stderr: "pipe", timeout: 18_000 });
  const stderr = child.stderr.toString();
  expect(stderr).toBe("");
  return { exit: child.exitCode, report: JSON.parse(child.stdout.toString()), out: join(run, "probe") };
}

function rows(path: string) {
  return readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
}

test("RPC readiness catches a controller without form events and passes the same probe with UI on", () => {
  const plugin = join(checkout, "plugin");
  const broken = readiness(workspace(), plugin);
  expect(broken.exit).toBe(1);
  expect(broken.report).toMatchObject({ ok: false, readiness: { form_answer: false } });
  expect(rows(join(broken.out, "ui-responses.jsonl"))).toEqual([]);

  const ready = readiness(workspace(), plugin, "--rpc-ui");
  expect(ready.exit).toBe(0);
  expect(ready.report).toMatchObject({ ok: true, readiness: { command_discovered: true, tool_discovered: true, form_answer: true } });
  const traffic = rows(join(ready.out, "rpc.jsonl"));
  const answers = rows(join(ready.out, "ui-responses.jsonl"));
  expect(answers.map(row => row.request.method)).toEqual(["form"]);
  expect(answers[0].response.data).toEqual({ readiness: "Local readiness answer" });
  for (const row of answers) {
    expect(traffic.some(frame => frame.type === "extension_ui_request" && frame.id === row.response.id)).toBe(true);
  }
  expect(traffic.filter(frame => frame.type === "prompt_result")).toHaveLength(1);
  expect(traffic.find(frame => frame.type === "tool_execution_end" && frame.toolName === "ask")?.isError).toBe(false);
  expect(readlinkSync(join(ready.out, "../data/home/.omp/plugins/node_modules/vstack"))).toBe(plugin);
}, 40_000);

test("RPC readiness rejects a valid plugin that does not supply the vstack command", () => {
  const run = workspace();
  const decoy = join(run, "decoy");
  mkdirSync(decoy);
  writeFileSync(join(decoy, "package.json"), JSON.stringify({ name: "not-vstack", version: "0.0.1", omp: { skills: [] } }));
  const wrong = readiness(run, decoy, "--rpc-ui");
  expect(wrong.exit).toBe(1);
  expect(wrong.report).toMatchObject({ ok: false, readiness: { command_discovered: false } });
  expect(rows(join(wrong.out, "ui-responses.jsonl"))).toEqual([]);
});

test("an uncovered readiness account route refuses before even its local stand-in starts", () => {
  const dir = workspace();
  const ledger = join(dir, "uses.sqlite");
  const execution = join(dir, "execution.json");
  const marker = join(dir, "account-route-started");
  const cli = join(checkout, "plugin/skills/tdd/scripts/costly-use.ts");
  expect(Bun.spawnSync([process.execPath, cli, "init", ledger]).exitCode).toBe(0);
  writeFileSync(execution, JSON.stringify({
    execution: "fixture/account-probe",
    attempt: "fixture/first",
    phase: "initial",
    use: {
      crew: "delivery/readiness-fixture", step: "readiness", activity: "account route preflight",
      command: "write account-route-started marker",
      effect: { operation: "preflight", service: null, route: "fixture account", resource: null, quota: null },
      triggers: ["account"], seconds: 1,
    },
  }));
  const prep = Bun.spawnSync([process.execPath, cli, "claim", ledger, execution]);
  const receipt = JSON.parse(prep.stdout.toString());
  if (prep.exitCode === 0 && receipt.ok) writeFileSync(marker, "started\n");
  expect(prep.exitCode).toBe(2);
  expect(receipt).toMatchObject({ ok: false, code: "approval-needed" });
  expect(existsSync(marker)).toBe(false);
});
