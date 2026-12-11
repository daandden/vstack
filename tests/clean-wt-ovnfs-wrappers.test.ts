import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeExecutable } from "./support/executable.ts";
import { cleanWtFixture, FAKE_OVNFS, type Checkout } from "./support/clean-wt-fixture.ts";

const fixture = cleanWtFixture();
const { cleanWt, ovnfsCheckout, inventory } = fixture;

const RECORD = ".omp-ovnfs-checkout.json";
const OWNER = ".omp-isolation-owner.json";
const ORDINARY = "t0123abcd9";
const RETAINED = "t0123abcd9.retained-mx97wlf3-704882db";
const NAME = "omp-task1-abc123";
const LINK = { command: "ovnfs", checkout: NAME };
const SUMMARY = join(import.meta.dir, "../plugin/skills/clean-wt/scripts/summary.ts");

/** An omp task wrapper as omp leaves it for an ovnfs run whose task has exited. */
function wrapper(name: string, record: unknown, owner: unknown = { pid: Bun.spawnSync(["true"]).pid, id: "Task1" }) {
  const entry = join(fixture.base, name);
  mkdirSync(entry);
  writeFileSync(join(entry, OWNER), JSON.stringify(owner));
  writeFileSync(join(entry, RECORD), typeof record === "string" ? record : JSON.stringify(record));
  return entry;
}

/** The raw inventory rows, for checks that a wrapper and its checkout count once. */
function rows(env: Record<string, string | undefined> = {}): Checkout[] {
  const result = cleanWt(["inventory"], env);
  expect(result.stderr).toBe("");
  expect(result.code).toBe(0);
  return result.json.checkouts;
}

const quote = (path: string) => JSON.stringify(path);

/** The working directory of a process, as the OS reports it. */
function cwdOf(pid: number): string | undefined {
  if (process.platform === "linux") return readlinkSync(`/proc/${pid}/cwd`);
  const out = Bun.spawnSync(["lsof", "-a", "-p", String(pid), "-d", "cwd", "-Fn"]).stdout.toString();
  return out.split("\n").find((line) => line.startsWith("n"))?.slice(1);
}

test.each([ORDINARY, RETAINED])("a wrapper %s linked to its listed ovnfs checkout counts as that one checkout", (name) => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(name, LINK);
  const checkouts = rows();
  expect(checkouts).toHaveLength(1);
  expect(checkouts[0]).toMatchObject({
    path, entry: path, kind: "ovnfs", verdict: "unused", state: "clean", automatic: true, reasons: [],
    ovnfs: { name: NAME, record: join(entry, RECORD) },
    wrapper: { entry, reasons: [] },
  });
});

test.each([
  ["a successful listing omits its checkout", {}, false, (entry: string) => `ovnfs task wrapper records a checkout that the ovnfs listing does not include; retain its metadata: ${entry} records omp-gone-111111`],
  ["the ovnfs listing is unavailable", { FAKE_OVNFS_LIST_FAIL: "1" }, true, (entry: string) => `ovnfs task wrapper link cannot be confirmed: the ovnfs listing is unavailable to find omp-gone-111111 for ${entry}`],
])("a wrapper whose checkout %s stays protected with that reason, not as an unsupported layout", (_, env, gaps, reason) => {
  const entry = wrapper(RETAINED, { command: "ovnfs", checkout: "omp-gone-111111" });
  const checkouts = rows(env);
  expect(checkouts).toEqual([expect.objectContaining({
    path: entry, entry, kind: "excluded", outcome: "protected", verdict: "uncertain", fingerprint: "",
    reasons: expect.arrayContaining([reason(entry)]),
  })]);
  expect(JSON.stringify(checkouts)).not.toContain("no supported checkout layout");
  expect(Object.keys(inventory(env, gaps))).toEqual([entry]);
  expect(existsSync(join(entry, RECORD))).toBe(true);
});

