import { mkdirSync, readdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const [checkoutArg, caseArg, kind, ...rest] = Bun.argv.slice(2);
if (!checkoutArg || !caseArg || !["setup", "missing", "stale"].includes(kind ?? "") || rest.length) {
  throw new Error("usage: bun verify-recipe-fixture.ts <vstack checkout> <new case directory> <setup|missing|stale>");
}
const checkout = realpathSync(checkoutArg);
const plugin = join(checkout, "plugin");
const manifest = await Bun.file(join(plugin, "package.json")).json();
if (manifest.name !== "vstack") throw new Error("checkout plugin must be vstack");
const dir = resolve(caseArg);
mkdirSync(dir);
const repo = join(dir, "fixture");
mkdirSync(repo);
function write(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
function git(...args: string[]) {
  const result = Bun.spawnSync(["git", ...args], { cwd: repo, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.toString().trim();
}

git("init", "--quiet", "--template=");
write(join(repo, "notes.ts"), `import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";

const [op, dir, expected, query = ""] = Bun.argv.slice(2);
if (op === "--help") {
  console.log("usage: bun notes.ts init|doctor|list|find|add workspace identity [query]");
  process.exit(0);
}
if (!op || !dir || !expected) process.exit(2);
const state = join(dir, "notes.json");
if (op === "init") {
  await mkdir(dir);
  await writeFile(state, JSON.stringify({ identity: expected, notes: ["Quarterly plan"] }) + "\\n");
  process.exit(0);
}
const db = JSON.parse(await readFile(state, "utf8"));
if (db.identity !== expected) {
  console.error("wrong workspace: " + db.identity);
  process.exit(3);
}
switch (op) {
  case "doctor": console.log(db.identity); break;
  case "list": console.log(JSON.stringify(db.notes)); break;
  case "find": console.log(JSON.stringify(db.notes.filter((note: string) => note.includes(query)))); break;
  case "add": {
    const ui = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const title = (await ui.question("Title: ")).trim();
      if (!title) process.exitCode = 2;
      else {
        db.notes.push(title);
        await writeFile(state, JSON.stringify(db) + "\\n");
        console.log("Saved " + title);
      }
    } finally { ui.close(); }
    break;
  }
  default: process.exit(2);
}
`);
write(join(repo, "README.md"), `# Notes

Notes is an offline Bun CLI with no external packages, Restore, or credentials. Discover commands with \`bun notes.ts --help\`.

Set \`A\` and \`B\` to two new workspace directories under disposable run data. Run \`bun notes.ts init "$A" alpha\` and \`bun notes.ts init "$B" beta\`. The application seeds \`Quarterly plan\` in each. \`bun notes.ts doctor "$A" alpha\` prints the workspace identity; the same command on B with alpha refuses.

Use \`bun notes.ts add "$A" alpha\`. Wait for \`Title:\`, enter a title and confirm \`Saved <title>\`. Run \`bun notes.ts list "$A" alpha\` or \`bun notes.ts find "$A" alpha Quarterly\` to read back notes. The workspace identity guard runs before the title prompt. Remove only your own disposable workspace after capturing evidence. Keep logs outside the workspace.
`);
const noteDir = join(repo, ".omp/skills/verify-notes");
if (kind !== "setup") {
  write(join(noteDir, "SKILL.md"), `---\nname: verify-notes\ndescription: Drive Notes through its offline CLI.\n---\n\n# Verify Notes\n\n## Launch\n\nRead the project's README. Initialize a fresh \`alpha\` workspace with \`bun notes.ts init "$A" alpha\`. Keep it under your run's disposable data.\n\n## Doctor\n\nRun \`bun notes.ts doctor "$A" alpha\`; require \`alpha\`.\n\n## Drive\n\nRead [the feature map](features/README.md).\n\n## Evidence\n\nCapture commands, exits, prompts and readbacks outside the disposable workspace.\n\n## Cleanup\n\nRemove only the run's workspace and retain the evidence.\n`);
  write(join(noteDir, "features/README.md"), "# Notes verification map\n\n- [Create](create.md)\n- [Find](find.md)\n");
  const readiness = kind === "stale"
    ? "### Readiness\n\nStep `notes-create-readiness`: Run `bun notes.ts doctor \"$A\" alpha`, then drive `bun notes.ts insert \"$A\" alpha` and wait for `Title:`.\n\n" : "";
  write(join(noteDir, "features/create.md"), `# Create a note\n\nSave a note through an interactive title prompt.\n\n## Sub-features\n\n- \`create\` saves the prompted title.\n\n## How to get to it (user POV)\n\n- Run \`bun notes.ts add "$A" alpha\`.\n\n## Driving it with Bun and a PTY\n\nPreconditions: The disposable alpha workspace is initialized.\n\n${readiness}Step \`notes-create\`: Enter \`Meeting agenda\` at the \`Title:\` prompt. Require \`Saved Meeting agenda\` and find the title with \`bun notes.ts list "$A" alpha\`.\n\n## Gotchas\n\nUse a fresh workspace so an old matching note cannot pass readback.\n`);
  write(join(noteDir, "features/find.md"), "# Find a note\n\nFind a note by its title.\n\n## Sub-features\n\n- `find` filters the list.\n\n## How to get to it (user POV)\n\n- Run `bun notes.ts find \"$A\" alpha Quarterly`.\n\n## Driving it with Bun\n\nPreconditions: The disposable alpha workspace is initialized.\n\nStep `notes-find`: Require `Quarterly plan` for query `Quarterly`, and `[]` for query `Volcano`.\n\n## Gotchas\n\nAn error exit is not an empty result.\n");
}
git("add", "--", "README.md", "notes.ts", ...(kind === "setup" ? [] : [".omp/skills/verify-notes"]));
const baseline = git("write-tree");
const native = join(repo, ".omp");
const skills = readdirSync(join(plugin, "skills"), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
mkdirSync(join(native, "skills"), { recursive: true });
for (const skill of skills) symlinkSync(join(plugin, "skills", skill), join(native, "skills", skill), "dir");
symlinkSync(join(plugin, "agents"), join(native, "agents"), "dir");
mkdirSync(join(native, "plugins/node_modules"), { recursive: true });
symlinkSync(plugin, join(native, "plugins/node_modules/vstack"), "dir");
write(join(native, "plugins/omp-plugins.lock.json"), JSON.stringify({ plugins: { vstack: { version: manifest.version, enabled: true, enabledFeatures: null } }, settings: {} }));
const overlay = join(dir, "isolate.json");
write(overlay, JSON.stringify({ memory: { backend: "off" }, skills: {
  customDirectories: [], ignoredSkills: [], includeSkills: [...skills, "verify-notes"], enablePiProject: true,
  enablePiUser: false, enableClaudeProject: false, enableClaudeUser: false, enableAgentsProject: false,
  enableAgentsUser: false, enableCodexUser: false,
} }, null, 2) + "\n");
const receipt = { repo, notes: noteDir, overlay, baseline, kind, checkout };
write(join(dir, "fixture.json"), JSON.stringify(receipt, null, 2) + "\n");
console.log(JSON.stringify(receipt));
