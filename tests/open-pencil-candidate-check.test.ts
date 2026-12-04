import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openPencilCLI } from "../plugin/skills/open-pencil/scripts/openpencil-cli.ts";

const scripts = join(import.meta.dir, "../plugin/skills/open-pencil/scripts");

async function run(script: string, ...args: string[]) {
  const child = Bun.spawn([process.execPath, "--no-env-file", join(scripts, script), ...args],
    { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { stdout, stderr, exitCode };
}

function sha256(file: string) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

async function candidate(variant: string, inspect: (file: string, id: string, frameName: string) => Promise<void>) {
  const work = mkdtempSync(join(tmpdir(), "open-pencil-candidate-test-"));
  try {
    const file = join(work, `${variant}.fig`);
    const generated = await run("fixtures/design-candidate.ts", variant, file);
    if (generated.exitCode !== 0) throw new Error(generated.stderr);
    const { id, frameName } = JSON.parse(generated.stdout);
    await inspect(file, id, frameName);
  } finally {
    rmSync(work, { recursive: true });
  }
}

test.serial("a saved product candidate passes on its exact bytes without changing them", async () => {
  await candidate("conforming", async (file, id) => {
    const before = sha256(file);
    const result = await run("candidate-check.ts", file, id);
    if (result.exitCode !== 0) throw new Error(`${result.stdout}${result.stderr}`);
    expect(JSON.parse(result.stdout)).toEqual({ ok: true, profile: "product", sha256: before, findings: [] });
    expect(sha256(file)).toBe(before);
  });
});

test.serial("reports a Delivery Section deleted without updating the Overview index", async () => {
  await candidate("with-returns", async (file, id) => {
    const before = await run("candidate-check.ts", file, id);
    expect(before.exitCode, before.stdout + before.stderr).toBe(0);

    const changed = join(dirname(file), "without-returns.fig");
    const removed = openPencilCLI()(["tool", "call", "eval", file, "--args", JSON.stringify({ code: `
const delivery = figma.root.children.find(page => page.name === "02 Delivery");
delivery.children.find(node => node.name === "02 Returns").remove();
delivery.children.find(node => node.name === "Coverage register / 02 Returns").remove();
return true;
` }), "--output", changed, "--json"]);
    expect(removed.exitCode, removed.stderr.toString()).toBe(0);

    const after = await run("candidate-check.ts", changed, id);
    expect(after.exitCode, after.stdout + after.stderr).toBe(1);
    expect(JSON.parse(after.stdout)).toMatchObject({
      ok: false, sha256: sha256(changed), findings: [
        { group: "structure", code: "indexed-section-missing", message: expect.stringContaining("02 Returns") },
      ],
    });
  });
});

test.serial("checks both candidate routes with the pinned CLI only on PATH", async () => {
  await candidate("conforming", async file => {
    const work = dirname(file);
    const installedScripts = join(work, "open-pencil", "scripts");
    mkdirSync(installedScripts, { recursive: true });
    for (const name of readdirSync(scripts)) {
      if (name.endsWith(".ts")) copyFileSync(join(scripts, name), join(installedScripts, name));
    }
    const bin = join(work, "bin");
    mkdirSync(bin);
    const require = createRequire(import.meta.url);
    const packageFile = require.resolve("@open-pencil/cli/package.json");
    const cli = require(packageFile);
    expect(cli.version).toBe("0.17.0");
    symlinkSync(join(dirname(packageFile), cli.bin.openpencil), join(bin, "openpencil"));
    writeFileSync(join(work, "bunfig.toml"), '[install]\nregistry = "http://127.0.0.1:0"\n');

    for (const flags of [[], ["--profile-only"]]) {
      const result = Bun.spawnSync([process.execPath, "--no-install", "--no-env-file", join(installedScripts, "candidate-check.ts"), ...flags, file], {
        cwd: work, env: { HOME: work, PATH: `${bin}:${dirname(Bun.which("node")!)}`, BUN_INSTALL_CACHE_DIR: join(work, "cache") },
        stderr: "pipe", timeout: 10000,
      });
      expect(result.exitCode, flags.join(" ") + "\n" + result.stderr.toString()).toBe(0);
      expect(JSON.parse(result.stdout.toString())).toEqual({ ok: true, profile: "product", sha256: sha256(file), findings: [] });
    }
  });
});

const structureCases = [
  ["page-order", "page-order", "03 Flows"],
  ["missing-page", "required-page-missing", "04 Foundations"],
  ["misnamed-frame", "frame-name", "Orders screen"],
  ["duplicate-frame", "duplicate-section-frame", "01 Orders / Ideal / 1440 / Light"],
  ["frame-position", "frame-position", "01 Orders / Ideal / 1440 / Light"],
  ["outside-delivery", "section-hierarchy", "01 Stray flow"],
  ["frame-hierarchy", "frame-hierarchy", "01 Orders / Ideal / 1440 / Light"],
  ["frame-size", "frame-size", "01 Orders / Ideal / 1440 / Light"],
] as const;

for (const [variant, code, named] of structureCases) {
  test.serial(`reports ${variant} with its page or frame`, async () => {
    await candidate(variant, async (file) => {
      const result = await run("candidate-check.ts", file);
      if (result.exitCode !== 1) throw new Error(`Expected findings, got exit ${result.exitCode}\n${result.stdout}${result.stderr}`);
      expect(JSON.parse(result.stdout).findings).toContainEqual(expect.objectContaining({
        group: "structure", code, message: expect.stringContaining(named),
      }));
    });
  });
}

const findingCases = [
  ["missing-theme", "coverage", "missing-copy", "01 Orders / Ideal / 1440 / Dark", false],
  ["missing-register-frame", "coverage", "register-frame-missing", "01 Orders / Ideal / 1440 / Dark", false],
  ["tool-limit", "coverage", "not-applicable-gap", "01 Orders / Ideal / 1440 / Dark", false],
  ["lint", "content", "unaccounted-lint", "01 Orders / Ideal / 1440 / Light", false],
  ["render-failure", "content", "render-failure", "01 Orders / Ideal / 1440 / Light", true],
  ["exploration", "content", "exploration-agreement", "05 Exploration", true],
  ["no-profile", "content", "no-profile", "No profile recorded", false],
] as const;

for (const [variant, group, code, named, render] of findingCases) {
  test.serial(`reports ${variant} with actionable findings`, async () => {
    await candidate(variant, async (file, id) => {
      const before = sha256(file);
      const result = await run("candidate-check.ts", file, ...(render ? [id] : []));
      if (result.exitCode !== 1) throw new Error(`Expected findings, got exit ${result.exitCode}\n${result.stdout}${result.stderr}`);
      const report = JSON.parse(result.stdout);
      expect(report.sha256).toBe(before);
      const finding = report.findings.find((item: { code: string }) => item.code === code);
      expect(finding?.group).toBe(group);
      expect(finding?.message).toContain(named);
      if (variant === "render-failure") expect(finding?.message).toContain("Vstack Fixture Font That Does Not Exist");
      expect(sha256(file)).toBe(before);
    });
  });
}

for (const variant of ["product-na", "custom-width", "defaults", "grid", "lint-accounted"]) {
  test.serial(`accepts ${variant}`, async () => {
    await candidate(variant, async (file) => {
      const result = await run("candidate-check.ts", file);
      if (result.exitCode !== 0) throw new Error(`${result.stdout}${result.stderr}`);
      expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, findings: [] });
    });
  });
}

