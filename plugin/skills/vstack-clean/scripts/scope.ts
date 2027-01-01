import type { Run } from "./record.ts";

/** They decide which checkouts, sessions, and ovnfs daemon a scan sees, and how Git reaches a remote. Tern can hold other values, or none. */
const SCOPE = ["OMP_WORKTREE_DIR", "PI_CODING_AGENT_DIR", "PI_CONFIG_DIR", "PI_PROFILE", "OMP_PROFILE", "OVNFS_STATE", "OVNFS_MOUNT", "TMPDIR",
  "GIT_CONFIG_GLOBAL", "XDG_CONFIG_HOME", "GIT_SSH", "GIT_SSH_COMMAND", "SSH_AUTH_SOCK"];

export const currentScope = (): Run["scope"] =>
  Object.fromEntries(SCOPE.flatMap(name => process.env[name] === undefined ? [] : [[name, process.env[name]]]));

/** The environment of the scan. A variable that the scan did not have is removed. */
export function conditions(run: Run): Record<string, string | undefined> {
  const env = { ...process.env };
  for (const name of SCOPE) delete env[name];
  return { ...env, ...run.scope, HOME: run.home, PATH: run.path, PI_SESSION_ID: run.session };
}
