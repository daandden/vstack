import type { Subprocess } from "bun";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { writeExecutable } from "./executable.ts";

type LeaseLocation = ({ home: string } | { ownersDir: string }) & { sessionFile?: string };

export const FAKE_OMP = join(import.meta.dir, "fake-omp-worktree.ts");

export const leaseDir = (home: string) => resolve(home, ".omp", "fake-leases");

export function installFakeOmp(bin: string) {
  mkdirSync(bin, { recursive: true });
  writeExecutable(join(bin, "omp"), "sh", `exec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE_OMP)} "$@"`);
}

/** The real scan covers every session of the user who runs the fixture, so keep only the session files under `dir`. */
export function installFixtureLsof(bin: string, dir: string) {
  const lsof = Bun.which("lsof");
  if (lsof) writeExecutable(join(bin, "lsof"), "sh", `"${lsof}" "$@" | "${Bun.which("awk")}" -v dir="n${dir}/" '!/^n.*\\.jsonl$/ || index($0, dir) == 1'`);
}

export async function holdSessionLease(id: string, location: LeaseLocation) {
  const lease = join("home" in location ? leaseDir(location.home) : location.ownersDir, encodeURIComponent(id));
  mkdirSync(dirname(lease), { recursive: true });
  const child = Bun.spawn(["python3", "-c", `import sys,time
kept=[open(p) for p in sys.argv[1:]]
print('ready',flush=True)
time.sleep(3600)`, ...(location.sessionFile ? [location.sessionFile] : [])], { stdout: "pipe", stderr: "inherit" });
  const reader = child.stdout.getReader();
  try {
    const { value } = await reader.read();
    if (new TextDecoder().decode(value).trim() !== "ready") throw new Error(`lease holder did not start for ${id}`);
    writeFileSync(lease, String(child.pid));
    return child;
  } catch (error) {
    await stopSessionLeaseHolders([child]);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function stopSessionLeaseHolders(holders: readonly Subprocess[]) {
  for (const holder of holders) holder.kill();
  await Promise.all(holders.map((holder) => holder.exited));
}