test.serial("a compact feature candidate passes on its exact bytes", async () => {
  await candidate("feature-compact", async (file, id) => {
    const before = sha256(file);
    const result = await run("candidate-check.ts", file, id);
    if (result.exitCode !== 0) throw new Error(`${result.stdout}${result.stderr}`);
    expect(JSON.parse(result.stdout)).toEqual({ ok: true, profile: "feature", sha256: before, findings: [] });
    expect(sha256(file)).toBe(before);
  });
});

for (const variant of ["feature-optional-pages", "feature-flows", "feature-foundations", "feature-na"]) {
  test.serial(`accepts ${variant}`, async () => {
    await candidate(variant, async (file) => {
      const result = await run("candidate-check.ts", file);
      if (result.exitCode !== 0) throw new Error(`${result.stdout}${result.stderr}`);
      expect(JSON.parse(result.stdout)).toEqual({ ok: true, profile: "feature", sha256: sha256(file), findings: [] });
    });
  });
}

const featureFindings = [
  ["feature-page-order", "feature", "page-order", "03 Flows"],
  ["feature-misnamed-section", "feature", "section-name", "01 Not Orders"],
  ["feature-misnamed-frame", "feature", "frame-name", "Proposed Orders"],
  ["feature-cover", "feature", "unexpected-page", "00 Cover"],
  ["feature-exploration", "feature", "unexpected-page", "05 Exploration"],
  ["feature-product-rules", "product", "required-page-missing", "00 Cover"],
  ["feature-missing-register-frame", "feature", "register-frame-missing", "01 Orders / Empty / 1440 / Dark"],
  ["feature-frame-position", "feature", "frame-position", "01 Orders / Ideal / 1440 / Light"],
  ["feature-missing-screenshot", "feature", "shipped-screenshot-missing", "01 Orders / Ideal / 1440 / Dark"],
  ["feature-unlocked-screenshot", "feature", "screenshot-layer", "locked image layer"],
  ["feature-fake-screenshot", "feature", "screenshot-layer", "locked image layer"],
  ["feature-screenshot-labels", "feature", "screenshot-labels", "route, build, width, theme, and role"],
  ["feature-missing-callout", "feature", "change-callout-missing", "01 Orders / Ideal / 1440 / Dark"],
  ["feature-missing-width", "feature", "missing-copy", "01 Orders / Ideal / 390 / Light"],
  ["feature-missing-theme", "feature", "missing-copy", "01 Orders / Ideal / 1440 / Dark"],
  ["feature-na-proposed", "feature", "missing-copy", "01 Orders / Ideal / 1440 / Dark"],
  ["feature-invalid-ticket", "feature", "overview-ticket", "ticketLink"],
  ["feature-no-inheritance", "feature", "overview-inheritance", "unchangedBehavior"],
] as const;

