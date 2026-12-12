import { afterAll, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { ENV as BASE_ENV } from "./support/fixture.ts";

const SCRIPT = join(import.meta.dir, "../plugin/skills/setup-vstack/scripts/private-skills.ts");
const PROJECT = join(import.meta.dir, "../plugin/skills/setup-vstack/scripts/project.ts");
const GIT = Bun.which("git");
if (!GIT) throw new Error("Private skill discovery tests require Git on PATH.");
const dirs: string[] = [];
afterAll(() => dirs.forEach(dir => rmSync(dir, { recursive: true, force: true })));

function put(path: string, text: string) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); }
function env(root: string, extra: Record<string, string> = {}) {
  const base = dirname(root);
  return { ...BASE_ENV, HOME: join(base, "home"), PATH: [join(base, "bin"), dirname(GIT!), BASE_ENV.PATH].join(":"), ...extra };
}
function git(cwd: string, ...args: string[]) {
  const result = Bun.spawnSync([GIT!, ...args], { cwd, env: BASE_ENV, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.toString().trim();
}
/** A Private mode repo whose `omp config path` boundary prints a fixture user config directory. */
function repo() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "vstack-skills-"))); dirs.push(base);
  const root = join(base, "app"); mkdirSync(root);
  const template = join(base, "empty-template"); mkdirSync(template);
  mkdirSync(join(base, "home/.omp/agent"), { recursive: true });
  const omp = join(base, "bin/omp");
  put(omp, `#!/bin/sh\nif test "$1 $2" = "config path"; then printf '%s\\n' '${join(base, "home/.omp/agent")}'; exit 0; fi\nexit 3\n`);
  chmodSync(omp, 0o755);
  git(root, "init", "--template", template, "-q", "-b", "main");
  put(join(root, "README"), "fixture\n");
  git(root, "add", "README"); git(root, "commit", "-qm", "initial");
  mkdirSync(join(root, ".git/vstack/config"), { recursive: true });
  return root;
}
function skill(dir: string, name: string, description = `${name} skill`) {
  put(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: ${description}\n---\n${name}\n`);
}
/** A skill folder whose frontmatter names `name`, or names nothing when `name` is null. */
function skillAt(folder: string, name: string | null, description: string) {
  put(join(folder, "SKILL.md"), `---\n${name === null ? "" : `name: ${name}\n`}description: ${description}\n---\n${description}\n`);
}
function run(root: string, args: string[], extra: Record<string, string> = {}) {
  const p = Bun.spawnSync([process.execPath, SCRIPT, ...args], { cwd: root, env: env(root, extra), stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, stdout: p.stdout.toString(), stderr: p.stderr.toString(), json: () => JSON.parse(p.stdout.toString()) };
}
const shared = (root: string) => join(root, ".git/vstack/skills");
const settings = (checkout: string) => Bun.YAML.parse(readFileSync(join(checkout, ".omp/config.yml"), "utf8"));
const statuses = (report: { checkouts: { root: string; status: string }[] }) => Object.fromEntries(report.checkouts.map(c => [c.root, c.status]));

test("setup lets the main checkout and existing worktrees discover shared skills while preserving local settings and Verify links", () => {
  const root = repo(); const older = join(dirname(root), "older");
  skill(shared(root), "verify-app"); skill(shared(root), "late");
  mkdirSync(join(root, ".omp/skills"), { recursive: true });
  symlinkSync(join(shared(root), "verify-app"), join(root, ".omp/skills/verify-app"));
  skill(join(root, ".omp/skills"), "own"); git(root, "add", ".omp/skills/own"); git(root, "commit", "-qm", "own skill");
  put(join(root, ".git/info/exclude"), "# own rules\n.omp/skills/verify-*\n");
  git(root, "worktree", "add", "-q", "-b", "older", older);
  put(join(older, ".omp/config.yml"), "# mine\ntheme: dark\n");

  const first = run(root, ["apply"]);
  const report = first.json();
  expect(statuses(report)).toEqual({ [root]: "created", [older]: "added" });
  expect(report.name_conflicts).toEqual([]);
  expect(settings(root)).toEqual({ skills: { customDirectories: [shared(root)] } });
  expect(readFileSync(join(older, ".omp/config.yml"), "utf8").startsWith("# mine\ntheme: dark\n")).toBe(true);
  expect(settings(older)).toEqual({ theme: "dark", skills: { customDirectories: [shared(root)] } });
  expect(readFileSync(join(root, ".git/info/exclude"), "utf8")).toBe("# own rules\n.omp/skills/verify-*\n/.omp/config.yml\n");
  expect(git(root, "status", "--porcelain")).toBe("");
  expect(git(older, "status", "--porcelain")).toBe("");
  expect(readlinkSync(join(root, ".omp/skills/verify-app"))).toBe(join(shared(root), "verify-app"));
  expect(readFileSync(join(root, ".omp/skills/own/SKILL.md"), "utf8")).toBe("---\nname: own\ndescription: own skill\n---\nown\n");

  const before = [root, older].map(c => readFileSync(join(c, ".omp/config.yml"), "utf8"));
  const again = run(root, ["apply"]).json();
  expect(statuses(again)).toEqual({ [root]: "configured", [older]: "configured" });
  expect([root, older].map(c => readFileSync(join(c, ".omp/config.yml"), "utf8"))).toEqual(before);
  expect(readFileSync(join(root, ".git/info/exclude"), "utf8")).toBe("# own rules\n.omp/skills/verify-*\n/.omp/config.yml\n");
});

test("tracked, unreadable and incompatible project settings stay untouched and leave setup incomplete", () => {
  const root = repo(); const base = dirname(root);
  const [nested, broken, alternate] = ["nested", "broken", "alternate"].map(name => {
    const path = join(base, name); git(root, "worktree", "add", "-q", "-b", name, path); return path;
  });
  put(join(root, ".omp/config.yml"), "model: tracked\n"); git(root, "add", ".omp/config.yml"); git(root, "commit", "-qm", "tracked settings");
  put(join(nested!, ".omp/config.yml"), "skills:\n  enableClaudeProject: false\n");
  put(join(broken!, ".omp/config.yml"), "a: [1,\n");
  put(join(alternate!, ".omp/config.yaml"), "theme: light\n");

  const result = run(root, ["apply"]);
  expect(result.code).toBe(1);
  const report = result.json();
  expect(report.complete).toBe(false);
  expect(statuses(report)).toEqual({ [root]: "conflict", [nested!]: "conflict", [broken!]: "conflict", [alternate!]: "conflict" });
  for (const checkout of report.checkouts) expect(checkout.detail).toBeTruthy();
  expect(readFileSync(join(root, ".omp/config.yml"), "utf8")).toBe("model: tracked\n");
  expect(readFileSync(join(nested!, ".omp/config.yml"), "utf8")).toBe("skills:\n  enableClaudeProject: false\n");
  expect(readFileSync(join(broken!, ".omp/config.yml"), "utf8")).toBe("a: [1,\n");
  expect(existsSync(join(alternate!, ".omp/config.yml"))).toBe(false);
  expect(existsSync(join(root, ".git/info/exclude"))).toBe(false);
});

test("local skills that omp lists under a shared skill's name are reported and left unchanged", () => {
  const root = repo(); const older = join(dirname(root), "older");
  skill(shared(root), "late"); skill(shared(root), "verify-app");
  skillAt(join(shared(root), "folder-x"), "front-x", "shared front-x");
  const local = join(root, ".omp/skills");
  skillAt(join(local, "late"), "renamed", "local folder late named renamed");
  skillAt(join(local, "other"), "late", "local folder other named late");
  skillAt(join(local, "front-x"), null, "local folder front-x without a name");
  symlinkSync(join(shared(root), "verify-app"), join(local, "verify-app"));
  git(root, "worktree", "add", "-q", "-b", "older", older);
  const elsewhere = join(dirname(root), "elsewhere"); skill(elsewhere, "late", "foreign late");
  mkdirSync(join(older, ".claude/skills"), { recursive: true });
  symlinkSync(join(elsewhere, "late"), join(older, ".claude/skills/late"));
  const before = ["late", "other", "front-x"].map(name => readFileSync(join(local, name, "SKILL.md"), "utf8"));

  const expected = [
    { root, name: "front-x", path: join(local, "front-x") },
    { root, name: "late", path: join(local, "other") },
    { root: older, name: "late", path: join(older, ".claude/skills/late") },
  ];
  const report = run(root, ["apply"]).json();
  expect(statuses(report)).toEqual({ [root]: "created", [older]: "created" });
  expect(report.name_conflicts).toEqual(expected);
  expect(run(root, ["apply"]).json().name_conflicts).toEqual(expected);
  expect(["late", "other", "front-x"].map(name => readFileSync(join(local, name, "SKILL.md"), "utf8"))).toEqual(before);
  expect(readlinkSync(join(local, "verify-app"))).toBe(join(shared(root), "verify-app"));
  expect(readlinkSync(join(older, ".claude/skills/late"))).toBe(join(elsewhere, "late"));
});

test("user-level skill directories that a project setting would hide block every checkout write", () => {
  const root = repo();
  put(join(dirname(root), "home/.omp/agent/config.yml"), "skills:\n  customDirectories:\n    - ~/my-skills\n");
  const hidden = run(root, ["apply"]);
  expect(hidden.code).toBe(1);
  expect(hidden.json().user_settings.status).toBe("conflict");
  expect(hidden.json().user_settings.detail).toContain(join(dirname(root), "home/.omp/agent/config.yml"));
  expect(existsSync(join(root, ".omp/config.yml"))).toBe(false);
  expect(existsSync(join(root, ".git/info/exclude"))).toBe(false);

  rmSync(join(dirname(root), "home/.omp/agent/config.yml"));
  put(join(dirname(root), "bin/omp"), "#!/bin/sh\nexit 3\n");
  const unknown = run(root, ["apply"]);
  expect(unknown.code).toBe(1);
  expect(unknown.json().user_settings.status).toBe("unknown");
  expect(existsSync(join(root, ".omp/config.yml"))).toBe(false);
});

test("branch ignore rules that re-include the settings file keep only that checkout unconfigured", () => {
  const root = repo(); const reinclude = join(dirname(root), "reinclude");
  git(root, "checkout", "-q", "-b", "reinclude");
  put(join(root, ".gitignore"), "!/.omp/config.yml\n"); git(root, "add", ".gitignore"); git(root, "commit", "-qm", "re-include");
  git(root, "checkout", "-q", "main");
  git(root, "worktree", "add", "-q", reinclude, "reinclude");
  const result = run(root, ["apply"]);
  expect(result.code).toBe(1);
  const report = result.json();
  expect(statuses(report)).toEqual({ [root]: "created", [reinclude]: "conflict" });
  expect(report.checkouts.find((c: { root: string }) => c.root === reinclude).detail).toContain("excluded from Git");
  expect(existsSync(join(reinclude, ".omp/config.yml"))).toBe(false);
  expect(git(root, "status", "--porcelain")).toBe("");
});

test("Standard mode is refused without project settings writes", () => {
  const root = repo(); rmSync(join(root, ".git/vstack"), { recursive: true });
  for (const command of ["plan", "apply"]) {
    const result = run(root, [command]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Private mode");
  }
  expect(existsSync(join(root, ".omp/config.yml"))).toBe(false);
  const state = Bun.spawnSync([process.execPath, PROJECT, "state"], { cwd: root, env: env(root), stdout: "pipe", stderr: "pipe" });
  expect(JSON.parse(state.stdout.toString()).private_skills).toBeNull();
});

test("symlinked repository metadata is refused before setup writes anything", () => {
  const cases: [string, (root: string, outside: string) => void][] = [
    ["info directory", (root, outside) => { mkdirSync(outside); symlinkSync(outside, join(root, ".git/info")); }],
    ["info/exclude", (root, outside) => { put(outside, "# outside\n"); mkdirSync(join(root, ".git/info")); symlinkSync(outside, join(root, ".git/info/exclude")); }],
    ["vstack directory", (root, outside) => { mkdirSync(join(outside, "config"), { recursive: true }); rmSync(join(root, ".git/vstack"), { recursive: true }); symlinkSync(outside, join(root, ".git/vstack")); }],
    ["shared skill directory", (root, outside) => { skill(outside, "late"); symlinkSync(outside, shared(root)); }],
  ];
  for (const [label, arrange] of cases) {
    const root = repo(); const outside = join(dirname(root), "outside");
    arrange(root, outside);
    const snapshot = () => Bun.spawnSync(["find", outside, "-print"], { stdout: "pipe" }).stdout.toString() +
      (lstatSync(outside).isFile() ? readFileSync(outside, "utf8") : "");
    const before = snapshot();
    for (const command of ["plan", "apply"]) {
      const result = run(root, [command]);
      expect({ label, command, code: result.code }).toEqual({ label, command, code: 2 });
    }
    expect({ label, settings: existsSync(join(root, ".omp/config.yml")) }).toEqual({ label, settings: false });
    expect({ label, outside: snapshot() }).toEqual({ label, outside: before });
    expect({ label, hook: hookSettings(root) }).toEqual({ label, hook: "" });
  }
});

const MCP = join(import.meta.dir, "../plugin/skills/setup-vstack/scripts/private-mcp.ts");
function requireHookGit() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "vstack-skills-git-"))); dirs.push(base);
  git(base, "init", "-q");
  const version = git(base, "--version");
  const match = /^git version (\d+)\.(\d+)(?:\.|$)/.exec(version);
  const probe = Bun.spawnSync([GIT!, "-c", "hook.fixture-capability.event=post-checkout", "-c", "hook.fixture-capability.command=printf fixture-config-hook",
    "hook", "run", "--ignore-missing", "post-checkout", "--", "0".repeat(40), "0".repeat(40), "1"], { cwd: base, env: { ...BASE_ENV, HOME: base }, stdout: "pipe", stderr: "pipe" });
  if (!match || !(+match[1]! > 2 || (+match[1]! === 2 && +match[2]! >= 54)) || probe.exitCode !== 0 || probe.stderr.toString() !== "fixture-config-hook") {
    throw new Error(`Private skill hook tests require configuration-hook-capable Git 2.54 or later. Selected ${GIT}: ${version}. See docs/maintainer.md test prerequisites.`);
  }
}
function hook(root: string, old = "0".repeat(40)) {
  const p = Bun.spawnSync([GIT!, "hook", "run", "--ignore-missing", "post-checkout", "--", old, git(root, "rev-parse", "HEAD"), "1"], {
    cwd: root, env: env(root), stdout: "pipe", stderr: "pipe",
  });
  return { code: p.exitCode, stderr: p.stderr.toString() };
}
function state(root: string) {
  const p = Bun.spawnSync([process.execPath, PROJECT, "state"], { cwd: root, env: env(root), stdout: "pipe", stderr: "pipe" });
  expect(p.exitCode).toBe(0); return JSON.parse(p.stdout.toString()).private_skills;
}
function hookSettings(root: string) {
  return Bun.spawnSync([GIT!, "config", "--get-regexp", "^hook\\.vstack-private-skills\\."], { cwd: root, env: BASE_ENV, stdout: "pipe" }).stdout.toString();
}

test("the named hook configures future worktrees beside the MCP hook and prior hooks", () => {
  requireHookGit();
  const root = repo(); const log = join(dirname(root), "hooks.log");
  skill(shared(root), "late");
  const legacy = join(root, ".git/custom-hooks/post-checkout");
  const legacyBytes = `#!/bin/sh\nprintf 'legacy\\n' >> '${log}'\n`;
  put(legacy, legacyBytes); chmodSync(legacy, 0o755);
  git(root, "config", "core.hooksPath", dirname(legacy));
  git(root, "config", "hook.unrelated.command", `printf 'named\\n' >> '${log}'`);
  git(root, "config", "hook.unrelated.event", "post-checkout");
  const mcpPlan = Bun.spawnSync([process.execPath, MCP, "plan"], { cwd: root, env: env(root), stdout: "pipe", stderr: "pipe" });
  put(join(root, ".git/mcp-plan.json"), mcpPlan.stdout.toString());
  expect(Bun.spawnSync([process.execPath, MCP, "apply", "--plan", join(root, ".git/mcp-plan.json")], { cwd: root, env: env(root) }).exitCode).toBe(0);
  expect(state(root).pending).toBe(true);

  const result = run(root, ["apply"]);
  expect(result.code).toBe(0);
  expect(result.json().complete).toBe(true);
  expect(result.json().hook.status).toBe("installed");
  expect(state(root).pending).toBe(false);

  const future = join(dirname(root), "future");
  git(root, "worktree", "add", "-q", "-b", "future", future);
  expect(settings(future)).toEqual({ skills: { customDirectories: [shared(root)] } });
  expect(readlinkSync(join(future, ".omp/mcp.json"))).toBe(join(root, ".git/vstack/mcp/mcp.json"));
  expect(git(future, "status", "--porcelain")).toBe("");
  expect(readFileSync(log, "utf8").split("\n").filter(Boolean).sort()).toEqual(["legacy", "named"]);

  const settingsBefore = hookSettings(root);
  expect(run(root, ["apply"]).code).toBe(0);
  expect(hookSettings(root)).toBe(settingsBefore);
  expect(git(root, "config", "--get-all", "hook.vstack-private-mcp.event")).toBe("post-checkout");
  expect(git(root, "config", "core.hooksPath")).toBe(dirname(legacy));
  expect(readFileSync(legacy, "utf8")).toBe(legacyBytes);
  expect(statuses(run(root, ["apply"]).json())).toEqual({ [root]: "configured", [future]: "configured" });

  rmSync(join(future, ".omp/config.yml"));
  expect(state(root).pending).toBe(true);
});

