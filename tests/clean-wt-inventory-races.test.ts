import { expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { copyTree } from "./support/copy-tree.ts";
import { writeExecutable } from "./support/executable.ts";
import { git } from "./support/fixture.ts";
import { cleanWtFixture, type Checkout, FAKE_OVNFS } from "./support/clean-wt-fixture.ts";
import { FAKE_OMP } from "./support/session-lease-holder.ts";

const fixture = cleanWtFixture();
const { cleanWt, inventory, linkedWorktree, taskSandbox, remove, ovnfsCheckout } = fixture;

function gitDuring(cwd: string, condition: string, action: string) {
  writeExecutable(join(fixture.dir, "bin", "git"), "sh", `
if [ "$PWD" = ${JSON.stringify(cwd)} ] && ${condition} && [ ! -f ${JSON.stringify(join(fixture.dir, "git-triggered"))} ]; then
  : > ${JSON.stringify(join(fixture.dir, "git-triggered"))}
  ${action}
fi
exec "$FAKE_GIT" "$@"
`);
}

test("removal skips a checkout whose session resumes during its inspection", async () => {
  const path = linkedWorktree("wt-resumed");
  fixture.session("resumed-session", path);
  const { fingerprint } = inventory()[path];
  gitDuring(path, '[ "$1" = status ]', `printf %s ${process.pid} > ${JSON.stringify(join(fixture.owners, "resumed-session"))}`);
  const { json } = cleanWt(["remove", `${path}=${fingerprint}`]);
  expect(json.removed).toEqual([]);
  expect(json.skipped).toEqual([{ path, reason: expect.stringContaining("it is in use now: session resumed-session") }]);
  expect(existsSync(path)).toBe(true);
});

test.each(["linked", "ovnfs"])("inventory accounts for a %s checkout deleted during a sibling inspection", (kind) => {
  const survivor = linkedWorktree("wt-a");
  const removed = kind === "linked" ? linkedWorktree("wt-z") : ovnfsCheckout("omp-gone");
  const later = join(fixture.base, "late");
  const state = JSON.stringify(join(fixture.ovnfsRoot, "checkouts.json"));
  const prior = inventory();
  rmSync(join(fixture.ovnfsRoot, "calls.jsonl"));
  writeExecutable(join(fixture.dir, "bin", "omp"), "sh", `
if [ "$1 $2 $3" = "worktree list --json" ]; then echo list >> ${JSON.stringify(join(fixture.dir, "omp-calls"))}; fi
exec bun ${JSON.stringify(FAKE_OMP)} "$@"
`);
  gitDuring(survivor, '[ "$1" = status ]', `
    ${kind === "linked" ? `"$FAKE_GIT" -C "$FAKE_OMP_PARENT" worktree remove ${JSON.stringify(removed)}` :
      `/bin/rm -r ${JSON.stringify(removed)}; echo '[]' > ${state}`}
    /bin/mkdir ${JSON.stringify(later)}
`);
  const r = cleanWt(["inventory", "--progress"]);
  expect(r.code).toBe(0);
  const report = Object.fromEntries(r.json.checkouts.map((record: Checkout) => [record.path, record]));
  expect(Object.keys(report)).toEqual([survivor, removed]);
  expect(report[survivor]).toEqual(prior[survivor]);
  expect(report[removed]).toMatchObject({
    outcome: "vanished", verdict: "uncertain", automatic: false, fingerprint: "",
    failure: { stage: kind === "linked" ? "layout" : "inspection", error: expect.stringContaining("ENOENT") },
  });
  expect(r.stderr.split("\n").filter(Boolean).map((line) => JSON.parse(line))).toContainEqual(
    expect.objectContaining({ phase: "checkout", stage: "vanished", path: removed }),
  );
  expect(readFileSync(join(fixture.dir, "omp-calls"), "utf8").trim().split("\n")).toHaveLength(2);
  expect(readFileSync(join(fixture.ovnfsRoot, "calls.jsonl"), "utf8").trim().split("\n").filter((line) => JSON.parse(line).args.includes("ls"))).toHaveLength(2);
  expect(existsSync(removed)).toBe(false);
  expect(existsSync(survivor)).toBe(true);
  expect(existsSync(later)).toBe(true);
});

test.each(["linked", "ovnfs"])("inventory distinguishes a known %s replacement at the listed path", (kind) => {
  const survivor = linkedWorktree("wt-a");
  const replaced = kind === "linked" ? linkedWorktree("wt-z") : ovnfsCheckout("omp-reused");
  const before = inventory()[replaced];
  expect(before.automatic).toBe(true);
  gitDuring(survivor, '[ "$1" = status ]', kind === "linked"
    ? `"$FAKE_GIT" -C "$FAKE_OMP_PARENT" worktree remove ${JSON.stringify(replaced)}
      "$FAKE_GIT" -C "$FAKE_OMP_PARENT" worktree add -q ${JSON.stringify(replaced)} wt/wt-z`
    : `/bin/mv ${JSON.stringify(replaced)} ${JSON.stringify(join(fixture.dir, "previous"))}
      "$FAKE_GIT" clone -q --no-hardlinks "$FAKE_OMP_PARENT" ${JSON.stringify(replaced)}`);
  const r = cleanWt(["inventory", "--progress"]);
  expect(r.code).toBe(0);
  expect(r.json.checkouts).toEqual([
    expect.objectContaining({ path: survivor, outcome: "inspected", automatic: true }),
    expect.objectContaining({ path: replaced, outcome: "replaced", verdict: "uncertain", automatic: false, fingerprint: "" }),
  ]);
  expect(r.stderr).not.toContain("confirm absence");
  expect(existsSync(replaced)).toBe(true);
  const removal = remove("--approve", replaced, `${replaced}=${before.fingerprint}`);
  expect(removal.removed).toEqual([]);
  expect(removal.skipped).toEqual([{ path: replaced, reason: "it changed since the inventory", code: "changed" }]);
  expect(existsSync(replaced)).toBe(true);
});

test("inventory reports an ovnfs name reused at a different path without adding the replacement", () => {
  const survivor = linkedWorktree("wt-a");
  const path = ovnfsCheckout("omp-reused");
  const replacement = join(fixture.ovnfsRoot, "replacement");
  git(fixture.dir, "clone", "-q", "--no-hardlinks", fixture.repo, replacement);
  const state = join(fixture.ovnfsRoot, "checkouts.json");
  const updated = join(fixture.dir, "replacement-list.json");
  const [entry] = JSON.parse(readFileSync(state, "utf8"));
  writeFileSync(updated, JSON.stringify([{ ...entry, path: replacement }]));
  gitDuring(survivor, '[ "$1" = status ]', `
    /bin/mv ${JSON.stringify(path)} ${JSON.stringify(join(fixture.dir, "retired-checkout"))}
    /bin/mv ${JSON.stringify(updated)} ${JSON.stringify(state)}
  `);

  const report = inventory();
  expect(Object.keys(report)).toEqual([survivor, path]);
  expect(report[survivor]).toMatchObject({ outcome: "inspected", automatic: true });
  expect(report[path]).toMatchObject({ outcome: "replaced", verdict: "uncertain", automatic: false, fingerprint: "" });
  expect(existsSync(path)).toBe(false);
  expect(existsSync(replacement)).toBe(true);
});

test("inventory protects a native checkout replaced during the ovnfs listing", () => {
  const survivor = linkedWorktree("wt-a");
  const path = linkedWorktree("wt-recreated");
  writeExecutable(join(fixture.dir, "bin", "ovnfs"), "sh", `
if [ "$1 $2" = "--json ls" ] && [ ! -f ${JSON.stringify(join(fixture.dir, "recreated"))} ]; then
  "$FAKE_GIT" -C "$FAKE_OMP_PARENT" worktree remove ${JSON.stringify(path)} &&
  "$FAKE_GIT" -C "$FAKE_OMP_PARENT" worktree add -q ${JSON.stringify(path)} wt/wt-recreated || exit 1
  : > ${JSON.stringify(join(fixture.dir, "recreated"))}
fi
exec bun ${JSON.stringify(FAKE_OVNFS)} "$@"
`);
  const report = inventory();
  expect(Object.keys(report)).toEqual([survivor, path]);
  expect(report[survivor]).toMatchObject({ outcome: "inspected", automatic: true });
  expect(existsSync(join(fixture.dir, "recreated"))).toBe(true);
  expect(existsSync(path)).toBe(true);
  const removal = cleanWt(["remove", `${path}=${report[path].fingerprint}`]);
  expect({ present: existsSync(path), exit: removal.code, removed: removal.json?.removed }).toEqual({
    present: true, exit: 2, removed: undefined,
  });
  expect(removal.stderr).toContain("is not <path>=<fingerprint>");
  expect(report[path]).toMatchObject({ outcome: "replaced", verdict: "uncertain", automatic: false, fingerprint: "" });
  expect(existsSync(survivor)).toBe(true);
});

function replaceAfterListing(kind: "omp" | "ovnfs", path: string, replacement: string, skipFirst = false) {
  const listing = kind === "omp" ? "worktree list --json" : "--json ls";
  const script = kind === "omp" ? FAKE_OMP : FAKE_OVNFS;
  const first = join(fixture.dir, "first-list");
  const retired = join(fixture.dir, "retired-after-list");
  writeExecutable(join(fixture.dir, "bin", kind), "sh", `
bun ${JSON.stringify(script)} "$@" || exit $?
if [ "$*" = ${JSON.stringify(listing)} ] && [ ! -d ${JSON.stringify(retired)} ]; then
  ${skipFirst ? `if [ ! -f ${JSON.stringify(first)} ]; then : > ${JSON.stringify(first)}; exit 0; fi` : ""}
  /bin/mv ${JSON.stringify(path)} ${JSON.stringify(retired)} &&
  /bin/mv ${JSON.stringify(replacement)} ${JSON.stringify(path)} || exit 1
fi
`);
  return retired;
}

test.each(["omp", "ovnfs"] as const)("discovery cannot authorize removal of a replacement made before the %s lister exits", (kind) => {
  const path = kind === "omp" ? linkedWorktree("wt-recreated") : ovnfsCheckout("omp-recreated");
  const replacement = join(fixture.dir, "replacement");
  copyTree(path, replacement);
  const retired = replaceAfterListing(kind, path, replacement);

  const checkout = inventory()[path];
  expect(existsSync(retired)).toBe(true);
  const result = cleanWt(["remove", `${path}=${checkout.fingerprint}`]);
  expect({ survives: existsSync(path), code: result.code, removed: result.json?.removed }).toEqual({
    survives: true, code: 2, removed: undefined,
  });
  expect(checkout).toMatchObject({ outcome: "replaced", automatic: false, fingerprint: "" });
});

test.each(["omp", "ovnfs"] as const)("removal skips a matching fingerprint if the checkout changed during its fresh %s listing", (kind) => {
  const path = kind === "omp" ? linkedWorktree("wt-recreated") : ovnfsCheckout("omp-recreated");
  const checkout = inventory()[path];
  expect(checkout.automatic).toBe(true);
  const replacement = join(fixture.dir, "previously-inventoried");
  renameSync(path, replacement);
  copyTree(replacement, path);
  const retired = replaceAfterListing(kind, path, replacement, true);

  const result = remove(`${path}=${checkout.fingerprint}`);
  expect(existsSync(retired)).toBe(true);
  expect({ survives: existsSync(path), ...result }).toMatchObject({
    survives: true, removed: [], failed: [],
    skipped: [{ path, reason: expect.stringContaining("different checkout instance") }],
  });
});

test("inventory protects a listed ovnfs path whose initial instance could not be observed", () => {
  const survivor = linkedWorktree("wt-a");
  const path = ovnfsCheckout("omp-invisible");
  const hidden = join(fixture.dir, "hidden");
  renameSync(path, hidden);
  gitDuring(survivor, '[ "$1" = status ]', `/bin/mv ${JSON.stringify(hidden)} ${JSON.stringify(path)}`);
  const r = cleanWt(["inventory", "--progress"]);
  expect(r.code).toBe(0);
  expect(r.json.checkouts[1]).toMatchObject({ path, verdict: "uncertain", automatic: false, fingerprint: "" });
  expect(r.json.checkouts[1].outcome).not.toBe("vanished");
  expect(r.json.checkouts[1].outcome).not.toBe("replaced");
  expect(r.stderr).toContain("confirm absence");
  expect(existsSync(path)).toBe(true);
});

test.each(["git file", "disk", "listing"])("inventory does not infer absence from a missing %s alone", (missing) => {
  const survivor = linkedWorktree("wt-a");
  const path = missing === "git file" ? linkedWorktree("wt-z") : ovnfsCheckout("omp-gone");
  const removeGit = `/bin/rm ${JSON.stringify(join(path, ".git"))}`;
  gitDuring(survivor, '[ "$1" = status ]', missing === "git file" ? removeGit :
    missing === "disk" ? `/bin/rm -r ${JSON.stringify(path)}` :
      `${removeGit}; echo '[]' > ${JSON.stringify(join(fixture.ovnfsRoot, "checkouts.json"))}`);
  const r = cleanWt(["inventory", "--progress"]);
  expect(r.code).toBe(0);
  expect(r.json.checkouts[1]).toMatchObject({
    path, outcome: "inspection failed", fingerprint: "", automatic: false, verdict: "uncertain",
    failure: { stage: missing === "git file" ? "layout" : "inspection", error: expect.stringMatching(/ENOENT|not a git repository/) },
  });
  expect(r.stderr).toContain("confirm absence");
  const refused = cleanWt(["remove", `${path}=${r.json.checkouts[1].fingerprint}`]);
  expect(refused.code).toBe(2);
  expect(refused.stderr).toContain("is not <path>=<fingerprint>");
  expect(existsSync(path)).toBe(missing !== "disk");
});

test("inventory reports missing Git without mistaking it for a missing checkout", () => {
  const path = linkedWorktree("wt-a");
  const bins = join(fixture.dir, "bin");
  symlinkSync(process.execPath, join(bins, "bun"));
  const r = cleanWt(["inventory", "--progress"], { PATH: bins });
  expect(r.code).toBe(0);
  expect(r.json.checkouts).toEqual([expect.objectContaining({
    path, outcome: "inspection failed", fingerprint: "", automatic: false, verdict: "uncertain",
    failure: { stage: "source resolution", error: expect.stringMatching(/ENOENT|not found/) },
  })]);
  expect(r.stderr).toContain("confirm absence");
  expect(existsSync(path)).toBe(true);
});

test("inventory accounts for failed source resolution and protects all dependents without affecting other checkouts", () => {
  const unrelated = linkedWorktree("wt-a");
  const broken = join(fixture.dir, "broken-source");
  git(fixture.dir, "clone", "-q", fixture.repo, broken);
  const first = ovnfsCheckout("omp-first", broken);
  const second = ovnfsCheckout("omp-second", first);
  writeExecutable(join(fixture.dir, "bin", "git"), "sh", `
if [ "$PWD" = ${JSON.stringify(broken)} ] && [ "$1" = rev-parse ]; then
  echo 'fixture source evidence failure' >&2
  exit 71
fi
exec "$FAKE_GIT" "$@"
`);
  const r = cleanWt(["inventory", "--progress"]);
  expect(r.code).toBe(0);
  expect(r.json.checkouts).toEqual([
    expect.objectContaining({ path: unrelated, outcome: "inspected", automatic: true }),
    ...[first, second].map((path) => expect.objectContaining({
      path, outcome: "inspection failed", verdict: "uncertain", automatic: false, fingerprint: "",
      failure: { stage: "source resolution", error: expect.stringContaining("fixture source evidence failure") },
    })),
  ]);
  expect(r.stderr).toContain("confirm absence");
  expect([first, second, unrelated].every(existsSync)).toBe(true);
});

test("a vanished unrelated Git registration does not block a task clone's alternates", () => {
  const survivor = linkedWorktree("wt-a");
  const unrelated = linkedWorktree("wt-b");
  const registration = git(unrelated, "rev-parse", "--absolute-git-dir").trim();
  const gitFile = join(unrelated, ".git");
  const entry = taskSandbox("wt-z", { pid: Bun.spawnSync(["true"]).pid, id: "Alternates" });
  const task = join(entry, "m");
  gitDuring(survivor, '[ "$1" = status ]', `
    /bin/mv ${JSON.stringify(registration)} ${JSON.stringify(join(fixture.dir, "retired-registration"))}
    /bin/chmod 000 ${JSON.stringify(gitFile)}
  `);
  try {
    const report = inventory();
    expect(existsSync(registration)).toBe(false);
    expect(report[unrelated]).toMatchObject({
      outcome: "inspection failed", automatic: false, fingerprint: "",
      failure: { stage: "layout", error: expect.stringContaining("EACCES") },
    });
    expect(report[task]).toMatchObject({
      kind: "task-isolation", outcome: "inspected", automatic: true, source_git_dir: join(fixture.repo, ".git"),
    });
  } finally {
    chmodSync(gitFile, 0o644);
  }
});
