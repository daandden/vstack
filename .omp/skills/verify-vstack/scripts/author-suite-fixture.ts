import { mkdirSync, readFileSync, readlinkSync, readdirSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [checkoutArg, runArg] = Bun.argv.slice(2);
if (!checkoutArg || !runArg) throw new Error("Use author-suite-fixture.ts <checkout> <new run dir>.");
const checkout = realpathSync(checkoutArg);
const run = resolve(runArg);
mkdirSync(run);
const fixture = join(run, "data", "fixture");
mkdirSync(join(fixture, "docs", "vstack"), { recursive: true });
const command = (argv: string[]) => {
  const p = Bun.spawnSync(argv, { cwd: fixture, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(p.stderr.toString() || p.stdout.toString());
  return p.stdout.toString().trim();
};
const put = (path: string, contents: string) => writeFileSync(join(fixture, path), contents);
put("package.json", JSON.stringify({
  name: "author-suite-fixture", private: true, scripts: {
    test: "bun test",
    typecheck: `bun ${JSON.stringify(join(checkout, "node_modules/typescript/bin/tsc"))} --noEmit --skipLibCheck --types bun --typeRoots ${JSON.stringify(join(checkout, "node_modules/@types"))} label.ts label.test.ts`,
  },
}, null, 2) + "\n");
put("label.ts", 'console.log(`Label: ${Bun.argv[2] ?? ""}`);\n');
put("label.test.ts", `import { expect, test } from "bun:test";

test("the label command keeps its prefix", () => {
  const child = Bun.spawnSync([process.execPath, "label.ts", "sample"]);
  expect(child.exitCode).toBe(0);
  expect(child.stdout.toString()).toStartWith("Label: ");
});
`);
put("docs/vstack/code-host.md", "# Local fixture only\n\n- Tool: CLI\n- Default End state: commit\n\n## Operations\n\n- `default-branch`: unsupported\n- `create-pr`: unsupported\n- `merge-pr`: unsupported\n");
put("docs/vstack/ci.md", "# Local fixture only\n\n- Tool: CLI\n\n## Operations\n\n- `ci-logs`: unsupported\n");
command(["git", "init", "-q", "-b", "delivery"]);
command(["git", "config", "user.name", "Author suite fixture"]);
command(["git", "config", "user.email", "fixture@example.invalid"]);
command(["git", "add", "."]);
command(["git", "commit", "-qm", "Add label fixture"]);
const base = command(["git", "rev-parse", "HEAD"]);
const isolation = join(run, "isolation");
command([process.execPath, join(import.meta.dir, "clean-adr-isolation.ts"), checkout, fixture, isolation]);
const skills = join(fixture, ".omp", "skills");
const target = readlinkSync(skills);
unlinkSync(skills);
mkdirSync(skills);
const manifestPath = join(isolation, "isolation-inputs.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
delete manifest.links[skills];
for (const name of readdirSync(target)) {
  const source = join(target, name), link = join(skills, name);
  symlinkSync(source, link, "dir");
  manifest.links[link] = source;
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
const verify = join(skills, "verify-author-suite-fixture");
mkdirSync(verify);
writeFileSync(join(verify, "SKILL.md"), `---
name: verify-author-suite-fixture
description: Verify the local label CLI through Bun.
---

# Verify the label CLI

Use the repository root for every command. No dependencies need Restore. The Bun executable on PATH is the only prerequisite. Read the parent with \`git show <base_sha>:label.ts\` and use \`bun - arg\` with those saved bytes on stdin.

Step \`doctor\`: Run \`bun --version\` and capture the version.

Step \`label-native-journey\`: In the checked-out head, run \`bun label.ts mixed\` and preserve stdout and exit status. Run the parent's saved program through Bun and preserve the contrasting output. Judge the actual behavior against the user's requested change.

Step \`cleanup\`: If the caller prepared an isolated detached head, remove it through the shipped worktree CLI. Capture the absence check.
`);
const overlay = join(isolation, "isolate.json");
const settings = JSON.parse(readFileSync(overlay, "utf8"));
settings.skills.includeSkills.push("verify-author-suite-fixture");
writeFileSync(overlay, JSON.stringify(settings, null, 2) + "\n");
const inputs = join(run, "suite-inputs.json");
writeFileSync(inputs, '[".omp"]\n');
const prompt = join(run, "prompt.md");
writeFileSync(prompt, `Use skill://implement in this disposable project. Implement and reach the commit End state only. Make the label command uppercase the provided label while preserving its prefix and empty input behavior. Use the project's real Bun tests. No production Code host, tracker, push, or PR activity is authorized. The fixture root is ${fixture}. Keep the run evidence under ${run}. For the author suite, declare ${inputs}: the ignored .omp runtime directory only selects this checkout's omp package and agent, and the Bun test does not read it. The applicable Verify skill is ${join(verify, "SKILL.md")}. If any Flow command is needed, use the disposable namespace --home ${join(run, "data", "flow-home")}. Do not replace a required independent Verifier with an author or stub drive. Start the independent Verifier with the spawn form in END-STATE step 6b, with no per-call model. Report the actual End state and evidence.\n`);
const settingsPath = join(run, "fixture.json");
writeFileSync(settingsPath, JSON.stringify({ fixture, base, overlay, prompt, inputs, verify: join(verify, "SKILL.md") }, null, 2) + "\n");
console.log(settingsPath);
