import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const journal = new URL("../plugin/skills/ship/scripts/verifier-journal.ts", import.meta.url).pathname;
const costly = new URL("../plugin/skills/tdd/scripts/costly-use.ts", import.meta.url).pathname;
const proof = { base: "base", head: "head", inputs: [], required: ["doctor"] };

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "verifier-journal-"));
  const ledger = join(dir, "costly-uses.sqlite");
  const clock = join(dir, "clock");
  const now = (ms: number) => writeFileSync(clock, String(ms));
  now(1_000);
  function call(cli: string, action: string, ...args: string[]) {
    const child = Bun.spawnSync([process.execPath, cli, action, ledger, ...args], {
      env: { ...process.env, VSTACK_JOURNAL_CLOCK: clock }, stdout: "pipe", stderr: "pipe",
    });
    const stdout = child.stdout.toString();
    if (!stdout.trim()) throw new Error(child.stderr.toString());
    return { exit: child.exitCode, reply: JSON.parse(stdout) };
  }
  expect(call(costly, "init").exit).toBe(0);
  const run = (action: string, data: object) => call(journal, action, JSON.stringify(data)).reply;
  function watch(data: object) {
    const child = Bun.spawn([process.execPath, journal, "watch", ledger, JSON.stringify(data)], {
      env: { ...process.env, VSTACK_JOURNAL_CLOCK: clock }, stdout: "pipe", stderr: "pipe",
    });
    return { child, result: async () => {
      const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      if (exit !== 0) throw new Error(stdout || stderr);
      return JSON.parse(stdout);
    } };
  }
  const dispose = () => rmSync(dir, { recursive: true, force: true });
  return { dir, ledger, clock, now, call, run, watch, dispose };
}

function start(f: ReturnType<typeof fixture>, lease: string, attempt = "try-1") {
  return f.run("start", { lease, attempt, lane: "pr-17", evidence: join(f.dir, attempt), proof });
}

test("a completed recovery releases its proof for the repair cycle's fresh attempt, but an active recovery does not", () => {
  const f = fixture();
  try {
    const { lease } = f.run("open", { owner: "coordinator" });
    expect(start(f, lease).ok).toBe(true);
    expect(f.run("loss", { lease, attempt: "try-1", reason: "Worker job vanished", evidence: join(f.dir, "try-1.log") }).ok).toBe(true);
    const recovered = f.run("recover", { lease, lane: "pr-17", proof, attempt: "try-2", replaces: "try-1", evidence: join(f.dir, "try-2"),
      repair: "Rebuilt the owned clone inputs.", reconciliation: "Lost worker retained." });
    expect(recovered.ok).toBe(true);
    expect(f.run("start", { lease, attempt: "beside-recovery", lane: "pr-17-other", evidence: join(f.dir, "beside-recovery"), proof }))
      .toMatchObject({ ok: false, code: "recovery-required" });
    expect(f.run("append", { verifier: recovered.verifier, attempt: "try-2", type: "complete" }).ok).toBe(true);
    expect(start(f, lease, "after-drift-repair").ok).toBe(true);
  } finally { f.dispose(); }
});

test("a live coordinator wakes for the pending form and the waiting controller consumes its recorded answer once", async () => {
  const f = fixture();
  try {
    const { lease } = f.run("open", { owner: "coordinator" });
    const { verifier, cursor } = start(f, lease);
    expect(verifier).toBeString();
    const attempt = "try-1", form = "ui-1";
    const question = { method: "select", title: "Choose a fixture", options: ["First", "Second"] };
    const waiting = f.watch({ lease, attempt, after: cursor, wait_ms: 3_000 });
    try {
      expect(f.run("append", { verifier, attempt, type: "pending-form", form, question }).ok).toBe(true);
      expect(await waiting.result()).toMatchObject({ wake: "pending-form", events: [{ attempt, form, question }] });
      expect(f.run("publish", { lease, attempt, form })).toMatchObject({ ok: true, question });
      expect(f.run("take", { verifier, attempt, form }).answer).toBeNull();
      const answer = { status: "answered", source: "fixture-answer-17", value: "Second" };
      expect(f.run("answer", { lease, attempt, form, answer }).ok).toBe(true);
      expect(f.run("take", { verifier, attempt, form })).toMatchObject({ ok: true, answer });
      expect(f.run("take", { verifier, attempt, form })).toMatchObject({ ok: false, code: "form-closed" });
    } finally {
      waiting.child.kill();
      await waiting.child.exited;
    }
  } finally { f.dispose(); }
});

