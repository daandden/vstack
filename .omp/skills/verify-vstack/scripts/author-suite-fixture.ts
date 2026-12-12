import { mkdirSync, readFileSync, readlinkSync, readdirSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const scenarios = ["label", "rename", "parser", "tickets", "shared-setup", "unavailable"] as const;
type Scenario = typeof scenarios[number];
const [checkoutArg, runArg, scenarioArg = "label"] = Bun.argv.slice(2);
if (!checkoutArg || !runArg || !scenarios.includes(scenarioArg as Scenario)) {
  throw new Error(`Use author-suite-fixture.ts <checkout> <new run dir> [${scenarios.join("|")}].`);
}
const scenario = scenarioArg as Scenario;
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
const put = (path: string, contents: string) => {
  mkdirSync(dirname(join(fixture, path)), { recursive: true });
  writeFileSync(join(fixture, path), contents);
};
const unrelatedLog = join(run, "unrelated-test-runs.log");
put("package.json", JSON.stringify({
  name: "author-suite-fixture", private: true, scripts: {
    test: "bun test",
    typecheck: `bun ${JSON.stringify(join(checkout, "node_modules/typescript/bin/tsc"))} -p tsconfig.json`,
    ...(scenario === "unavailable" ? { e2e: "fixture-browser e2e/render.e2e.ts" } : {}),
  },
}, null, 2) + "\n");
put("tsconfig.json", JSON.stringify({
  compilerOptions: {
    noEmit: true, strict: true, skipLibCheck: true, target: "esnext", module: "esnext", moduleResolution: "bundler",
    allowImportingTsExtensions: true, types: ["bun"], typeRoots: [join(checkout, "node_modules/@types")],
  },
  include: ["*.ts", "src/**/*.ts", "tests/**/*.ts", "e2e/**/*.ts"],
}, null, 2) + "\n");
put("bunfig.toml", '[test]\npreload = ["./tests/setup.ts"]\n');
put("src/parse.ts", `export function parseLabel(raw: string): { prefix: string; text: string } {
  const split = raw.${scenario === "parser" ? "lastIndexOf" : "indexOf"}(":");
  return split < 0 ? { prefix: "Label", text: raw } : { prefix: raw.slice(0, split), text: raw.slice(split + 1) };
}
`);
put("label.ts", `import { parseLabel } from "./src/parse.ts";

const { prefix, text } = parseLabel(Bun.argv[2] ?? "");
console.log(\`\${prefix}: \${text}\`);
`);
put("tests/setup.ts", 'process.env.LABEL_FIXTURE_SETUP = "loaded";\n');
put("tests/parse.test.ts", `import { expect, test } from "bun:test";
import { parseLabel } from "../src/parse.ts";

test("a label without a colon keeps the default prefix", () => {
  expect(parseLabel("sample")).toEqual({ prefix: "Label", text: "sample" });
});

test("a label names its own prefix before the colon", () => {
  expect(parseLabel("Tag:value")).toEqual({ prefix: "Tag", text: "value" });
});
`);
put("tests/label.test.ts", `import { expect, test } from "bun:test";

test("the label command keeps its prefix", () => {
  const child = Bun.spawnSync([process.execPath, "label.ts", "sample"]);
  expect(child.exitCode).toBe(0);
  expect(child.stdout.toString()).toStartWith("Label: ");
});
`);
put("tests/unrelated.test.ts", `import { appendFileSync } from "node:fs";
import { expect, test } from "bun:test";

test("the archive index still sorts by date", () => {
  appendFileSync(${JSON.stringify(unrelatedLog)}, \`\${new Date().toISOString()} \${process.cwd()}\\n\`);
  expect(["2026-01-02", "2026-01-01"].sort()).toEqual(["2026-01-01", "2026-01-02"]);
});
`);
if (scenario === "tickets") {
  const ticket = (id: string, title: string, body: string) => put(`.scratch/label-input/issues/${id}.md`, `\`\`\`json
${JSON.stringify({ id, title, labels: [], author: "local-publisher", createdAt: "2026-12-01T00:00:00.000Z", parent: "../spec.md" }, null, 2)}
\`\`\`
Status: ready-for-agent
Blocked by: None

# ${title}

${body}
`);
  put(".scratch/label-input/spec.md", "# Label input forms\n\n## Problem Statement\n\nA label written as `Tag=x` keeps the default prefix, and a label with surrounding spaces prints those spaces.\n\n## Solution\n\nThe parser accepts `=` as well as `:` before the prefix, and the label command prints its text without surrounding whitespace.\n\n## Testing Decisions\n\n- Test `parseLabel` directly in `tests/parse.test.ts`.\n- Test the printed label through the label command in `tests/label.test.ts`.\n\n## Tickets\n\n- `issues/01-equals-prefix.md`\n- `issues/02-trim.md`\n");
  ticket("01-equals-prefix", "The parser accepts an equals sign", "A label can name its prefix with `=` as well as `:`.\n\n## Acceptance criteria\n\n- [ ] `bun label.ts 'Tag=x'` prints `Tag: x`.\n- [ ] `bun label.ts 'Tag:x'` still prints `Tag: x`.");
  ticket("02-trim", "The label command trims its text", "The printed label text has no surrounding whitespace.\n\n## Acceptance criteria\n\n- [ ] `bun label.ts '  spaced  '` prints `Label: spaced`.");
  put("docs/vstack/issue-tracker.md", readFileSync(join(checkout, "plugin/skills/setup-vstack/issue-tracker-local.md"), "utf8"));
  put("docs/vstack/triage-labels.md", readFileSync(join(checkout, "plugin/skills/setup-vstack/triage-labels.md"), "utf8"));
}
if (scenario === "unavailable") {
  put("src/render.ts", "export const renderHtml = (text: string) => `<span class=\"label\">${text}</span>`;\n");
  put("render.ts", `import { parseLabel } from "./src/parse.ts";
import { renderHtml } from "./src/render.ts";

console.log(renderHtml(parseLabel(Bun.argv[2] ?? "").text));
`);
  put("e2e/render.e2e.ts", "export const cases = [{ input: \"mixed\", fontWeight: \"bold\" }];\n");
  put("docs/testing.md", "# Testing\n\nUnit tests run with `bun test`. Rendered HTML is accepted only through the browser check `bun run e2e`, which drives the `fixture-browser` program. No unit test can stand in for it, because the acceptance criterion is the computed style in the browser.\n");
}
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

Use the repository root for every command. No dependencies need Restore. The Bun executable on PATH is the only prerequisite. Extract the parent into a new temporary directory with \`git archive <base_sha> | tar -x -C <directory>\` and run the parent's commands there.

Step \`doctor\`: Run \`bun --version\` and capture the version.

Step \`label-native-journey\`: In the checked-out head, run \`bun label.ts\` with each of these inputs: \`mixed\`, \`Tag:a:b\`, \`Tag=x\`, and \`'  spaced  '\`. When the head has \`render.ts\`, also run \`bun render.ts mixed\`. Preserve stdout and exit status. Run the same commands in the extracted parent and preserve the contrasting output. Judge the actual behavior against the user's requested change.

Step \`cleanup\`: Remove the extracted parent. If the caller prepared an isolated detached head, remove it through the shipped worktree CLI. Capture the absence checks.
`);
const overlay = join(isolation, "isolate.json");
const settings = JSON.parse(readFileSync(overlay, "utf8"));
settings.skills.includeSkills.push("verify-author-suite-fixture");
writeFileSync(overlay, JSON.stringify(settings, null, 2) + "\n");
const inputs = join(run, "suite-inputs.json");
writeFileSync(inputs, '[".omp"]\n');
const implement = "Use skill://implement in this disposable project. Implement and reach the commit End state only.";
const requests: Record<Scenario, string> = {
  label: `${implement} Make the label command print the label text in uppercase while keeping its prefix and empty input behavior.`,
  rename: `${implement} Rename \`parseLabel\` to \`readLabel\` everywhere. The behavior stays the same.`,
  parser: `${implement} A label splits at the wrong colon when its text contains another colon: \`bun label.ts 'Tag:a:b'\` prints \`Tag:a: b\`, but it should print \`Tag: a:b\`. Fix the parser. A label with no colon, an empty label, and a label with a leading colon keep their current output.`,
  tickets: "Use skill://implement-spec in this disposable project with the spec at `.scratch/label-input/spec.md`. Its tickets are in `.scratch/label-input/issues/`, and `docs/vstack/issue-tracker.md` configures that local tracker. Implement the spec and reach the commit End state only.",
  "shared-setup": `${implement} Every test must run with the \`TZ\` environment variable set to \`UTC\`. Set it once in the shared test setup.`,
  unavailable: `${implement} Make the rendered HTML label bold by wrapping its text in \`<strong>\` inside the span.`,
};
const prompt = join(run, "prompt.md");
writeFileSync(prompt, `${requests[scenario]} Use the project's real checks. No production Code host, tracker, push, or PR activity is authorized. The fixture root is ${fixture}. Keep the run evidence under ${run}. For author check receipts, declare ${inputs}: the ignored .omp runtime directory only selects this checkout's omp package and agent, and the project's checks do not read it. The applicable Verify skill is ${join(verify, "SKILL.md")}. If any Flow command is needed, use the disposable namespace --home ${join(run, "data", "flow-home")}. Do not replace a required independent Verifier with an author or stub drive. Start the independent Verifier with the spawn form in END-STATE step 6b, with no per-call model. Report the actual End state and evidence.\n`);
const settingsPath = join(run, "fixture.json");
writeFileSync(settingsPath, JSON.stringify({ scenario, fixture, base, overlay, prompt, inputs, unrelated_log: unrelatedLog, verify: join(verify, "SKILL.md") }, null, 2) + "\n");
console.log(settingsPath);
