import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const reader = resolve(Bun.argv[2] ?? import.meta.dir);
const require = createRequire(join(reader, "package.json"));
const pkg = require.resolve("nuxt/package.json");
const cli = join(dirname(pkg), JSON.parse(readFileSync(pkg, "utf8")).bin.nuxt);
const shell = mkdtempSync(join(tmpdir(), "vstack-flow-shell-"));
const publicDir = join(reader, ".output/public");
try {
  for (const command of ["generate", "build"]) {
    const child = Bun.spawn([process.execPath, cli, command, reader], {
      env: { ...process.env, FLOW_READER_SHELL: command === "generate" ? "1" : "0" },
      stdout: "inherit", stderr: "inherit",
    });
    if (await child.exited !== 0) throw new Error(`Nuxt ${command} exited ${child.exitCode}`);
    if (command === "generate") {
      cpSync(join(publicDir, "index.html"), join(shell, "index.html"));
      cpSync(join(publicDir, "_flow-reader"), join(shell, "_flow-reader"), { recursive: true });
    }
  }
  cpSync(join(shell, "index.html"), join(publicDir, "index.html"));
  cpSync(join(shell, "_flow-reader"), join(publicDir, "_flow-reader"), { recursive: true, force: false });
} finally {
  rmSync(shell, { recursive: true, force: true });
}
const built = await Bun.build({
  entrypoints: [join(reader, ".output/server/index.mjs")],
  outdir: join(reader, ".output/server"), naming: "flow.mjs", target: "bun", packages: "bundle",
  plugins: [{
    name: "nuxt-server-file-urls",
    setup(build) {
      build.onResolve({ filter: /^file:/ }, args => ({ path: fileURLToPath(args.path) }));
    },
  }],
});
if (!built.success) throw new AggregateError(built.logs, "could not bundle the Flow Nitro server");