test("watch reports silence and native kernel exit, but not PID reuse or the exit of a controller", async () => {
  const f = fixture();
  const kernel = Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"], { stdout: "ignore", stderr: "ignore" });
  const controller = Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"], { stdout: "ignore", stderr: "ignore" });
  const recycled = Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"], { stdout: "ignore", stderr: "ignore" });
  try {
    const { lease } = f.run("open", { owner: "coordinator" });
    const { verifier, cursor } = start(f, lease);
    const attempt = "try-1";
    const started = f.run("append", { verifier, attempt, type: "start", kernel_pid: kernel.pid });
    expect(started).toMatchObject({ ok: true, kernel: { pid: kernel.pid, started: expect.any(String) } });
    controller.kill();
    await controller.exited;
    const read = (after: number) => ({ lease, attempt, after, wait_ms: 0 });
    expect(f.run("watch", read(cursor))).toMatchObject({ ok: true, wake: "timeout" });
    const unrelated = f.run("start", { lease, attempt: "reused", lane: "pr-18", evidence: join(f.dir, "reused"), proof });
    const observed = f.run("append", { verifier: unrelated.verifier, attempt: "reused", type: "start", kernel_pid: recycled.pid });
    expect(observed.ok).toBe(true);
    const reusedWatch = { ...read(observed.cursor), attempt: "reused" };
    const seam = new URL("./support/worker-identity-reuse.ts", import.meta.url).pathname;
    const reused = Bun.spawnSync([process.execPath, "--preload", seam, journal, "watch", f.ledger, JSON.stringify(reusedWatch)], {
      env: { ...process.env, VSTACK_JOURNAL_CLOCK: f.clock, VSTACK_FIXTURE_REUSE_PID: String(recycled.pid), VSTACK_FIXTURE_REUSE_ON_READ: "1" },
      stdout: "pipe", stderr: "pipe",
    });
    expect(reused.exitCode).toBe(0);
    expect(JSON.parse(reused.stdout.toString())).toMatchObject({ wake: "timeout" });
    recycled.kill();
    await recycled.exited;
    expect(f.run("watch", reusedWatch)).toMatchObject({ wake: "timeout" });
    kernel.kill();
    await kernel.exited;
    expect(f.run("watch", read(started.cursor))).toMatchObject({
      wake: "stop", events: [{ type: "stop", reason: "dead-kernel", kernel: { pid: kernel.pid, started: started.kernel.started } }],
    });
    expect(start(f, lease, "silent-1")).toMatchObject({ ok: false, code: "recovery-required" });
    const retry = f.run("recover", { lease, attempt: "try-2", replaces: attempt, lane: "pr-17",
      proof, evidence: join(f.dir, "try-2"), repair: "Rebuilt the original owned clone inputs.", reconciliation: "Previous worker retained." });
    expect(retry.ok).toBe(true);
    f.now(362_000);
    const stale = f.run("watch", { lease, attempt: "try-2", after: retry.cursor, wait_ms: 0 });
    expect(stale).toMatchObject({ wake: "stop", events: [{ type: "stop", reason: "stale-heartbeat" }] });
    expect(f.run("recover", { lease, attempt: "try-3", replaces: "try-2", lane: "pr-17",
      proof, evidence: join(f.dir, "try-3"), repair: "Same inputs again.", reconciliation: "Previous worker retained." })).toMatchObject({
      ok: false, code: "recovery-used",
    });
  } finally {
    kernel.kill();
    controller.kill();
    recycled.kill();
    await Promise.all([kernel.exited, controller.exited, recycled.exited]);
    f.dispose();
  }
});

