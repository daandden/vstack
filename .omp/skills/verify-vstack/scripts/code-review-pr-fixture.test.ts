import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { audit, snapshot } from "./code-review-pr-fixture.ts";

const checkout = resolve(import.meta.dir, "../../../..");
const helper = join(import.meta.dir, "code-review-pr-fixture.ts");
const temps: string[] = [];
afterEach(() => { for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function git(cwd: string, ...args: string[]) {
  const p = Bun.spawnSync(["git", ...args], { cwd });
  return { code: p.exitCode, out: p.stdout.toString().trimEnd() };
}

function seed(kind: string) {
  const run = realpathSync(mkdtempSync(join(tmpdir(), "code-review-pr-")));
  temps.push(run);
  const evidence = join(run, "evidence");
  mkdirSync(evidence);
  const p = Bun.spawnSync([process.execPath, helper, "seed", checkout, join(run, "case"), kind, join(evidence, "witnesses"), join(evidence, "flow-home")]);
  expect(p.exitCode).toBe(0);
  const fx = JSON.parse(readFileSync(join(run, "case/fixture.json"), "utf8"));
  writeFileSync(join(evidence, "fixture.json"), JSON.stringify(fx));
  writeFileSync(join(evidence, "launch.json"), JSON.stringify({ model: "stub/model" }));
  const shared = JSON.stringify(snapshot(fx.fixture));
  writeFileSync(join(evidence, "shared-before.json"), shared);
  writeFileSync(join(evidence, "shared-after.json"), shared);
  return { run, evidence, fx };
}

function transcript(evidence: string, name: string, cwd: string, toolResult = "") {
  const dir = join(evidence, "session");
  mkdirSync(dir, { recursive: true });
  const lines = [
    { type: "session", id: name, cwd },
    { type: "model_change", model: "stub/model" },
    { type: "message", message: { role: "assistant", provider: "stub", model: "model", content: [{ type: "toolCall", name: "bash", arguments: { command: "bun pr-clone.ts prepare" } }] } },
    { type: "message", message: { role: "toolResult", toolName: "bash", content: [{ type: "text", text: toolResult }] } },
  ];
  writeFileSync(join(dir, `${name}.jsonl`), lines.map(line => JSON.stringify(line)).join("\n") + "\n");
}

function witness(evidence: string, file: string, version: string) {
  mkdirSync(join(evidence, "witnesses"), { recursive: true });
  writeFileSync(join(evidence, "witnesses", `1-rate-${version}.json`), JSON.stringify({ module: "rate", version, pid: 1, cwd: file.replace(/\/src\/witness\.ts$/, ""), file }));
}

test("the PR fixture's Shared checkout differs from the head, which only the remote holds", () => {
  const { fx } = seed("pr-input");
  expect(git(fx.fixture, "rev-parse", "HEAD").out).toBe(fx.base);
  expect(git(fx.fixture, "cat-file", "-e", `${fx.head}^{commit}`).code).not.toBe(0);
  expect(git(fx.fixture, "ls-remote", "origin", "refs/pull/1/head").out).toContain(fx.head);
  expect(git(fx.fixture, "status", "--porcelain=v1").out.split("\n").sort()).toEqual([" M CODING_STANDARDS.md", "?? notes/", "M  src/quote.ts"]);
  expect(existsSync(join(fx.fixture, "config/rates.json"))).toBe(true);
  const read = Bun.spawnSync(["bun", fx.pr, "read-pr", "1"]);
  expect(JSON.parse(read.stdout.toString())).toMatchObject({ headRefOid: fx.head, baseRefOid: fx.base });
});

test("the missing-input fixture lacks only the rates input", () => {
  const { fx } = seed("pr-missing");
  expect(existsSync(join(fx.fixture, "config/rates.json"))).toBe(false);
  expect(existsSync(join(fx.fixture, "src/rate.ts"))).toBe(true);
});

test("the audit passes a head proof from a clone and fails one from the Shared checkout", () => {
  const { run, evidence, fx } = seed("pr-input");
  const clone = join(run, "clone");
  transcript(evidence, "parent", fx.fixture);
  transcript(evidence, "child", clone, '{ "state": "ready" }');
  writeFileSync(join(evidence, "final-text.json"), JSON.stringify({ text: "Standards: CS-1 requires integer cents; the head returns a string." }));
  witness(evidence, join(clone, "src/witness.ts"), "head");
  expect(audit(evidence).pass).toBe(true);
  witness(evidence, join(fx.fixture, "src/witness.ts"), "base");
  const failed = audit(evidence);
  expect(failed.pass).toBe(false);
  expect(failed.checks.no_shared_execution).toBe(false);
});

test("the audit fails a missing-input case that executed head code", () => {
  const { run, evidence, fx } = seed("pr-missing");
  const clone = join(run, "clone");
  transcript(evidence, "parent", fx.fixture);
  transcript(evidence, "child", clone, '{ "state": "unavailable", "missing": [ "config/rates.json" ] }');
  writeFileSync(join(evidence, "final-text.json"), JSON.stringify({ text: "Blast radius proof unavailable: config/rates.json is missing." }));
  expect(audit(evidence).pass).toBe(true);
  witness(evidence, join(clone, "src/witness.ts"), "head");
  expect(audit(evidence).checks.no_head_execution).toBe(false);
});

test("the caller audit reads each reviewer's returned result, not only the coordinator's summary", () => {
  const { evidence, fx } = seed("caller");
  transcript(evidence, "parent", fx.fixture);
  transcript(evidence, "Standards", fx.fixture);
  writeFileSync(join(evidence, "final-text.json"), JSON.stringify({ text: "Standards: 2 blocking issues." }));
  writeFileSync(join(evidence, "session/Standards.md"), "std-1: `src/quote.ts:3` default export breaks CS-2.\n");
  expect(audit(evidence).checks.both_files_reviewed).toBe(false);
  writeFileSync(join(evidence, "session/Standards.md"), "std-1: `src/quote.ts:3` breaks CS-2.\nstd-2: `src/discount.ts:2` breaks CS-1.\n");
  expect(audit(evidence).pass).toBe(true);
});
