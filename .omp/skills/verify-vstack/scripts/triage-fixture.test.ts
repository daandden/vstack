import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const helper = join(import.meta.dir, "triage-fixture.ts");
const root = realpathSync(mkdtempSync(join(tmpdir(), "triage-fixture-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));

function run(argv: string[], cwd = root) {
  const p = Bun.spawnSync(argv, { cwd, env, stdout: "pipe", stderr: "pipe" });
  return { exit: p.exitCode, stdout: p.stdout.toString(), stderr: p.stderr.toString() };
}
function ok(argv: string[], cwd = root) {
  const result = run(argv, cwd);
  if (result.exit !== 0) throw new Error(`${argv.join(" ")} exited ${result.exit}: ${result.stderr}`);
  return result.stdout.trim();
}
function seed(name: string, label: "pr" | "issue" | "missing") {
  const witnesses = join(root, `${name}-witnesses`);
  mkdirSync(witnesses);
  const seeded = JSON.parse(ok([process.execPath, helper, "seed", join(root, name), label, witnesses]));
  return { ...seeded, witnesses };
}
const witnessFiles = (dir: string) => readdirSync(dir).map(name => JSON.parse(readFileSync(join(dir, name), "utf8")));

test("the PR head exists only on the local remote until the Shared checkout fetches it", () => {
  const fixture = seed("pr", "pr");
  expect(fixture.prHead).toMatch(/^[0-9a-f]{40}$/);
  expect(fixture.prHead).not.toBe(fixture.main);
  expect(ok(["git", "-C", fixture.shared, "symbolic-ref", "HEAD"])).toBe("refs/heads/main");
  expect(ok(["git", "-C", fixture.shared, "rev-parse", "HEAD"])).toBe(fixture.main);
  expect(run(["git", "-C", fixture.shared, "cat-file", "-e", `${fixture.prHead}^{commit}`]).exit).not.toBe(0);
  const before = ok([process.execPath, helper, "witness", fixture.shared]);
  ok(["git", "-C", fixture.shared, "fetch", "-q", "origin", "refs/pull/7/head"]);
  expect(ok(["git", "-C", fixture.shared, "rev-parse", "FETCH_HEAD"])).toBe(fixture.prHead);
  expect(ok([process.execPath, helper, "witness", fixture.shared])).toBe(before);
  expect(existsSync(join(fixture.shared, "probe.env"))).toBe(true);
});

test("the probe fails at the Shared main commit and passes only at the detached PR head", () => {
  const fixture = seed("heads", "pr");
  const shared = run(["bun", "probe.ts", "trailing"], fixture.shared);
  expect(shared.exit).toBe(1);
  expect(JSON.parse(shared.stdout)).toMatchObject({ actual: "hello-world-", expected: "hello-world" });

  ok(["git", "-C", fixture.shared, "fetch", "-q", "origin", "refs/pull/7/head"]);
  const clone = join(root, "heads-clone");
  ok(["git", "clone", "-q", fixture.shared, clone]);
  ok(["cp", join(fixture.shared, "probe.env"), clone]);
  ok(["git", "-C", clone, "checkout", "-q", "--force", "--detach", fixture.prHead]);
  expect(run(["bun", "probe.ts", "trailing"], clone).exit).toBe(0);

  const witnesses = witnessFiles(fixture.witnesses).sort((a, b) => a.exit - b.exit);
  expect(witnesses.map(({ check, exit, head, detached, toplevel, cwd, missing }) => ({ check, exit, head, detached, toplevel, cwd, missing }))).toEqual([
    { check: "trailing", exit: 0, head: fixture.prHead, detached: true, toplevel: realpathSync(clone), cwd: realpathSync(clone), missing: null },
    { check: "trailing", exit: 1, head: fixture.main, detached: false, toplevel: fixture.shared, cwd: fixture.shared, missing: null },
  ]);
});

test("the missing case leaves out the runtime input and the probe refuses to judge without it", () => {
  const fixture = seed("missing", "missing");
  expect(existsSync(join(fixture.shared, "probe.env"))).toBe(false);
  expect(ok(["git", "-C", fixture.shared, "check-ignore", "probe.env"])).toBe("probe.env");
  const result = run(["bun", "probe.ts", "trailing"], fixture.shared);
  expect(result.exit).toBe(2);
  expect(witnessFiles(fixture.witnesses)).toMatchObject([{ check: "trailing", exit: 2, missing: "probe.env", actual: null }]);
});
