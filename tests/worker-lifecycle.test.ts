import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { writeExecutable } from "./support/executable.ts";

const checkout = resolve(import.meta.dir, "..");
const script = join(checkout, ".omp/skills/verify-vstack/scripts/worker-lifecycle.ts");

test.each([false, true])("worker-lifecycle discovers the ovnfs namespace under the calling home, overrides=%s", overrides => {
  const fixture = mkdtempSync(join(tmpdir(), "lifecycle-ovnfs-"));
  try {
    const bin = join(fixture, "bin"), home = join(fixture, "caller"), run = join(fixture, "run");
    const configured = { state: join(fixture, "configured's state"), mount: join(fixture, "configured $mount") };
    const override = { state: join(fixture, "override's state"), mount: join(fixture, "override $mount") };
    const expected = overrides ? override : configured;
    const calls = join(fixture, "ovnfs.log");
    mkdirSync(bin); mkdirSync(home);
    writeExecutable(join(bin, "ovnfs"), "bun", `
      import { appendFileSync } from "node:fs";
      const args = Bun.argv.slice(2);
      const env = process.env;
      appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ args, home: env.HOME, state: env.OVNFS_STATE, mount: env.OVNFS_MOUNT }) + "\\n");
      console.log(JSON.stringify({ state: env.OVNFS_STATE ?? ${JSON.stringify(configured.state)}, mount: env.OVNFS_MOUNT ?? ${JSON.stringify(configured.mount)} }));
    `);
    writeExecutable(join(bin, "omp"), "bun", `
      const [command, set, key, value] = Bun.argv.slice(2);
      if (command === "config" && set === "set" && key === "ovnfs.path") {
        const probe = Bun.spawnSync([value, "--json", "status"], { env: process.env });
        if (probe.exitCode) process.exit(probe.exitCode);
        console.error("fixture stopped before live drive");
        process.exit(1);
      }
    `);
    const proc = Bun.spawnSync([process.execPath, script, checkout, run], {
      env: { PATH: `${bin}:${process.env.PATH}`, HOME: home, ...(overrides ? { OVNFS_STATE: override.state, OVNFS_MOUNT: override.mount } : {}) },
    });
    expect(proc.exitCode).toBe(1);
    expect(proc.stderr.toString()).toContain("fixture stopped before live drive");
    expect(readFileSync(calls, "utf8").trim().split("\n").map(line => JSON.parse(line))).toEqual([
      { args: ["--json", "status"], home, ...(overrides ? override : {}) },
      { args: ["--json", "status"], home: join(run, "data", "home"), ...expected },
    ]);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

const audit = join(checkout, ".omp/skills/verify-vstack/scripts/release-calls.ts");

test.each([
  ["write", { path: "proc://Impl323/kill", content: "" }, 1, 0],
  ["eval", { code: 'await tool.write({ path: "proc://Impl323/kill", content: "" })' }, 1, 0],
  ["eval", { code: 'await tool.write({ path: "proc://" + worker.id + "/kill", content: "" })' }, 0, 1],
  ["eval", { code: 'const service = "verify-app-7"; await tool.write({path: `proc://${service}/kill`, content: ""})' }, 0, 1],
  ["bash", { command: "bun '/vstack/scripts/worker-clone.ts' processes Impl323 --before before.json" }, 1, 0],
  ["bash", { command: 'cli=$(realpath skill://vstack-fan-out/scripts/worker-clone.ts); bun "$cli" processes Impl323' }, 1, 0],
  ["bash", { command: 'T=/vstack/scripts/worker-clone.ts; bun "$T" processes Impl323' }, 1, 0],
  ["bash", { command: 'T=/vstack/scripts/worker-clone.ts; bun "$other" processes Impl323' }, 0, 0],
  ["bash", { command: "bun /vstack/scripts/worker-clone.ts status Impl323" }, 0, 0],
  ["write", { path: "proc://verify-app-7/kill", content: "" }, 0, 0],
  ["read", { path: "proc://" }, 0, 0],
])("the transcript audit classifies %s %j", (name, args, removed, unresolved) => {
  const sessions = mkdtempSync(join(tmpdir(), "release-calls-"));
  try {
    mkdirSync(join(sessions, "parent"));
    const call = { type: "message", message: { role: "assistant", content: [{ type: "toolCall", name, arguments: args }] } };
    writeFileSync(join(sessions, "parent.jsonl"), `${JSON.stringify({ type: "session", id: "parent" })}\n${JSON.stringify(call)}\n`);
    writeFileSync(join(sessions, "parent", "Impl323.jsonl"), `${JSON.stringify({ type: "session", id: "child" })}\n`);
    const result = Bun.spawnSync([process.execPath, audit, sessions]);
    expect(result.exitCode).toBe(removed ? 1 : unresolved ? 3 : 0);
    const report = JSON.parse(result.stdout.toString());
    expect(report.removed).toHaveLength(removed);
    expect(report.unresolved).toHaveLength(unresolved);
    if (unresolved) expect(report.unresolved[0]).toMatchObject({ path: join(sessions, "parent.jsonl"), name, arguments: JSON.stringify(args) });
  } finally {
    rmSync(sessions, { recursive: true, force: true });
  }
});

test.each([
  [null, "no transcripts", []],
  ['{"type":"session","id":"parent"}\n{"type":', "parent.jsonl:2", []],
  ['{"type":"session","id":"parent"}', "Impl323", ["Impl323"]],
])("the transcript audit refuses incomplete evidence: %s", (content, problem, expected) => {
  const sessions = mkdtempSync(join(tmpdir(), "release-calls-"));
  try {
    if (content !== null) writeFileSync(join(sessions, "parent.jsonl"), content);
    const result = Bun.spawnSync([process.execPath, audit, sessions, ...expected]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain(problem);
  } finally {
    rmSync(sessions, { recursive: true, force: true });
  }
});
