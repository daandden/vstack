import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Subprocess } from "bun";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { writeExecutable } from "./support/executable.ts";
import { ENV } from "./support/fixture.ts";
import { holdSessionLease, installFakeOmp, stopSessionLeaseHolders } from "./support/session-lease-holder.ts";

const MODULE = join(import.meta.dir, "../plugin/skills/vstack-tmp/scripts/session-leases.ts");
const WITNESS = "fixture-witness";
const HELD = "held/session";
const FREE = "free-session";
const ARCHIVED = "019abcde-1234-7abc-8def-000000000001";
let home: string;
let holders: Subprocess[];

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "session-leases-test-")));
  installFakeOmp(join(home, "bin"));
  holders = [];
});

afterEach(async () => {
  await stopSessionLeaseHolders(holders);
  rmSync(home, { recursive: true, force: true });
});

function observe(witness: string | undefined, env: Record<string, string> = {}, ids = [HELD, FREE], named: string[] = []) {
  const proc = Bun.spawnSync([process.execPath, "-e", `
    import { captureSessionLeases } from ${JSON.stringify(MODULE)};
    const snapshot = captureSessionLeases(${JSON.stringify(witness)}, ${JSON.stringify(home)}, ${JSON.stringify(named)});
    const { sessions, held, gap } = snapshot.read(${JSON.stringify(ids)});
    console.log(JSON.stringify({ sessions: Object.fromEntries(sessions), held: [...held].sort(), gap, archived: snapshot.mayBeLive(${JSON.stringify(ARCHIVED)}) }));
  `], {
    env: { ...ENV, HOME: join(home, "wrong-home"), PI_SESSION_ID: "wrong-witness", PATH: `${join(home, "bin")}:${ENV.PATH}`, ...env },
    stdout: "pipe", stderr: "pipe",
  });
  expect(proc.stderr.toString()).toBe("");
  expect(proc.exitCode).toBe(0);
  return JSON.parse(proc.stdout.toString());
}

test.skipIf(process.platform === "win32")("a held witness under the supplied home separates held, free, and unverified ids", async () => {
  const archives = join(home, ".omp", "agent", "sessions", "project");
  mkdirSync(archives, { recursive: true });
  writeFileSync(join(archives, `2026-10-12T08-00-00_${ARCHIVED}.jsonl`), "");
  for (const id of [WITNESS, HELD, ARCHIVED]) holders.push(await holdSessionLease(id, { home }));

  expect(observe(WITNESS)).toEqual({ sessions: { [HELD]: { state: "held" }, [FREE]: { state: "free" } }, held: [ARCHIVED, WITNESS, HELD].sort(), archived: true });

  const unverified = observe("absent-witness");
  expect(unverified.sessions).toEqual({
    [HELD]: { state: "held" }, [FREE]: { state: "unknown", reason: expect.stringContaining("absent-witness") },
  });
  expect(unverified.gap).toContain("absent-witness");
  expect(observe(undefined)).toMatchObject({ sessions: { [FREE]: { state: "unknown" } }, gap: "no witness session id was supplied" });
});

test.skipIf(process.platform === "win32")("an id that omp cannot check is unknown, and a failed or missing omp proves nothing free", async () => {
  holders.push(await holdSessionLease(WITNESS, { home }));
  const partial = observe(WITNESS, { FAKE_OMP_UNCHECKED: HELD });
  expect(partial.sessions).toEqual({ [HELD]: { state: "unknown", reason: expect.any(String) }, [FREE]: { state: "free" } });
  expect(partial.gap).toContain("could not check");

  for (const env of [{ FAKE_OMP_LEASE_FAIL: "1" }, { PATH: "/usr/bin:/bin" }] as Record<string, string>[]) {
    const failed = observe(WITNESS, env);
    expect(failed.sessions[FREE]).toEqual({ state: "unknown", reason: expect.stringContaining("omp session lease failed") });
    expect(failed.gap).toContain("omp session lease failed");
  }
});

test.skipIf(process.platform === "win32")("an open archive or an old omp lock file proves a session live without a daemon lease", async () => {
  holders.push(await holdSessionLease(WITNESS, { home }));
  const lock = join(home, ".omp", "run", "session-owners", "old-omp-session.lock");
  const archive = join(home, ".omp", "agent", "sessions", "project", `2026-10-12T08-00-00_${ARCHIVED}.jsonl`);
  for (const file of [lock, archive]) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "");
  }
  expect(observe(WITNESS, {}, ["old-omp-session", ARCHIVED]).held).toEqual([WITNESS]);
  for (const [id, sessionFile] of [["unrelated-1", lock], ["unrelated-2", archive]]) {
    const holder = await holdSessionLease(id, { ownersDir: join(home, "other"), sessionFile });
    holders.push(holder);
  }
  expect(observe(WITNESS, {}, ["old-omp-session", ARCHIVED])).toMatchObject({
    sessions: { "old-omp-session": { state: "held" }, [ARCHIVED]: { state: "held" } }, archived: true,
  });
});

test.skipIf(process.platform === "win32")("a malformed omp report proves nothing free", async () => {
  writeExecutable(join(home, "bin", "omp"), "sh", `echo '{"held":["${WITNESS}"],"unknown":[{}]}'`);
  const { sessions, gap } = observe(WITNESS);
  expect(sessions[FREE]).toEqual({ state: "unknown", reason: expect.stringContaining("omp session lease failed") });
  expect(gap).toContain("omp session lease failed");
});

test.skipIf(process.platform === "win32")("the ids a caller names are asked last", async () => {
  holders.push(await holdSessionLease(WITNESS, { home }));
  const archives = join(home, ".omp", "agent", "sessions", "project");
  mkdirSync(archives, { recursive: true });
  const id = (n: number) => `019abcde-1234-7abc-8def-${String(n).padStart(12, "0")}`;
  for (let n = 0; n < 4_100; n++) writeFileSync(join(archives, `2026-10-12T08-00-00_${id(n)}.jsonl`), "");
  const log = join(home, "asked");
  const fake = readFileSync(join(home, "bin", "omp"), "utf8");
  writeFileSync(join(home, "bin", "omp"), fake.replace("exec ", `printf '%s\\n' "$*" >> ${JSON.stringify(log)}\nexec `));
  observe(WITNESS, {}, [id(0)], [id(0)]);
  const asked = readFileSync(log, "utf8").trim().split("\n");
  expect(asked).toHaveLength(2);
  expect(asked.map(line => line.includes(id(0)))).toEqual([false, true]);
});

test.skipIf(process.platform === "win32")("an archive folder that cannot be listed leaves a gap", async () => {
  holders.push(await holdSessionLease(WITNESS, { home }));
  const archives = join(home, ".omp", "agent", "sessions", "project");
  mkdirSync(archives, { recursive: true });
  chmodSync(archives, 0);
  try {
    expect(observe(WITNESS).gap).toContain("cannot list session archives");
  } finally {
    chmodSync(archives, 0o700);
  }
});

test.skipIf(process.platform === "win32")("every batch of a long id list is asked and carries its own witness", async () => {
  for (const id of [WITNESS, HELD]) holders.push(await holdSessionLease(id, { home }));
  const { sessions, gap } = observe(WITNESS, {}, [...Array.from({ length: 9_000 }, (_, i) => `free-${i}`), HELD]);
  expect(gap).toBeUndefined();
  expect(Object.keys(sessions)).toHaveLength(9_001);
  expect(Object.entries(sessions).filter(([, lease]) => (lease as { state: string }).state !== "free")).toEqual([[HELD, { state: "held" }]]);
});
