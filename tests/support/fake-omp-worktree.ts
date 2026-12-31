// Stands in for `omp session lease --json` and `omp worktree list --json` at the omp CLI boundary. A lease is held while
// the process that `holdSessionLease` recorded for it runs; $FAKE_OMP_LEASES names their dir, else the one under $HOME.
// $FAKE_OMP_UNCHECKED names ids (comma-separated) that omp cannot check. The worktree listing holds every dir directly under
// $OMP_WORKTREE_DIR, except the names in $FAKE_OMP_HIDE (comma-separated). $FAKE_OMP_FAIL makes it fail.
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { leaseDir } from "./session-lease-holder.ts";

const args = process.argv.slice(2);
if (args.slice(0, 4).join(" ") === "session lease --json --") {
  if (process.env.FAKE_OMP_LEASE_FAIL) {
    console.error("lease state unreadable");
    process.exit(1);
  }
  const leases = process.env.FAKE_OMP_LEASES ?? leaseDir(process.env.HOME!);
  const unchecked = (process.env.FAKE_OMP_UNCHECKED ?? "").split(",").filter(Boolean);
  const held = args.slice(4).filter((id) => {
    try {
      process.kill(Number(readFileSync(join(leases, encodeURIComponent(id)), "utf8")), 0);
      return true;
    } catch {
      return false;
    }
  });
  console.log(JSON.stringify({ held, unknown: args.slice(4).filter((id) => unchecked.includes(id)) }));
  process.exit(0);
}
if (args.join(" ") === "config get ovnfs.path") {
  console.log(process.env.FAKE_OVNFS_PATH ?? "(not set)");
  process.exit(0);
}
if (args.join(" ") === "config get worktree.base" && process.env.FAKE_OMP_BASE !== undefined) {
  console.log(process.env.FAKE_OMP_BASE);
  process.exit(0);
}
if (args.join(" ") === "--version") {
  console.log(process.env.FAKE_OMP_VERSION ?? "omp/19.5.1");
  process.exit(0);
}
if (args.join(" ") !== "worktree list --json" || process.env.FAKE_OMP_FAIL) {
  console.error(`fake omp cannot run: ${args.join(" ")}`);
  process.exit(1);
}
if (process.env.FAKE_OMP_LISTING !== undefined) {
  console.log(process.env.FAKE_OMP_LISTING);
  process.exit(0);
}
const base = process.env.OMP_WORKTREE_DIR!;
const hidden = new Set((process.env.FAKE_OMP_HIDE ?? "").split(",").filter(Boolean));
let names: string[] = [];
try {
  names = readdirSync(base);
} catch {
  // omp lists nothing for a base that does not exist.
}
const entries = names.filter((n) => !hidden.has(n) && lstatSync(join(base, n)).isDirectory()).map((n) => ({
  path: join(base, n),
  kind: "pr-checkout",
  ...(existsSync(join(base, n, ".git")) && process.env.FAKE_OMP_PARENT ? { parentRepo: process.env.FAKE_OMP_PARENT } : {}),
}));
console.log(JSON.stringify(entries));
