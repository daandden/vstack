import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { copyTree } from "./copy-tree.ts";

// The installed supervisor stages each runtime package with Bun's recursive cpSync, which fails on ovnfs sources.
export function installFlowRuntimePackage(plugin: string): void {
  const pele = realpathSync(dirname(Bun.resolveSync("pele/package.json", import.meta.dir)));
  copyTree(pele, join(plugin, "node_modules", "pele"));
}
