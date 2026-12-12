//   bun private-skills.ts plan     JSON report: whether each checkout's untracked .omp/config.yml lets omp discover
//                                  <git common dir>/vstack/skills, the conflicts that keep a checkout unconfigured, and
//                                  the named checkout hook that configures future worktrees
//   bun private-skills.ts apply    configure every compatible checkout, install the hook, and print the same report
//   bun private-skills.ts hook --common <dir> <old> <new> <flag>
//                                  post-checkout hook body: configure one new linked worktree
//
// Private mode only. Exit codes: 0 complete; 1 incomplete, report printed; 2 usage error or refused inspection.

import { closeSync, constants, existsSync, fstatSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { creatorGit, fail, git, isExcluded, isSymlink, isTracked, namedHookSettings, requireRegularDirectory, shell } from "./private-guards.ts";

const SETTINGS = ".omp/config.yml";
const EXCLUSION = "/.omp/config.yml";
const SKILL_ROOTS = [".omp/skills", ".claude/skills", ".agents/skills"];
const HOOK = "hook.vstack-private-skills";

type Status = "configured" | "create" | "add" | "created" | "added" | "conflict" | "unavailable";
type Checkout = { root: string; status: Status; detail?: string };

function paths(cwd = process.cwd()) {
  const root = realpathSync(git(cwd, "rev-parse", "--show-toplevel"));
  const common = realpathSync(git(root, "rev-parse", "--path-format=absolute", "--git-common-dir"));
  if (!existsSync(join(common, "vstack/config"))) fail("Private mode is required. Standard mode project settings are unchanged.");
  const main = git(root, "worktree", "list", "--porcelain", "-z").split("\0")[0]!.slice("worktree ".length);
  return { root, main, ...metadata(common) };
}
function metadata(common: string) { return { common, shared: join(common, "vstack/skills"), exclude: join(common, "info/exclude") }; }
type Metadata = ReturnType<typeof metadata>;
/** Refuses linked or replaced repository metadata, as Private MCP setup does, before anything is written. */
function localMetadata(m: Metadata) {
  for (const directory of [join(m.common, "vstack"), m.shared, dirname(m.exclude)]) {
    requireRegularDirectory(directory, `Private skill discovery metadata is not a regular directory: ${directory}. Nothing was written. Replace it with a directory, then rerun setup.`);
  }
  if (isSymlink(m.exclude) || (existsSync(m.exclude) && !lstatSync(m.exclude).isFile())) {
    fail(`Private skill discovery exclusion path ${m.exclude} is a symlink or not a regular file. Nothing was written. Settle repository-local exclusions first.`);
  }
}
function worktrees(main: string) {
  const list: { root: string; available: boolean }[] = [];
  let current: { root: string; available: boolean; bare: boolean } | null = null;
  for (const line of [...git(main, "worktree", "list", "--porcelain", "-z").split("\0"), ""]) {
    if (line.startsWith("worktree ")) current = { root: line.slice(9), available: true, bare: false };
    else if (line === "bare" && current) current.bare = true;
    else if (line.startsWith("prunable") && current) current.available = false;
    else if (line === "" && current) {
      if (!current.bare) list.push({ root: existsSync(current.root) ? realpathSync(current.root) : current.root, available: current.available && existsSync(current.root) });
      current = null;
    }
  }
  return list;
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function parse(text: string): unknown { return Bun.YAML.parse(text); }
function block(shared: string) { return `skills:\n  customDirectories:\n    - ${JSON.stringify(shared)}\n`; }
function sameDirectory(root: string, entry: unknown, shared: string) {
  if (typeof entry !== "string") return false;
  const path = resolve(root, entry.startsWith("~/") ? join(process.env.HOME ?? "~", entry.slice(2)) : entry);
  if (path === shared) return true;
  try { return realpathSync(path) === realpathSync(shared); } catch { return false; }
}

/** omp replaces a user-level skills.customDirectories with the project one, so a non-empty user list would vanish. */
function userSettings(shared: string) {
  const omp = Bun.which("omp");
  const probe = omp ? Bun.spawnSync([omp, "config", "path"], { stdout: "pipe", stderr: "pipe" }) : null;
  if (!probe || probe.exitCode !== 0) {
    return { status: "unknown" as const, detail: "omp config path did not report the user configuration directory, so setup cannot confirm that a project skills.customDirectories leaves user-level skill directories visible. No project settings were written." };
  }
  const directory = probe.stdout.toString().trim();
  for (const name of ["config.yml", "config.yaml"]) {
    const file = join(directory, name);
    if (!existsSync(file)) continue;
    let value: unknown;
    try { value = parse(readFileSync(file, "utf8")); } catch {
      return { status: "unknown" as const, detail: `Cannot parse ${file}. No project settings were written.` };
    }
    const list = object(value) && object(value.skills) ? value.skills.customDirectories : undefined;
    if (Array.isArray(list) && list.some(entry => !sameDirectory(directory, entry, shared))) {
      return { status: "conflict" as const, detail: `skills.customDirectories in ${file} would be hidden in this repository by a project skills.customDirectories setting. Settle that user-level setting, then rerun setup. No project settings were written.` };
    }
  }
  return { status: "compatible" as const };
}

function tracked(root: string) { return isTracked(root, SETTINGS, "Cannot inspect HEAD while checking tracked project settings."); }
function excluded(root: string) { return isExcluded(root, SETTINGS); }
function hasExclusion(exclude: string) {
  return existsSync(exclude) && readFileSync(exclude, "utf8").split(/\r?\n/).includes(EXCLUSION);
}

type Inspection = Checkout & { bytes?: Buffer | null; next?: string };
/** Classify one checkout's project settings without writing. */
function inspectCheckout(root: string, shared: string): Inspection {
  const conflict = (detail: string): Inspection => ({ root, status: "conflict", detail });
  const omp = join(root, ".omp");
  try {
    if (!lstatSync(omp).isDirectory()) return conflict(`${omp} is not a regular directory. Project settings preserved.`);
  } catch (error: any) { if (error.code !== "ENOENT") throw error; }
  if (existsSync(join(root, ".omp/config.yaml"))) return conflict(`${join(root, ".omp/config.yaml")} also holds project settings. Move its settings into ${SETTINGS} or add the shared skill directory yourself, then rerun setup.`);
  if (tracked(root)) return conflict(`${join(root, SETTINGS)} is tracked. Setup changes only untracked project settings. Add the shared skill directory through the repository's own workflow or settle the tracked file, then rerun setup.`);
  const file = join(root, SETTINGS);
  let st;
  try { st = lstatSync(file); } catch (error: any) {
    if (error.code !== "ENOENT") throw error;
    return { root, status: "create", bytes: null, next: block(shared) };
  }
  if (!st.isFile()) return conflict(`${file} is not a regular file. Project settings preserved.`);
  const bytes = readFileSync(file); const text = bytes.toString("utf8");
  let value: unknown;
  try { value = parse(text); } catch { return conflict(`${file} is not valid YAML. Project settings preserved.`); }
  if (value !== null && value !== undefined && !object(value)) return conflict(`${file} is not a single YAML mapping. Project settings preserved.`);
  const current = (value ?? {}) as Record<string, unknown>;
  if (Object.hasOwn(current, "skills")) {
    const list = object(current.skills) ? current.skills.customDirectories : undefined;
    if (Array.isArray(list) && list.some(entry => sameDirectory(root, entry, shared))) return { root, status: "configured" };
    return conflict(`${file} already has skills settings. Add ${shared} to its skills.customDirectories yourself, then rerun setup. Project settings preserved.`);
  }
  const next = text + (text && !text.endsWith("\n") ? "\n" : "") + block(shared);
  let parsed: unknown;
  try { parsed = parse(next); } catch { parsed = undefined; }
  if (JSON.stringify(parsed) !== JSON.stringify({ ...current, skills: { customDirectories: [shared] } })) {
    return conflict(`${file} cannot take an appended skills block without changing its meaning. Add ${shared} to skills.customDirectories yourself, then rerun setup. Project settings preserved.`);
  }
  return { root, status: "add", bytes, next };
}

/** The name omp lists a skill folder under: its frontmatter name, else the folder name. Null without a readable SKILL.md. */
function skillName(folder: string) {
  let text: string;
  try { text = readFileSync(join(folder, "SKILL.md"), "utf8"); } catch { return null; }
  const front = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  let value: unknown = null;
  try { if (front) value = parse(front[1]!); } catch {}
  const name = object(value) ? value.name : undefined;
  return typeof name === "string" && name.trim() ? name.trim() : basename(folder);
}
function skillFolders(directory: string) {
  try { return readdirSync(directory).sort().map(entry => join(directory, entry)); } catch { return []; }
}
/** Local skills that omp lists under a shared skill's name but that resolve elsewhere; a Verify link to the shared copy is the same skill. */
function nameConflicts(roots: string[], shared: string) {
  const sharedNames = new Map<string, Set<string>>();
  for (const folder of skillFolders(shared)) {
    const name = skillName(folder);
    if (name !== null) sharedNames.set(name, (sharedNames.get(name) ?? new Set()).add(realpathSync(folder)));
  }
  const conflicts: { root: string; name: string; path: string }[] = [];
  for (const root of roots) for (const skills of SKILL_ROOTS) for (const path of skillFolders(join(root, skills))) {
    const name = skillName(path);
    if (name === null || !sharedNames.has(name)) continue;
    if (!sharedNames.get(name)!.has(realpathSync(path))) conflicts.push({ root, name, path });
  }
  return conflicts;
}

function hookCommand(common: string) {
  return `${shell(process.execPath)} ${shell(import.meta.path)} hook --common ${shell(common)}`;
}
function hookSettings(root: string, local: boolean) {
  return namedHookSettings(root, HOOK, local, "Cannot inspect Private skill discovery hook settings. Existing configuration preserved.");
}
/** The hook is owned only when every scope holds exactly this helper's command and event. */
function hookState(p: ReturnType<typeof paths>) {
  const expected = JSON.stringify([`${HOOK}.command\n${hookCommand(p.common)}`, `${HOOK}.event\npost-checkout`].sort());
  const all = hookSettings(p.main, false);
  if (!all.length) return { status: "missing" as const };
  if (JSON.stringify(all) === expected && JSON.stringify(hookSettings(p.main, true)) === expected) return { status: "installed" as const };
  const moved = all.length === 2 && all[1] === `${HOOK}.event\npost-checkout` && all[0]!.startsWith(`${HOOK}.command\n`) &&
    all[0]!.endsWith(`private-skills.ts' hook --common ${shell(p.common)}`);
  if (moved) {
    return { status: "conflict" as const, detail: `${HOOK} runs ${all[0]!.slice(HOOK.length + 9)}, not this helper's command ${hookCommand(p.common)}, as after vstack or Bun moved. Setup preserved it. Confirm that the old helper or Bun is obsolete, remove only that registration with git config --local --remove-section ${HOOK}, then rerun setup.` };
  }
  return { status: "conflict" as const, detail: `Another or changed ${HOOK} definition exists. Setup preserved it. Remove it or restore this helper's definition, then rerun setup.` };
}

function inspect() {
  const p = paths();
  localMetadata(p);
  const user = userSettings(p.shared);
  const checkouts = worktrees(p.main).map(w => w.available ? inspectCheckout(w.root, p.shared) : { root: w.root, status: "unavailable" as const, detail: "The worktree directory is missing. Prune or restore it, then rerun setup." });
  const names = nameConflicts(checkouts.filter(c => c.status !== "unavailable").map(c => c.root), p.shared);
  return { p, user, checkouts, names, git: creatorGit(), hook: hookState(p) };
}
type Inspected = ReturnType<typeof inspect>;
function report({ p, user, checkouts, names, git, hook }: Inspected) {
  const exclusion = hasExclusion(p.exclude);
  const listed = checkouts.map(({ bytes: _bytes, next: _next, ...checkout }) => {
    if (exclusion && checkout.status === "configured" && !excluded(checkout.root)) {
      return { ...checkout, status: "conflict" as const, detail: `${join(checkout.root, SETTINGS)} is not excluded from Git. Settle higher-priority ignore rules for it separately, then rerun setup.` };
    }
    return checkout;
  });
  const complete = user.status === "compatible" && exclusion && git.supported && hook.status === "installed" &&
    listed.every(c => c.status === "configured" || c.status === "created" || c.status === "added" || c.status === "unavailable");
  return { shared: p.shared, user_settings: user, exclusion, checkouts: listed, name_conflicts: names, git, hook, complete };
}

function plan() { return report(inspect()); }

type Settings = { kind: "missing" } | { kind: "file"; bytes: Buffer; dev: number; ino: number; mode: number } | { kind: "other" };
function settingsFile(file: string): Settings {
  let st;
  try { st = lstatSync(file); } catch (error: any) { if (error.code === "ENOENT") return { kind: "missing" }; throw error; }
  return st.isFile() ? { kind: "file", bytes: readFileSync(file), dev: st.dev, ino: st.ino, mode: st.mode & 0o777 } : { kind: "other" };
}
/** Writes the inspected settings only while the folder stays a real directory and the file still holds the inspected bytes. */
function writeSettings(checkout: Inspection) {
  const file = join(checkout.root, SETTINGS);
  const changed = { root: checkout.root, status: "conflict" as const, detail: `${file} or its folder changed during setup. Project settings preserved; rerun setup.` };
  try { mkdirSync(dirname(file)); } catch (error: any) { if (error.code !== "EEXIST") throw error; }
  const parent = lstatSync(dirname(file));
  if (!parent.isDirectory() || parent.isSymbolicLink()) return changed;
  const before = settingsFile(file);
  const expected = checkout.bytes ?? null;
  if (expected === null ? before.kind !== "missing" : before.kind !== "file" || !before.bytes.equals(expected)) return changed;
  const temp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    writeFileSync(temp, checkout.next!, { flag: "wx", mode: before.kind === "file" ? before.mode : 0o644 });
    if (before.kind === "missing") {
      try { linkSync(temp, file); } catch (error: any) { if (error.code === "EEXIST") return changed; throw error; }
    } else {
      const now = settingsFile(file);
      if (before.kind !== "file" || now.kind !== "file" || now.dev !== before.dev || now.ino !== before.ino || !now.bytes.equals(before.bytes)) return changed;
      renameSync(temp, file);
    }
  } finally { rmSync(temp, { force: true }); }
  return { root: checkout.root, status: checkout.status === "create" ? "created" as const : "added" as const };
}
/** Appends the exclusion line without following a link at info/exclude or rewriting the lines already there. */
function addExclusion(m: Metadata) {
  try { mkdirSync(dirname(m.exclude)); } catch (error: any) { if (error.code !== "EEXIST") throw error; }
  localMetadata(m);
  const previous = existsSync(m.exclude) ? readFileSync(m.exclude, "utf8") : "";
  const fd = openSync(m.exclude, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o644);
  try {
    if (!fstatSync(fd).isFile()) fail(`Private skill discovery exclusion path ${m.exclude} is not a regular file. Nothing was written.`);
    writeSync(fd, (previous && !previous.endsWith("\n") ? "\n" : "") + EXCLUSION + "\n");
  } finally { closeSync(fd); }
}

function apply() {
  const inspected = inspect();
  const { p, user, checkouts } = inspected;
  if (user.status !== "compatible") return report(inspected);
  localMetadata(p);
  const writable = checkouts.filter(c => c.status === "create" || c.status === "add" || c.status === "configured");
  if (writable.length && !hasExclusion(p.exclude)) addExclusion(p);
  try { mkdirSync(p.shared); } catch (error: any) { if (error.code !== "EEXIST") throw error; }
  localMetadata(p);
  const applied = checkouts.map(c => {
    if (c.status !== "create" && c.status !== "add") return c;
    if (!excluded(c.root)) {
      return { root: c.root, status: "conflict" as const, detail: `${join(c.root, SETTINGS)} would not be excluded from Git in this checkout. Settle higher-priority ignore rules for it separately, then rerun setup. Nothing was written there.` };
    }
    return writeSettings(c);
  });
  let hook = inspected.hook;
  if (inspected.git.supported && hook.status === "missing") {
    git(p.main, "config", "--local", "--replace-all", `${HOOK}.command`, hookCommand(p.common));
    git(p.main, "config", "--local", "--replace-all", `${HOOK}.event`, "post-checkout");
    hook = hookState(p);
  }
  return report({ ...inspected, checkouts: applied, hook });
}

/** Configure a new linked worktree of this repository; conflicts fail visibly and leave the checkout in place. */
function runHook(common: string, args: string[]) {
  if (args.length !== 3 || !/^0{40,64}$/.test(args[0]!) || args[2] !== "1") return;
  const root = realpathSync(git(process.cwd(), "rev-parse", "--show-toplevel"));
  if (realpathSync(git(root, "rev-parse", "--path-format=absolute", "--git-common-dir")) !== common) fail("Private skill discovery hook belongs to a different repository.");
  if (!existsSync(join(common, "vstack/config"))) return;
  if (dirname(realpathSync(git(root, "rev-parse", "--absolute-git-dir"))) !== join(common, "worktrees")) return;
  const m = metadata(common); const shared = m.shared;
  localMetadata(m);
  if (!hasExclusion(m.exclude)) fail(`Private skill discovery hook found no ${EXCLUSION} line in info/exclude. Rerun /skill:setup-vstack. ${join(root, SETTINGS)} was not written.`);
  const checkout = inspectCheckout(root, shared);
  if (checkout.status === "conflict") fail(`Private skill discovery hook conflict: ${checkout.detail} The new worktree already exists.`);
  if (!excluded(root)) fail(`Private skill discovery hook refused ${join(root, SETTINGS)}: this branch's ignore rules keep it visible to Git. ${checkout.status === "configured" ? "The existing file was left unchanged" : "Nothing was written"}; settle those rules, then rerun setup.`);
  if (checkout.status === "create" || checkout.status === "add") {
    const written = writeSettings(checkout);
    if (written.status === "conflict") fail(`Private skill discovery hook conflict: ${written.detail}`);
  }
  for (const c of nameConflicts([root], shared)) {
    console.error(`Private skill discovery: local skill ${c.path} has the name ${c.name} of a shared skill. omp lists both; rename one to tell them apart.`);
  }
}

export function privateSkillsState() {
  try {
    const result = plan();
    const pending = !result.complete;
    return { pending, shared: result.shared, diagnostic: pending ? "Run Private skill discovery setup before declaring setup complete." : null, name_conflicts: result.name_conflicts };
  } catch (error) {
    return { pending: true, diagnostic: error instanceof Error ? error.message : "Private skill discovery inspection failed." };
  }
}

if (import.meta.main) {
  try {
    const [command, ...rest] = process.argv.slice(2);
    if (command === "hook" && rest[0] === "--common" && rest[1]) runHook(rest[1], rest.slice(2));
    else {
      let result;
      if (command === "plan" && !rest.length) result = plan();
      else if (command === "apply" && !rest.length) result = apply();
      else fail("Usage: private-skills.ts plan | apply");
      console.log(JSON.stringify(result, null, 2));
      if (!result.complete) process.exitCode = 1;
    }
  } catch (error) { console.error(error instanceof Error ? error.message : "Private skill discovery setup failed."); process.exitCode = 2; }
}