test("invalid and ambiguous run records keep their wrappers and the named checkout protected", () => {
  const path = ovnfsCheckout("omp-shared-222222");
  const invalid = wrapper("t1111111b2", "{not json");
  const first = wrapper(ORDINARY, { command: "ovnfs", checkout: "omp-shared-222222" });
  const second = wrapper(RETAINED, { command: "ovnfs", checkout: "omp-shared-222222" });
  const records = inventory();
  expect(Object.keys(records).sort()).toEqual([path, first, second, invalid].sort());
  expect(records[invalid].reasons[0]).toStartWith(`ovnfs task wrapper link cannot be confirmed: invalid ovnfs run record: ${join(invalid, RECORD)}: `);
  for (const entry of [first, second]) {
    expect(records[entry]).toMatchObject({ kind: "excluded", verdict: "uncertain" });
    expect(records[entry].reasons[0]).toStartWith("ovnfs task wrapper link cannot be confirmed: run records ");
    expect(records[entry].reasons[0]).toContain(join(first, RECORD));
    expect(records[entry].reasons[0]).toContain(join(second, RECORD));
  }
  expect(records[path]).toMatchObject({ kind: "ovnfs", outcome: "protected", verdict: "uncertain", fingerprint: "" });
  expect(records[path].reasons.join(" ")).toContain("several ovnfs run records name checkout omp-shared-222222");
  expect(records[path].reasons.join(" ")).toContain("cannot read shared ovnfs run records");
  expect(records[path]).not.toHaveProperty("wrapper");
});

test.each([
  ["no command", { checkout: NAME }],
  ["an empty command", { command: "", checkout: NAME }],
  ["a start that is not a checkout name", { command: "ovnfs", checkout: NAME, start: 5 }],
])("a run record with %s that names a listed checkout leaves the link unconfirmed and the checkout protected", (_, record) => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(ORDINARY, record);
  const gap = `invalid ovnfs run record: ${join(entry, RECORD)}`;
  const records = inventory();
  expect(Object.keys(records).sort()).toEqual([path, entry].sort());
  expect(records[entry]).toMatchObject({ kind: "excluded", verdict: "uncertain", fingerprint: "" });
  expect(records[entry].reasons[0]).toBe(`ovnfs task wrapper link cannot be confirmed: ${gap}`);
  expect(JSON.stringify(records[entry])).not.toContain("does not include");
  expect(records[path]).toMatchObject({ kind: "ovnfs", verdict: "uncertain", fingerprint: "" });
  expect(records[path].reasons).toContain(gap);
  expect(records[path]).not.toHaveProperty("wrapper");
});

test.each([
  ["a run record that links elsewhere", RECORD, (file: string) => {
    const outside = join(fixture.dir, "record.json");
    writeFileSync(outside, JSON.stringify(LINK));
    symlinkSync(outside, file);
  }],
  ["a run record that is a FIFO", RECORD, (file: string) => Bun.spawnSync(["mkfifo", file])],
  ["an owner marker that is a FIFO", OWNER, (file: string) => Bun.spawnSync(["mkfifo", file])],
])("a wrapper with %s is not read and keeps its checkout protected", (_, name, replace) => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(ORDINARY, LINK);
  rmSync(join(entry, name));
  replace(join(entry, name));
  const records = inventory();
  expect(records[path]).toMatchObject({ kind: "ovnfs", verdict: "uncertain", fingerprint: "" });
  expect(JSON.stringify(records)).toContain(`${join(entry, name)} is not a regular file`);
  expect(contents(entry)).toEqual([OWNER, RECORD]);
});