for (const [variant, profile, code, named] of featureFindings) {
  test.serial(`reports ${variant} for its recorded profile`, async () => {
    await candidate(variant, async (file) => {
      const result = await run("candidate-check.ts", file);
      if (result.exitCode !== 1) throw new Error(`Expected findings, got exit ${result.exitCode}\n${result.stdout}${result.stderr}`);
      expect(JSON.parse(result.stdout)).toMatchObject({ ok: false, profile, findings: expect.arrayContaining([
        expect.objectContaining({ code, message: expect.stringContaining(named) }),
      ]) });
    });
  });
}

for (const [variant, code, location] of [
  ["feature-missing-overview", "profile-misplaced", "Unmarked notes"],
  ["ambiguous-profile", "profile-ambiguous", "03 Flows"],
] as const) {
  test.serial(`profile-gate blocks ${variant} instead of reporting no profile`, async () => {
    await candidate(variant, async file => {
      const before = sha256(file);
      for (const flags of [[], ["--profile-only"]]) {
        const result = await run("candidate-check.ts", ...flags, file);
        if (result.exitCode !== 1) throw new Error(`Expected blocking drift, got exit ${result.exitCode}\n${result.stdout}${result.stderr}`);
        const report = JSON.parse(result.stdout);
        expect(report).toMatchObject({ ok: false, profile: null, sha256: before });
        expect(report.findings).toContainEqual(expect.objectContaining({
          code, nodeId: expect.any(String), message: expect.stringContaining(location),
        }));
        expect(report.findings).not.toContainEqual(expect.objectContaining({ code: "no-profile" }));
      }
      expect(sha256(file)).toBe(before);
    });
  });
}

test.serial("profile-gate inspection accepts a truly unprofiled legacy file", async () => {
  await candidate("legacy", async file => {
    const before = sha256(file);
    const result = await run("candidate-check.ts", "--profile-only", file);
    if (result.exitCode !== 0) throw new Error(`${result.stdout}${result.stderr}`);
    expect(JSON.parse(result.stdout)).toEqual({ ok: true, profile: null, sha256: before, findings: [] });
    expect(sha256(file)).toBe(before);
  });
});
