import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { copyTree } from "./copy-tree.ts";

// Pinned supervisors use Bun's recursive cpSync, which can fail when the fixture package is on ovnfs.
export function installFlowRuntimePackage(plugin: string): void {
  const pele = realpathSync(dirname(Bun.resolveSync("pele/package.json", import.meta.dir)));
  copyTree(pele, join(plugin, "node_modules", "pele"));
}
