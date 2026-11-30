import { dirname, join } from "node:path";
import { copyFixture } from "./copy-fixture.ts";

export function installFlowRuntimePackage(plugin: string): void {
  // Both the current and pinned supervisors stage their package with an unfiltered directory copy.
  const pele = dirname(Bun.resolveSync("pele/package.json", import.meta.dir));
  copyFixture(pele, join(plugin, "node_modules", "pele"));
}
