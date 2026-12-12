// Low-level checks shared by the Private MCP and Private skill discovery helpers. Each caller keeps its own messages.

import { lstatSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

export function fail(message: string): never { throw new Error(message); }

export function git(root: string, ...args: string[]) {
  const p = Bun.spawnSync(["git", ...args], { cwd: root, stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_LITERAL_PATHSPECS: "1" } });
  if (p.exitCode !== 0) fail(`Git failed while checking repository metadata (${args[0]}).`);
  return p.stdout.toString().trim();
}

export function shell(value: string) { return "'" + value.replaceAll("'", "'\\''") + "'"; }

export function creatorGit() {
  const executable = Bun.which("git");
  if (!executable) fail("Git is absent from the creator's PATH. Select Git 2.54 or later and rerun Private MCP setup.");
  const version = Bun.spawnSync([executable, "--version"], { stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();
  const match = /^git version (\d+)\.(\d+)(?:\.|$)/.exec(version);
  let supported = !!match && (+match[1]! > 2 || (+match[1]! === 2 && +match[2]! >= 54));
  if (supported) {
    const dir = mkdtempSync(join(tmpdir(), "vstack-git-hook-probe-"));
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
    Object.assign(env, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });
    try {
      const init = Bun.spawnSync([executable, "init", "-q", dir], { env, stdout: "pipe", stderr: "pipe" });
      const probe = Bun.spawnSync([executable, "-c", "hook.vstack-capability.event=post-checkout", "-c", "hook.vstack-capability.command=printf vstack-config-hook-supported", "hook", "run", "--ignore-missing", "post-checkout", "--", "0".repeat(40), "0".repeat(40), "1"], { cwd: dir, env, stdout: "pipe", stderr: "pipe" });
      supported = init.exitCode === 0 && probe.exitCode === 0 && probe.stderr.toString() === "vstack-config-hook-supported";
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  return { executable, version, supported, remedy: supported ? null : "Select configuration-hook-capable Git 2.54 or later in the worktree creator's PATH, then rerun setup. Machine-wide Git selection was not changed." };
}

/** Refuses a symlink or non-directory at `path`; a missing path passes. */
export function requireRegularDirectory(path: string, message: string) {
  try {
    const st = lstatSync(path);
    if (!st.isDirectory() || st.isSymbolicLink()) fail(message);
  } catch (error: any) { if (error.code !== "ENOENT") throw error; }
}

export function isSymlink(path: string) {
  try { return lstatSync(path).isSymbolicLink(); } catch (error: any) { if (error.code === "ENOENT") return false; throw error; }
}

/** Whether the checkout-relative `path` is in the index or at HEAD. */
export function isTracked(root: string, path: string, headFailure: string) {
  if (git(root, "ls-files", "--", path)) return true;
  const head = Bun.spawnSync(["git", "rev-parse", "--verify", "--quiet", "HEAD"], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (head.exitCode === 1) return false;
  if (head.exitCode !== 0) fail(headFailure);
  return !!git(root, "ls-tree", "--name-only", "HEAD", "--", path);
}

/** Whether the checkout's effective ignore rules, the branch's included, exclude the checkout-relative `path`. */
export function isExcluded(root: string, path: string) {
  return Bun.spawnSync(["git", "check-ignore", "--no-index", "--quiet", "--", path], {
    cwd: root, env: { ...process.env, GIT_LITERAL_PATHSPECS: "0" }, stdout: "pipe", stderr: "pipe",
  }).exitCode === 0;
}

/** The sorted `--null` config entries under one named hook, in every scope or only the repository-local one. */
export function namedHookSettings(root: string, hook: string, local: boolean, failure: string) {
  const pattern = "^" + hook.replaceAll(".", "\\.") + "\\.";
  const result = Bun.spawnSync(["git", "config", ...(local ? ["--local"] : []), "--null", "--get-regexp", pattern], { cwd: root, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0 && result.exitCode !== 1) fail(failure);
  return result.stdout.toString().split("\0").filter(Boolean).sort();
}