test("a lost attempt gets one recovery in its own lane and no restart under another lane or attempt ID", () => {
  const f = fixture();
  try {
    const { lease } = f.run("open", { owner: "coordinator" });
    expect(start(f, lease).ok).toBe(true);
    const lose = (attempt: string) => f.run("loss", { lease, attempt, reason: "Worker job vanished", evidence: join(f.dir, `${attempt}.log`) });
    expect(lose("try-1").ok).toBe(true);
    const relabel = (attempt: string, lane: string) => f.run("start", { lease, attempt, lane, evidence: join(f.dir, attempt), proof });
    expect(relabel("fresh-worker", "pr-17-retry")).toMatchObject({ ok: false, code: "recovery-required" });
    const recovery = { lease, lane: "pr-17", proof, repair: "Rebuilt the owned clone inputs.", reconciliation: "Lost worker retained." };
    expect(f.run("recover", { ...recovery, attempt: "try-2", replaces: "try-1", evidence: join(f.dir, "try-2") }).ok).toBe(true);
    expect(lose("try-2").ok).toBe(true);
    expect(f.run("recover", { ...recovery, attempt: "try-3", replaces: "try-2", evidence: join(f.dir, "try-3") }))
      .toMatchObject({ ok: false, code: "recovery-used" });
    expect(relabel("after-resume", "pr-17-resumed")).toMatchObject({ ok: false, code: "recovery-required" });
    expect(f.run("start", { lease, attempt: "repaired-head", lane: "pr-18", evidence: join(f.dir, "repaired-head"),
      proof: { ...proof, head: "repaired-head" } }).ok).toBe(true);
  } finally { f.dispose(); }
});

test("a superseded coordinator loses write authority without stopping the active Verifier's claims", () => {
  const f = fixture();
  try {
    const prior = f.run("open", { owner: "old" });
    const { verifier } = start(f, prior.lease);
    const attempt = "try-1", form = "question-1";
    expect(f.run("append", { verifier, attempt, type: "pending-form", form, question: { title: "Check relay" } }).ok).toBe(true);
    const { lease } = f.run("open", { owner: "new", replace: prior.generation });
    expect(lease).toBeString();
    expect(f.run("open", { owner: "racing-coordinator", replace: prior.generation })).toMatchObject({ code: "lease-changed" });
    const write = (action: string, value: object) => {
      const request = join(f.dir, "request.json");
      writeFileSync(request, JSON.stringify(value));
      return f.call(costly, action, request).reply;
    };
    const use = { crew: "fixture", step: "doctor", activity: "check", command: "local fixture",
      effect: { operation: "run", service: null, route: null, resource: null, quota: null }, triggers: [], seconds: 1 };
    const approved = { ...use, effect: { ...use.effect, route: "disposable fixture account" }, triggers: ["account"] };
    const decision = { decision: "approved", channel: "chat", answer: "fixture-only", allowances: [{ use: approved, starts: 1 }] };
    const claim = { execution: "start-one", use };
    expect(write("claim", { ...claim, lease: prior.lease })).toMatchObject({ code: "not-coordinator" });
    expect(write("claim", claim)).toMatchObject({ code: "not-coordinator" });
    expect(write("approve", { ...decision, lease: prior.lease })).toMatchObject({ code: "not-coordinator" });
    expect(write("approve", decision)).toMatchObject({ code: "not-coordinator" });
    expect(f.run("start", { lease: prior.lease, attempt: "other", lane: "pr-18", proof, evidence: join(f.dir, "other") }))
      .toMatchObject({ code: "not-coordinator" });
    const answer = { status: "answered", source: "fixture-only", value: "Continue" };
    expect(f.run("publish", { lease: prior.lease, attempt, form })).toMatchObject({ code: "not-coordinator" });
    expect(f.run("publish", { lease, attempt, form }).ok).toBe(true);
    expect(f.run("answer", { lease: prior.lease, attempt, form, answer })).toMatchObject({ code: "not-coordinator" });
    expect(f.run("answer", { lease, attempt, form, answer }).ok).toBe(true);
    const worker = { execution: "verifier-one", attempt, phase: "initial", use: approved };
    expect(write("claim", { ...worker, verifier: prior.lease })).toMatchObject({ code: "not-verifier" });
    expect(write("claim", { ...worker, verifier })).toMatchObject({ code: "approval-needed" });
    expect(write("approve", { ...decision, lease }).ok).toBe(true);
    expect(write("claim", { ...worker, verifier })).toMatchObject({ ok: true, remaining: 0 });
    expect(write("claim", { ...claim, lease })).toMatchObject({ ok: true, status: "ordinary" });
  } finally { f.dispose(); }
});

