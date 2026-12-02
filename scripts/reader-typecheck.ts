import { basename, dirname, join } from "node:path";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { copyTree } from "../tests/support/copy-tree.ts";

const root = dirname(import.meta.dir);
const ignored = new Set([".nuxt", ".output", ".data", "dist", "node_modules"]);
const temporary = mkdtempSync(join(tmpdir(), "vstack-reader-types-"));
try {
  const reader = join(temporary, "reader");
  const env = { ...process.env, FLOW_READER_SOURCE_ROOT: root, FLOW_READER_SHELL: "0" };
  copyTree(join(root, "reader"), reader, { filter: source => !ignored.has(basename(source)) });
  symlinkSync(join(root, "node_modules"), join(reader, "node_modules"), "dir");
  for (const args of [["nuxt", "prepare", reader], ["vue-tsc", "--build", join(reader, "tsconfig.json"), "--noEmit"]]) {
    const child = Bun.spawn([process.execPath, "--bun", ...args], { cwd: root, env, stdout: "inherit", stderr: "inherit" });
    if ((process.exitCode = await child.exited) !== 0) break;
  }
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
