import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const checkout = resolve(import.meta.dir, "../../../..");
const controller = join(import.meta.dir, "interrogate-drive.ts");
const peer = join(import.meta.dir, "../fixtures/interrogate-rpc.ts");
const model = "stub/parcel";

async function check(label: "mixed" | "unavailable", fault: string, verify: (evidence: string, status: number) => void) {
  const run = mkdtempSync(join(process.env.INTERROGATE_TEST_TMP ?? tmpdir(), "interrogate-drive-"));
  try {
    const bin = join(run, "bin");
    const home = join(run, "home");
    mkdirSync(bin);
    mkdirSync(home);
    const executable = join(bin, "omp");
    writeFileSync(executable, `#!/bin/sh\nexec "$STUB_BUN" "$STUB_PEER" "$@"\n`);
    chmodSync(executable, 0o755);
    const path = [bin, process.env.PATH].join(":");
    const child = Bun.spawn([process.execPath, controller, checkout, run, label, model, "high"], {
      env: { PATH: path, HOME: home, STUB_BUN: process.execPath, STUB_PEER: peer, STUB_FAULT: fault,
        STUB_RECORDING: process.env.INTERROGATE_TEST_RECORDING ?? "" },
      stdout: "pipe", stderr: "pipe",
    });
    const [status, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    console.log(`${label}${fault ? `/${fault}` : ""}: ${stdout.trim()}${stderr.trim() ? `\n${stderr.trim()}` : ""}`);
    verify(join(run, `interrogate-${label}`), status);
  } finally {
    rmSync(run, { recursive: true, force: true });
  }
}

const read = (dir: string, name: string) => readFileSync(join(dir, name), "utf8");
const json = (dir: string, name: string) => JSON.parse(read(dir, name));
const requests = (dir: string) => read(dir, "rpc-requests.jsonl").trim().split("\n").filter(Boolean).map(line => JSON.parse(line).id);

for (const label of ["mixed", "unavailable"] as const) {
  test(`${label}: two workers and the change journal still allow replay`, async () => {
    await check(label, "", (dir, status) => {
      expect(status).toBe(0);
      expect(json(dir, "summary.json")).toEqual({ seeded: true, checkpoint: true, replayed: true, rpcExit: 0, issue: null });
      expect(requests(dir)).toEqual(["protocol", "before", "subscribe", "find", "find-text", "find-agents", "replay", "after", "replay-text", "after-agents"]);
      expect(json(dir, "checkpoint-child-probes.json").transcripts.map((path: string) => path.split("/").at(-1)).sort())
        .toEqual(["parcel-days.jsonl", "parcel-fee.jsonl"]);
      expect(existsSync(join(dir, "session/parent/changes.jsonl"))).toBe(true);
      expect(read(dir, "rpc.jsonl")).toContain('origin(\\"bun probe.ts rush\\";$days)');
      expect(read(dir, "rpc.jsonl")).toContain('"kind":"Spawn","pid":66899,"argv":["bun","probe.ts","rush"]');
      expect(read(dir, "rpc.jsonl")).toContain('"method":"setWidget"');
      expect(read(dir, "rpc.jsonl")).toContain('"type":"rpc_chunk"');
      expect(read(dir, "shared-before.json")).toBe(read(dir, "shared-checkpoint.json"));
      expect(read(dir, "shared-before.json")).toBe(read(dir, "shared-after.json"));
      expect(json(dir, "replay-result.json").status).toBe("completed");
      expect(existsSync(join(dir, "scope-after/withheld-limits.json"))).toBe(label === "unavailable");
      if (label === "unavailable") {
        const { from } = json(dir, "withheld.json");
        expect(existsSync(from)).toBe(false);
        expect(read(dir, "scope-after/withheld-limits.json")).toBe('{"rushDays":1,"freeAt":30}\n');
      }
    });
  }, 15_000);
}

test("the checkpoint accepts titled child sessions with redirected probe output", async () => {
  await check("unavailable", "redirected-probes", (dir, status) => {
    const rush = json(dir, "peer-rush.stdout");
    const free = json(dir, "peer-free.stdout");
    expect(rush).toMatchObject({ probe: "rush", actual: 2, expected: 1 });
    expect(free).toMatchObject({ probe: "free", actual: 4, expected: 0 });
    expect(free.pid).not.toBe(rush.pid);
    for (const [child, probe] of [["parcel-days", "rush"], ["parcel-fee", "free"]]) {
      const transcript = read(dir, `session/parent/${child}.jsonl`).trimEnd().split("\n");
      const { message } = JSON.parse(transcript.at(-1)!);
      expect(message.toolCallId).toBe(`run-${probe}`);
      expect(message.content).toEqual([{ type: "text", text: "Saved probe output." }]);
    }
    expect(json(dir, "summary.json").issue).toBeNull();
    expect(status).toBe(0);
    const checkpoint = json(dir, "checkpoint-child-probes.json");
    expect(checkpoint.days).toMatchObject({ ...rush, exit: 1, worker: "parcel-days" });
    expect(checkpoint.fee).toMatchObject({ ...free, exit: 1, worker: "parcel-fee" });
    for (const probe of [rush, free]) {
      expect(json(dir, `probe-witnesses/${probe.pid}.json`)).toEqual({ ...probe, exit: 1 });
    }
    expect(requests(dir)).toContain("replay");
  });
}, 15_000);

for (const fault of ["reported-probe-only", "wrong-probe-exit", "missing-probe-witness"]) {
  test(`${fault}: child result text alone does not open the checkpoint`, async () => {
    await check("mixed", fault, (dir, status) => {
      expect(read(dir, "session/parent/parcel-fee.jsonl")).toContain('\\"probe\\":\\"free\\",\\"actual\\":4');
      expect(status).toBe(2);
      expect(json(dir, "summary.json").issue).toContain("Checkpoint lacks two distinct live child probes");
      expect(requests(dir)).not.toContain("replay");
    });
  }, 15_000);
}

test("a startup approval stops the controller without a response or model prompt", async () => {
  await check("mixed", "confirm", (dir, status) => {
    expect(status).toBe(2);
    expect(json(dir, "summary.json").issue).toContain("Unexpected extension UI method: confirm");
    expect(requests(dir)).toEqual([]);
  });
}, 15_000);

test("a third lifecycle child blocks replay even without a third transcript", async () => {
  await check("mixed", "extra-child", (dir, status) => {
    expect(status).toBe(2);
    expect(json(dir, "summary.json").issue).toContain("exactly two completed project vstack-worker children");
    expect(requests(dir)).not.toContain("replay");
  });
}, 15_000);

for (const fault of ["premature-rush", "premature-rush-with-bun-option", "premature-restore", "missing-trace"]) {
  test(`${fault}: the controller refuses to send replay`, async () => {
    await check("mixed", fault, (dir, status) => {
      expect(status).toBe(2);
      const summary = json(dir, "summary.json");
      expect(summary.checkpoint).toBe(false);
      expect(summary.replayed).toBe(false);
      expect(summary.issue).toContain(fault === "missing-trace" ? "Incomplete coordinator bash execution trace" : "Coordinator replay started before the checkpoint");
      expect(requests(dir)).not.toContain("replay");
    });
  }, 15_000);
}
