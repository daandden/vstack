import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENV, writeFiles } from "./support/fixture.ts";
import type { GatePhase } from "../scripts/lib/gate-report.ts";

const runner = join(import.meta.dir, "../scripts/test.ts");
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function fixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "vstack-test-runner-"));
  roots.push(root);
  writeFiles(root, {
    "package.json": JSON.stringify({ scripts: { test: `bun ${JSON.stringify(runner)}` } }),
    "bunfig.toml": '[test]\nroot = "tests"\n',
    ...files,
  });
  const report = join(root, "gate", "phases.json");
  return {
    run: (...selection: string[]) => Bun.spawnSync([process.execPath, "run", "test", ...selection], {
      cwd: root, env: { ...ENV, VSTACK_GATE_PHASE_REPORT: report }, stdout: "pipe", stderr: "pipe",
    }),
    phases: (): GatePhase[] => JSON.parse(readFileSync(report, "utf8")),
    ran: (marker: string) => existsSync(join(root, marker)),
  };
}

function marks(marker: string) {
  return `import { test } from "bun:test";
import { writeFileSync } from "node:fs";
test(${JSON.stringify(marker)}, () => writeFileSync(${JSON.stringify(marker)}, "ran"));`;
}

test("runs only the exact selected file when another path contains its name", () => {
  const f = fixture({
    "tests/chosen.test.ts": marks("chosen"),
    "tests/other/tests/chosen.test.ts": marks("look-alike"),
    "tests/unselected.browser.test.ts": marks("browser"),
  });
  const run = f.run("tests/chosen.test.ts");
  expect(run.exitCode, run.stderr.toString()).toBe(0);
  expect(f.ran("chosen")).toBe(true);
  expect(f.ran("look-alike")).toBe(false);
  expect(f.ran("browser")).toBe(false);
  expect(f.phases().map(({ name, outcome }) => [name, outcome])).toEqual([["non-browser", "passed"]]);
});

test.each(["tests/missing.test.ts", "tests/directory", "tests/missing.browser.test.ts", "tests/fixtures/input.html"])(
  "refuses invalid selection %s before running any phase",
  invalid => {
    const f = fixture({
      "tests/chosen.test.ts": marks("chosen"),
      "tests/directory/other.test.ts": marks("other"),
      "tests/fixtures/input.html": "<p>Fixture</p>",
    });
    const run = f.run("tests/chosen.test.ts", invalid);
    expect(run.exitCode, run.stderr.toString()).not.toBe(0);
    expect(f.ran("chosen")).toBe(false);
    expect(f.ran("other")).toBe(false);
    expect(run.stderr.toString()).toContain(invalid);
    const phases = f.phases();
    expect(phases.map(({ name, outcome }) => [name, outcome])).toEqual([["test-runner", "failed"]]);
    expect(phases[0]!.output).toContain(invalid);
  },
);
