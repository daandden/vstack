import { homedir } from "node:os";
import { isAbsolute } from "node:path";

export function resolveOvnfs(configured?: string | null, cwd = process.cwd()): string {
  if (configured === undefined) {
    const omp = Bun.which("omp");
    if (omp) {
      const result = Bun.spawnSync([omp, "config", "get", "ovnfs.path"], { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 15_000 });
      if (result.exitCode !== 0) throw new Error(`Cannot read omp ovnfs.path: ${result.stderr.toString().trim() || result.exitCode}`);
      configured = result.stdout.toString().trim().replace(/^"|"$/g, "");
    }
  }
  const path = configured?.trim() && configured !== "(not set)" ? configured.replace(/^~(?=\/)/, homedir()) : "ovnfs";
  const binary = Bun.which(path, { cwd });
  if (!binary) throw new Error(`ovnfs is not executable at ${path}. Run /skill:setup-vstack to install and configure it.`);
  return binary;
}

interface CheckoutIdentity {
  name: string;
  path: string;
  created?: string;
}

interface ListedCheckout extends CheckoutIdentity {
  source: string;
}

function readJson(binary: string, command: "ls" | "status" | "version", cwd?: string): unknown {
  const result = Bun.spawnSync([binary, "--json", command], { cwd, stdout: "pipe", stderr: "pipe", timeout: 15_000 });
  if ("error" in result && result.error) throw result.error;
  if (result.exitCode !== 0) throw new Error(result.stderr.toString().trim() || `exit ${result.exitCode}`);
  return JSON.parse(result.stdout.toString());
}

function nonemptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export async function newOvnfsCheckout(binary: string, source: string, name: string, onCreated: () => void, rule?: string) {
  const args = [binary, "--json", "new", source, "--name", name];
  if (rule !== undefined) args.push("--rule", rule);
  const child = Bun.spawn(args, {
    cwd: source, stdin: "ignore", stdout: "pipe", stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) return { ok: false as const, code, detail: stderr.trim() || stdout.trim() };
  onCreated();
  const checkout = JSON.parse(stdout)?.checkout;
  if (checkout?.name !== name || typeof checkout.path !== "string" || !isAbsolute(checkout.path)) {
    throw new Error(`Invalid ovnfs new reply: ${stdout}`);
  }
  const identity: CheckoutIdentity = { name, path: checkout.path, created: nonemptyString(checkout.created) };
  return { ok: true as const, checkout: identity };
}

export function listOvnfsCheckouts(binary: string, cwd?: string): ListedCheckout[] {
  const value = readJson(binary, "ls", cwd) as { checkouts?: Partial<ListedCheckout>[] } | null;
  if (!Array.isArray(value?.checkouts)) throw new Error("invalid ovnfs listing");
  const names = new Set<string>();
  return value.checkouts.map((entry) => {
    if (!entry || typeof entry.name !== "string" || !entry.name ||
        typeof entry.path !== "string" || !isAbsolute(entry.path) ||
        typeof entry.source !== "string" || !isAbsolute(entry.source)) throw new Error("invalid ovnfs listing");
    if (names.has(entry.name)) throw new Error("duplicate ovnfs checkout names");
    names.add(entry.name);
    return { name: entry.name, path: entry.path, source: entry.source, created: nonemptyString(entry.created) };
  });
}

export function readOvnfsStatus(binary: string, cwd?: string) {
  const value = readJson(binary, "status", cwd) as { mount?: unknown; state?: unknown; build_version?: unknown } | null;
  const mount = nonemptyString(value?.mount);
  return {
    mount: mount && isAbsolute(mount) ? mount : undefined,
    state: nonemptyString(value?.state),
    buildVersion: nonemptyString(value?.build_version),
  };
}

export function readOvnfsVersion(binary: string, cwd?: string): string {
  const value = readJson(binary, "version", cwd) as { version?: unknown } | null;
  const version = nonemptyString(value?.version);
  if (!version) throw new Error("invalid ovnfs version reply");
  return version;
}

export function checkOvnfsBuild(binary: string, cwd?: string): { detail: string; remedy: string } | undefined {
  let daemonBuild: string | undefined;
  try {
    daemonBuild = readOvnfsStatus(binary, cwd).buildVersion;
  } catch (error) {
    return {
      detail: `Cannot read the ovnfs daemon status: ${(error as Error).message}`,
      remedy: "check that the ovnfs daemon is running, then run /skill:setup-vstack again",
    };
  }
  const remedy = "check the ovnfs installation, then run /skill:setup-vstack again";
  if (!daemonBuild) return { detail: "The ovnfs daemon status did not report a build version", remedy };

  let cliBuild: string;
  try {
    cliBuild = readOvnfsVersion(binary, cwd);
  } catch (error) {
    return { detail: `Cannot read the ovnfs CLI build: ${(error as Error).message}`, remedy };
  }
  if (cliBuild !== daemonBuild) {
    return {
      detail: `The ovnfs CLI build ${cliBuild} differs from the daemon build ${daemonBuild}`,
      remedy: `run ${binary} restart`,
    };
  }
}

function remove(binary: string, name: string, flags: string[], cwd?: string) {
  return Bun.spawnSync([binary, "--json", "rm", ...flags, name], { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
}

export function removeOvnfsCheckout(binary: string, name: string, cwd?: string) {
  const result = remove(binary, name, [], cwd);
  if (result.exitCode !== 0) throw new Error(`${binary} failed (${result.exitCode}): ${result.stderr.toString().trim() || result.stdout.toString().trim()}`);
}

export function removeOvnfsCheckoutForCleanup(binary: string, name: string) {
  const result = remove(binary, name, ["--force", "--sticky-snapshots"]);
  if (result.exitCode !== 0) throw new Error(result.stderr.toString().trim() || result.stdout.toString().trim() || `ovnfs rm exit ${result.exitCode}`);
}

/** From v0.4.0, ovnfs gives a source repository one remote `ovnfs/NAME` per live checkout of it. */
export function isOvnfsRemote(name: string): boolean {
  return name.startsWith("ovnfs/");
}