test("the hook refuses tracked or incompatible settings in a new worktree and leaves them in place", () => {
  requireHookGit();
  const root = repo(); const base = dirname(root);
  git(root, "checkout", "-q", "-b", "tracked");
  put(join(root, ".omp/config.yml"), "model: tracked\n"); git(root, "add", ".omp/config.yml"); git(root, "commit", "-qm", "tracked settings");
  git(root, "checkout", "-q", "main");
  expect(run(root, ["apply"]).code).toBe(0);

  const trackedTree = join(base, "tracked");
  const added = Bun.spawnSync([GIT!, "worktree", "add", "-q", trackedTree, "tracked"], { cwd: root, env: env(root), stdout: "pipe", stderr: "pipe" });
  expect(added.stderr.toString()).toContain(`${join(trackedTree, ".omp/config.yml")} is tracked`);
  expect(readFileSync(join(trackedTree, ".omp/config.yml"), "utf8")).toBe("model: tracked\n");
  expect(existsSync(join(trackedTree, ".git"))).toBe(true);

  const plain = join(base, "plain");
  git(root, "worktree", "add", "-q", "-b", "plain", plain);
  put(join(plain, ".omp/config.yml"), "skills:\n  enableClaudeProject: false\n");
  const refused = hook(plain);
  expect(refused.code).not.toBe(0);
  expect(refused.stderr).toContain("skills settings");
  expect(readFileSync(join(plain, ".omp/config.yml"), "utf8")).toBe("skills:\n  enableClaudeProject: false\n");
  rmSync(join(plain, ".omp/config.yml"));
  expect(hook(plain, git(root, "rev-parse", "HEAD")).code).toBe(0);
  expect(existsSync(join(plain, ".omp/config.yml"))).toBe(false);
  expect(hook(plain).code).toBe(0);
  expect(settings(plain)).toEqual({ skills: { customDirectories: [shared(root)] } });
});