test("a worker started after the journal opens claims development checks only with the coordinator's current lease", () => {
  const f = fixture();
  try {
    const prior = f.run("open", { owner: "old" });
    const { lease } = f.run("open", { owner: "new", replace: prior.generation });
    const request = join(f.dir, "claim.json");
    const claim = (execution: string, credential: object) => {
      writeFileSync(request, JSON.stringify({ execution, ...credential, use: {
        crew: "ticket/1", step: "tests", activity: "scoped test", command: "bun test tests/x.test.ts",
        effect: { operation: "run local tests", service: null, route: null, resource: null, quota: null }, triggers: [], seconds: null,
      } }));
      return f.call(costly, "claim", request).reply;
    };
    expect(claim("worker-current", { lease })).toMatchObject({ ok: true, status: "ordinary" });
    expect(claim("worker-superseded", { lease: prior.lease })).toMatchObject({ ok: false, code: "not-coordinator" });
    expect(claim("worker-without-lease", {})).toMatchObject({ ok: false, code: "not-coordinator" });
  } finally { f.dispose(); }
});

test("journal open refuses a ledger from another Costly use CLI version and leaves it unchanged", () => {
  const f = fixture();
  try {
    const db = new Database(f.ledger);
    db.exec("PRAGMA user_version = 0");
    db.close();
    const before = readFileSync(f.ledger);
    expect(f.run("open", { owner: "coordinator" })).toMatchObject({ ok: false, code: "ledger-version" });
    expect(readFileSync(f.ledger).equals(before)).toBe(true);
  } finally { f.dispose(); }
});

test("a complete event wakes the coordinator but cannot satisfy Verdict acceptance", () => {
  const f = fixture();
  try {
    const { lease } = f.run("open", { owner: "coordinator" });
    const { verifier, cursor } = start(f, lease);
    expect(f.run("append", { verifier, attempt: "try-1", type: "complete" }).ok).toBe(true);
    const wake = f.run("watch", { lease, attempt: "try-1", after: cursor, wait_ms: 0 });
    expect(wake).toMatchObject({ ok: true, wake: "complete", events: [{ type: "complete" }] });
    const expected = join(f.dir, "expected.json");
    const record = join(f.dir, "event.json");
    writeFileSync(expected, JSON.stringify({
      base_sha: "a".repeat(40), head_sha: "b".repeat(40), patch_id: "c".repeat(40),
      required_steps: ["doctor"], human_needed_steps: [],
      author_suite: { receipt: "/fixture/suite.json", tested_tree: "d".repeat(40) },
    }));
    writeFileSync(record, JSON.stringify(wake.events[0]));
    const check = new URL("../plugin/skills/ship/scripts/check-verdict.ts", import.meta.url).pathname;
    const result = Bun.spawnSync([process.execPath, check, expected, record], { stdout: "pipe", stderr: "pipe" });
    expect(result.exitCode).toBe(2);
    expect(JSON.parse(result.stdout.toString())).toMatchObject({ valid: false, problems: expect.arrayContaining(["Unknown verdict"]) });
  } finally { f.dispose(); }
});