function rmCalls() {
  return readFileSync(join(fixture.ovnfsRoot, "calls.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line).args)
    .filter((args: string[]) => args.includes("rm"));
}

test.each([ORDINARY, RETAINED])("removal retires wrapper %s only after its checkout's verified removal, and the next inventory is empty", (name) => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(name, LINK);
  const record = inventory()[path];
  const out = cleanWt(["remove", `${path}=${record.fingerprint}`]);
  expect(out.code).toBe(0);
  expect(out.json).toEqual({ removed: [{ path, method: "ovnfs rm", wrapper: { entry, outcome: "retired" } }], skipped: [], failed: [] });
  expect(existsSync(path)).toBe(false);
  expect(existsSync(entry)).toBe(false);
  expect(rmCalls()).toEqual([["--json", "rm", "--force", "--sticky-snapshots", NAME]]);
  expect(rows()).toEqual([]);
});

const contents = (entry: string) => readdirSync(entry).sort();

test.each([
  ["an unexpected file", (entry: string) => writeFileSync(join(entry, "notes.md"), "keep me\n"), "holds files other than omp's ovnfs task metadata (notes.md)"],
  ["a retained-backend sidecar", (entry: string) => writeFileSync(join(entry, ".omp-retained-backend.json"), JSON.stringify({ backend: 4 })), "(.omp-retained-backend.json)"],
  ["a start checkout that ovnfs still lists", (entry: string) => {
    ovnfsCheckout(`${NAME}-start`);
    writeFileSync(join(entry, RECORD), JSON.stringify({ ...LINK, start: `${NAME}-start` }));
  }, `records ovnfs checkouts that are still listed: ${NAME}-start`],
  ["another ovnfs command", (entry: string) => writeFileSync(join(entry, RECORD), JSON.stringify({ command: join(fixture.dir, "other-ovnfs"), checkout: NAME })), "records ovnfs command"],
  ["an ovnfs checkout made from it", (entry: string) => {
    const file = join(fixture.ovnfsRoot, "checkouts.json");
    mkdirSync(join(fixture.dir, "dependent"));
    writeFileSync(file, JSON.stringify([...JSON.parse(readFileSync(file, "utf8")), { name: "omp-dependent-333333", path: join(fixture.dir, "dependent"), source: entry, dirty: false }]));
  }, "is the source for ovnfs checkouts: omp-dependent-333333"],
])("a wrapper with %s stays after its checkout's removal, with its reason reported apart from the removal", (_, prepare, reason) => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(ORDINARY, LINK);
  prepare(entry);
  const kept = contents(entry);
  const record = inventory()[path];
  expect(record).toMatchObject({ kind: "ovnfs", verdict: "unused", automatic: true, wrapper: { entry } });
  expect(record.wrapper!.reasons.join(" ")).toContain(reason);
  const out = cleanWt(["remove", `${path}=${record.fingerprint}`]);
  expect(out.json).toEqual({
    removed: [{ path, method: "ovnfs rm", wrapper: { entry, outcome: "retained", reason: expect.stringContaining(reason) } }], skipped: [], failed: [],
  });
  expect(existsSync(path)).toBe(false);
  expect(contents(entry)).toEqual(kept);
  expect(rmCalls()).toHaveLength(1);
});

/** Runs `action` in a shell right after the fixture ovnfs completes `rm`, before clean-wt checks the wrapper. */
function afterOvnfsRm(action: string) {
  writeExecutable(join(fixture.dir, "bin", "ovnfs"), "sh", `
bun ${quote(FAKE_OVNFS)} "$@"
code=$?
case " $* " in *" rm "*) ${action} ;; esac
exit $code
`);
}

test.each([
  ["replaced by an identical wrapper", (entry: string) => `cp -Rp ${quote(entry)} ${quote(`${entry}.copy`)} && rm -rf ${quote(entry)} && mv ${quote(`${entry}.copy`)} ${quote(entry)}`, "changed after inventory"],
  ["given a new file", (entry: string) => `echo late > ${quote(join(entry, "late.txt"))}`, "(late.txt)"],
  ["claimed by a live task", (entry: string) => `printf '%s' '${JSON.stringify({ pid: process.pid, id: "Task2" })}' > ${quote(join(entry, OWNER))}`, `is in use: task Task2 ${process.pid}`],
])("a wrapper %s while its checkout is removed stays without another removal", (_, action, reason) => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(RETAINED, LINK);
  const record = inventory()[path];
  afterOvnfsRm(action(entry));
  const out = cleanWt(["remove", `${path}=${record.fingerprint}`]);
  expect(out.json).toEqual({
    removed: [{ path, method: "ovnfs rm", wrapper: { entry, outcome: "retained", reason: expect.stringContaining(reason) } }], skipped: [], failed: [],
  });
  expect(existsSync(join(entry, RECORD))).toBe(true);
  expect(existsSync(join(entry, OWNER))).toBe(true);
  expect(readdirSync(fixture.base)).toEqual([RETAINED]);
  expect(rmCalls()).toHaveLength(1);
});