test("unowned or changed hook definitions are reported and never replaced", () => {
  requireHookGit();
  const root = repo();
  git(root, "config", "hook.vstack-private-skills.command", "printf other");
  git(root, "config", "hook.vstack-private-skills.event", "post-checkout");
  const before = hookSettings(root);
  const result = run(root, ["apply"]);
  expect(result.code).toBe(1);
  expect(result.json().hook.status).toBe("conflict");
  expect(statuses(result.json())).toEqual({ [root]: "created" });
  expect(hookSettings(root)).toBe(before);
});

test("unsupported creator Git configures existing checkouts but leaves future worktrees incomplete", () => {
  const root = repo();
  const boundary = join(dirname(root), "unsupported-git"); mkdirSync(boundary);
  const executable = join(boundary, "git");
  put(executable, `#!/bin/sh\nif test "$1" = --version; then\n  printf 'version capability unavailable\\n' >&2\n  exit 1\nfi\nexec '${GIT!.replaceAll("'", "'\\''")}' "$@"\n`);
  chmodSync(executable, 0o755);
  const result = run(root, ["apply"], { PATH: [join(dirname(root), "bin"), boundary, env(root).PATH].join(":") });
  expect(result.code).toBe(1);
  const report = result.json();
  expect(report.git.supported).toBe(false);
  expect(report.git.remedy).toContain("2.54");
  expect(report.hook.status).toBe("missing");
  expect(statuses(report)).toEqual({ [root]: "created" });
  expect(hookSettings(root)).toBe("");
});

