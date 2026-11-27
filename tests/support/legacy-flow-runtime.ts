import { unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { copyFixture } from "./copy-fixture.ts";

export function seedLegacyRuntimePackages(plugin: string): void {
  const modules = join(plugin, "node_modules");
  unlinkSync(modules);
  // The pinned supervisor still uses Bun's old directory copy path. Keep its real dependency beside it.
  const pele = dirname(Bun.resolveSync("pele/package.json", import.meta.dir));
  copyFixture(pele, join(modules, "pele"));
}