test("a process working in a wrapper keeps it, and the process keeps its working directory", async () => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(ORDINARY, LINK);
  const sitter = Bun.spawn(["sleep", "60"], { cwd: entry, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
  try {
    for (let i = 0; i < 100 && cwdOf(sitter.pid) !== entry; i++) await Bun.sleep(20);
    const record = inventory()[path];
    expect(record).toMatchObject({ verdict: "unused", owners: [] });
    expect(record.wrapper!.reasons).toContain(`task wrapper ${entry} is in use: process ${sitter.pid} sleep`);
    const out = cleanWt(["remove", `${path}=${record.fingerprint}`]);
    expect(out.json).toEqual({
      removed: [{ path, method: "ovnfs rm", wrapper: { entry, outcome: "retained", reason: expect.stringContaining(`is in use: process ${sitter.pid}`) } }], skipped: [], failed: [],
    });
    expect(contents(entry)).toEqual([OWNER, RECORD]);
    expect(cwdOf(sitter.pid)).toBe(entry);
  } finally {
    sitter.kill();
  }
});

test("a live session working in a wrapper keeps it", async () => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(ORDINARY, LINK);
  fixture.session("wrapper-session", entry);
  await fixture.holdLease("wrapper-session");
  const record = inventory()[path];
  expect(record.wrapper!.reasons.join(" ")).toContain(`task wrapper ${entry} is in use: session wrapper-session`);
  const out = cleanWt(["remove", `${path}=${record.fingerprint}`]);
  expect(out.json.removed).toEqual([{ path, method: "ovnfs rm", wrapper: { entry, outcome: "retained", reason: expect.stringContaining("is in use: session wrapper-session") } }]);
  expect(contents(entry)).toEqual([OWNER, RECORD]);
});

test("a process that starts working in a wrapper after its checkout's removal keeps the wrapper in place", () => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(ORDINARY, LINK);
  const record = inventory()[path];
  const pidFile = join(fixture.dir, "sitter.pid");
  const ready = join(fixture.dir, "sitter.ready");
  afterOvnfsRm(`(cd ${quote(entry)} && : > ${quote(ready)} && exec sleep 60) </dev/null >/dev/null 2>&1 &
echo $! > ${quote(pidFile)}
while [ ! -e ${quote(ready)} ]; do sleep 0.01; done`);
  const out = cleanWt(["remove", `${path}=${record.fingerprint}`]);
  const pid = Number(readFileSync(pidFile, "utf8"));
  try {
    expect(out.json).toEqual({
      removed: [{ path, method: "ovnfs rm", wrapper: { entry, outcome: "retained", reason: expect.stringContaining(`is in use: process ${pid}`) } }], skipped: [], failed: [],
    });
    expect(readdirSync(fixture.base)).toEqual([ORDINARY]);
    expect(contents(entry)).toEqual([OWNER, RECORD]);
    expect(cwdOf(pid)).toBe(entry);
  } finally {
    process.kill(pid);
  }
});

/** Saves the commands' output, verifies the removal, and renders the finished summary. */
function summarize(discovery: ReturnType<typeof cleanWt>, removal: ReturnType<typeof cleanWt>, targets: string[]) {
  const save = (file: string, result: { code: number | null; stdout: string }) => {
    writeFileSync(join(fixture.dir, file), result.stdout);
    return { exit_code: result.code, file };
  };
  const records = join(fixture.dir, "summary-records.json");
  const base = {
    version: 2, inventory: save("inventory.json", discovery),
    removals: [{ origin: "automatic", targets: targets.map((path) => ({ path, repository: "repo" })), output: save("remove.json", removal) }],
  };
  writeFileSync(records, JSON.stringify(base));
  const verification = cleanWt(["inventory", "--verify", records]);
  expect(verification.code).toBe(0);
  writeFileSync(records, JSON.stringify({ ...base, phase: "finished", verification: { inventory: save("verification.json", verification) } }));
  const rendered = Bun.spawnSync(["bun", SUMMARY, records], { stdout: "pipe", stderr: "pipe" });
  expect(rendered.stderr.toString()).toBe("");
  const observations = Object.fromEntries((verification.json.observations as { path: string }[]).map((o) => [o.path, o]));
  return { observations, result: JSON.parse(rendered.stdout.toString()).items[0] };
}