test("the hook refuses already configured settings that a new branch's ignore rules make visible", () => {
  requireHookGit();
  const root = repo(); const reinclude = join(dirname(root), "reinclude");
  git(root, "checkout", "-q", "-b", "reinclude");
  put(join(root, ".gitignore"), "!/.omp/config.yml\n"); git(root, "add", ".gitignore"); git(root, "commit", "-qm", "re-include");
  git(root, "checkout", "-q", "main");
  expect(run(root, ["apply"]).code).toBe(0);
  const added = Bun.spawnSync([GIT!, "worktree", "add", "-q", reinclude, "reinclude"], { cwd: root, env: env(root), stdout: "pipe", stderr: "pipe" });
  expect(added.stderr.toString()).toContain("visible to Git");
  const copied = readFileSync(join(root, ".omp/config.yml"), "utf8");
  put(join(reinclude, ".omp/config.yml"), copied);
  const refused = hook(reinclude);
  expect(refused.code).not.toBe(0);
  expect(refused.stderr).toContain("visible to Git");
  expect(readFileSync(join(reinclude, ".omp/config.yml"), "utf8")).toBe(copied);
});

test("a hook that names a moved helper is a conflict that setup never reclaims", () => {
  requireHookGit();
  const root = repo();
  const moved = join(dirname(root), "old-plugin/scripts"); mkdirSync(moved, { recursive: true });
  for (const name of ["private-skills.ts", "private-mcp.ts", "private-guards.ts"]) {
    writeFileSync(join(moved, name), readFileSync(join(dirname(SCRIPT), name)));
  }
  const old = Bun.spawnSync([process.execPath, join(moved, "private-skills.ts"), "apply"], { cwd: root, env: env(root), stdout: "pipe", stderr: "pipe" });
  expect(old.exitCode).toBe(0);
  const before = hookSettings(root);
  expect(before).toContain(join(moved, "private-skills.ts"));

  for (let attempt = 0; attempt < 2; attempt++) {
    const result = run(root, ["apply"]);
    expect(result.code).toBe(1);
    expect(result.json().hook.status).toBe("conflict");
    expect(hookSettings(root)).toBe(before);
  }
  expect(state(root).pending).toBe(true);
});

