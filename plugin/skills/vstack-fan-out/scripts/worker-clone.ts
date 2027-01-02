import { resolve } from "node:path";
import { locateWorkers } from "./checkout-locator.ts";

const [command, ...ids] = process.argv.slice(2);
if (command !== "status" || !ids.length || ids.some((id) => !id.trim() || id.startsWith("-"))) {
  console.error("usage: worker-clone.ts status <agent-id>...");
  process.exit(2);
}

try {
  const git = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], { stdout: "pipe", stderr: "pipe", timeout: 15_000 });
  if (git.exitCode !== 0) throw new Error(git.stderr.toString().trim() || `exit ${git.exitCode}`);
  console.log(JSON.stringify(locateWorkers(resolve(git.stdout.toString().trim()), ids), null, 2));
} catch (e) {
  console.error(String(e));
  process.exit(2);
}