test.each([
  ["ovnfs refuses removal", { FAKE_OVNFS_UNSUPPORTED_RM_FLAGS: "1" }, "fixture: unknown flag --force"],
  ["ovnfs still lists the checkout", "listing", "ovnfs removal could not be verified"],
] as const)("when %s, the checkout fails, its wrapper stays untouched, and both still count once", (_, env, error) => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(ORDINARY, LINK);
  const discovery = cleanWt(["inventory"]);
  const [record] = discovery.json.checkouts;
  const listing = readFileSync(join(fixture.ovnfsRoot, "checkouts.json"), "utf8");
  const out = cleanWt(["remove", `${path}=${record.fingerprint}`], env === "listing" ? { FAKE_OVNFS_LISTING: JSON.stringify({ checkouts: JSON.parse(listing), snapshots: [] }) } : env);
  expect(out.json).toEqual({ removed: [], skipped: [], failed: [{ path, error }] });
  expect(contents(entry)).toEqual([OWNER, RECORD]);
  expect(rmCalls()).toHaveLength(1);
  const after = rows();
  expect(after).toHaveLength(1);
  if (existsSync(path)) expect(after[0]).toMatchObject({ path, kind: "ovnfs", wrapper: { entry } });
  else expect(after[0]).toMatchObject({ path: entry, kind: "excluded", reasons: [expect.stringContaining("ovnfs task wrapper records a checkout that the ovnfs listing does not include")] });
  const { observations, result } = summarize(discovery, out, [path]);
  expect(observations[path]).toMatchObject({ wrapper_disk: "present" });
  expect(result.summary).toBe("0 removed · 0 needs your pick · 0 skipped · 0 kept");
  expect(result.sections).toEqual([
    { heading: "Removal failed", blocks: [{ list: [`${path} · the removal command reported a failure`] }] },
    { heading: "Task wrappers", blocks: [{ list: [`${entry} · kept with its checkout`] }] },
  ]);
});

test("a live task's wrapper keeps its checkout owned and gives no fingerprint", () => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(ORDINARY, LINK, { pid: process.pid, id: "Live1" });
  const record = inventory()[path];
  expect(record).toMatchObject({ path, verdict: "owned", owners: [{ type: "task", id: "Live1", pid: process.pid }], fingerprint: "", wrapper: { entry } });
  expect(contents(entry)).toEqual([OWNER, RECORD]);
});

test("a wrapper that cannot be deleted is reported as failed and stays in place", () => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(RETAINED, LINK);
  const record = inventory()[path];
  chmodSync(entry, 0o555);
  try {
    const out = cleanWt(["remove", `${path}=${record.fingerprint}`]);
    expect(out.json).toEqual({
      removed: [{ path, method: "ovnfs rm", wrapper: { entry, outcome: "failed", error: expect.stringContaining(entry) } }], skipped: [], failed: [],
    });
    expect(out.json.removed[0].wrapper.error).not.toContain("remains at");
  } finally {
    chmodSync(entry, 0o755);
  }
  expect(contents(entry)).toEqual([OWNER, RECORD]);
  expect(rmCalls()).toHaveLength(1);
});

test.skipIf(process.platform !== "darwin")("a wrapper whose run record cannot be deleted keeps both metadata files", () => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(ORDINARY, LINK);
  const owner = readFileSync(join(entry, OWNER));
  const record = inventory()[path];
  Bun.spawnSync(["chflags", "uchg", join(entry, RECORD)]);
  try {
    const out = cleanWt(["remove", `${path}=${record.fingerprint}`]);
    expect(out.json).toEqual({
      removed: [{ path, method: "ovnfs rm", wrapper: { entry, outcome: "failed", error: expect.stringContaining(`cannot retire task wrapper ${entry}`) } }], skipped: [], failed: [],
    });
    expect(out.json.removed[0].wrapper.error).not.toContain("remains at");
    expect(contents(entry)).toEqual([OWNER, RECORD]);
    expect(readFileSync(join(entry, OWNER))).toEqual(owner);
  } finally {
    Bun.spawnSync(["chflags", "nouchg", join(entry, RECORD)]);
  }
});