const OMP = Bun.which("omp");
test.skipIf(!OMP)("native omp lists and reads a shared skill once and keeps a same-name local skill apart", () => {
  const root = repo(); const home = join(dirname(root), "native-home");
  mkdirSync(home);
  const nativeEnv = {
    PATH: [dirname(GIT!), dirname(OMP!), dirname(process.execPath), "/usr/bin", "/bin"].join(":"), HOME: home, TERM: "dumb",
    GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
  };
  skillAt(join(shared(root), "late"), "late", "Shared late from storage");
  skillAt(join(shared(root), "verify-app"), "verify-app", "Shared verify-app from storage");
  skillAt(join(root, ".omp/skills/other"), "late", "Local other named late");
  symlinkSync(join(shared(root), "verify-app"), join(root, ".omp/skills/verify-app"));
  put(join(root, ".git/info/exclude"), ".omp/skills/\n");

  const applied = Bun.spawnSync([process.execPath, SCRIPT, "apply"], { cwd: root, env: nativeEnv, stdout: "pipe", stderr: "pipe" });
  expect(JSON.parse(applied.stdout.toString()).name_conflicts).toEqual([{ root, name: "late", path: join(root, ".omp/skills/other") }]);
  const omp = (...args: string[]) => {
    const p = Bun.spawnSync([OMP!, ...args], { cwd: root, env: nativeEnv, stdout: "pipe", stderr: "pipe" });
    expect({ args, code: p.exitCode, stderr: p.exitCode ? p.stderr.toString() : "" }).toEqual({ args, code: 0, stderr: "" });
    return p.stdout.toString();
  };
  const listed: [string, string][] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") {
      const entry = value as Record<string, unknown>;
      if (typeof entry.name === "string" && typeof entry.description === "string" && / from storage$| named late$/.test(entry.description)) listed.push([entry.name, entry.description]);
      Object.values(entry).forEach(walk);
    }
  };
  walk(JSON.parse(omp("skill", "list", "--json")));
  expect(listed.sort()).toEqual([
    ["late", "Shared late from storage"],
    ["native/late", "Local other named late"],
    ["verify-app", "Shared verify-app from storage"],
  ]);
  expect(omp("read", "skill://late")).toContain("Shared late from storage");
  expect(git(root, "status", "--porcelain")).toBe("");
}, 60_000);
