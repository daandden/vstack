import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

export function openPencilCLI() {
  const require = createRequire(import.meta.url);
  let packageFile: string;
  try {
    packageFile = require.resolve("@open-pencil/cli/package.json");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "MODULE_NOT_FOUND") throw error;
    const installed = Bun.which("openpencil");
    if (!installed) throw new Error("OpenPencil CLI 0.17.0 is required");
    packageFile = join(dirname(realpathSync(installed)), "../package.json");
  }
  const { name, version, bin } = require(packageFile);
  if (name !== "@open-pencil/cli" || version !== "0.17.0") throw new Error("OpenPencil CLI 0.17.0 is required");
  const executable = join(dirname(packageFile), bin.openpencil);
  const textModule = createRequire(executable).resolve("@open-pencil/core/text");
  // Use the same local-only font policy as `openpencil fonts` for inspection and export.
  const setup = `import { fontManager } from ${JSON.stringify(pathToFileURL(textModule).href)}; fontManager.setOnlineFontProviders({}); fontManager.setWebFontFetch(null);`;
  const command = ["node", "--import", `data:text/javascript,${encodeURIComponent(setup)}`, executable];
  return (args: string[]) => Bun.spawnSync([...command, ...args], { stderr: "pipe" });
}