test("inventory, removal, verification and the summary count each checkout once and report wrappers apart", () => {
  const retired = ovnfsCheckout(NAME);
  const retiredWrapper = wrapper(RETAINED, LINK);
  const kept = ovnfsCheckout("omp-task2-def456");
  const keptWrapper = wrapper(ORDINARY, { command: "ovnfs", checkout: "omp-task2-def456" });
  writeFileSync(join(keptWrapper, "notes.md"), "keep me\n");
  const unmatched = wrapper("t2222222b2", { command: "ovnfs", checkout: "omp-gone-111111" });
  const discovery = cleanWt(["inventory"]);
  expect(discovery.json.checkouts).toHaveLength(3);
  const records = inventory();
  expect(Object.keys(records).sort()).toEqual([retired, kept, unmatched].sort());
  const removal = cleanWt(["remove", ...[retired, kept].map((path) => `${path}=${records[path].fingerprint}`)]);
  expect(removal.json.removed).toEqual([
    { path: retired, method: "ovnfs rm", wrapper: { entry: retiredWrapper, outcome: "retired" } },
    { path: kept, method: "ovnfs rm", wrapper: { entry: keptWrapper, outcome: "retained", reason: expect.stringContaining("(notes.md)") } },
  ]);
  const { observations, result } = summarize(discovery, removal, [retired, kept]);
  expect(observations[retired]).toMatchObject({ disk: "absent", ovnfs_listed: false, omp_listed: false, wrapper_disk: "absent" });
  expect(observations[kept]).toMatchObject({ disk: "absent", ovnfs_listed: false, omp_listed: false, wrapper_disk: "present" });
  expect(result.summary).toBe("2 removed · 0 needs your pick · 0 skipped · 1 kept · 1 task wrapper retired · 1 task wrapper kept");
  expect(result.sections).toEqual([
    { heading: "Removed", blocks: [{ list: [`${retired} · repo`, `${kept} · repo`] }] },
    { heading: "Kept, not safe to judge", blocks: [{ list: ["1 · Task wrapper without its checkout"] }] },
    { heading: "Task wrappers", blocks: [{ list: [`${retiredWrapper} · retired after its checkout was removed`, `${keptWrapper} · kept, because it holds other files`] }] },
  ]);
  expect(readFileSync(join(keptWrapper, "notes.md"), "utf8")).toBe("keep me\n");
  expect(contents(unmatched)).toEqual([OWNER, RECORD]);
  const after = rows();
  expect(after.map(({ path, kind }) => [path, kind]).sort()).toEqual([[keptWrapper, "excluded"], [unmatched, "excluded"]].sort());
  expect(after.every(({ reasons }) => reasons[0].startsWith("ovnfs task wrapper records a checkout that the ovnfs listing does not include"))).toBe(true);
});

test("a reported retirement that verification finds on disk counts as unverified", () => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(ORDINARY, LINK);
  const discovery = cleanWt(["inventory"]);
  const removal = cleanWt(["remove", `${path}=${discovery.json.checkouts[0].fingerprint}`]);
  expect(removal.json.removed).toEqual([{ path, method: "ovnfs rm", wrapper: { entry, outcome: "retired" } }]);
  mkdirSync(entry);
  const { observations, result } = summarize(discovery, removal, [path]);
  expect(observations[path]).toMatchObject({ disk: "absent", wrapper_disk: "present" });
  expect(result.summary).toBe("1 removed · 0 needs your pick · 0 skipped · 0 kept · 1 task wrapper unverified");
  expect(result.sections).toContainEqual({ heading: "Task wrappers", blocks: [{ list: [`${entry} · retirement reported, but its absence from disk was not verified`] }] });
});

test.each(["omp/19.2.1", "omp/19.4.11", "omp/19.5.0", "omp/19.5.1"])("on checked release %s, removal retires the wrapper", (version) => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(RETAINED, LINK);
  const env = { FAKE_OMP_VERSION: version };
  const record = inventory(env)[path];
  expect(record.wrapper).toEqual({ entry, reasons: [] });
  const out = cleanWt(["remove", `${path}=${record.fingerprint}`], env);
  expect(out.json.removed).toEqual([{ path, method: "ovnfs rm", wrapper: { entry, outcome: "retired" } }]);
  expect(existsSync(entry)).toBe(false);
});

test.each([
  ["omp/19.3.0", "omp 19.3.0 is not a release whose task wrapper use was checked"],
  ["omp/19.6.0", "omp 19.6.0 is not a release whose task wrapper use was checked"],
  ["omp/19.5.1-beta.1", "omp 19.5.1-beta.1 is not a release whose task wrapper use was checked"],
  ["omp/19.5.10", "omp 19.5.10 is not a release whose task wrapper use was checked"],
  ["unknown", "cannot read the omp version (unknown)"],
])("on %s, inventory shows why the wrapper stays and removal keeps it", (version, reason) => {
  const path = ovnfsCheckout(NAME);
  const entry = wrapper(RETAINED, LINK);
  const env = { FAKE_OMP_VERSION: version };
  const record = inventory(env)[path];
  expect(record).toMatchObject({ verdict: "unused", automatic: true });
  expect(record.wrapper!.reasons.join(" ")).toContain(reason);
  const out = cleanWt(["remove", `${path}=${record.fingerprint}`], env);
  expect(out.json).toEqual({
    removed: [{ path, method: "ovnfs rm", wrapper: { entry, outcome: "retained", reason: expect.stringContaining(reason) } }], skipped: [], failed: [],
  });
  expect(contents(entry)).toEqual([OWNER, RECORD]);
});
