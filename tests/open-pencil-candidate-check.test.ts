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

for (const variant of ["conforming", "frame-position"]) {
  test.serial(`${variant} saves themed colors, color variables and Design review records`, async () => {
    await candidate(variant, async (file) => {
      const inspected = openPencilCLI()(["tool", "call", "eval", file, "--args", JSON.stringify({ code: `
const overview = figma.root.children.find(page => page.name === "01 Overview");
const delivery = figma.root.children.find(page => page.name === "02 Delivery");
const section = delivery.children.find(node => node.type === "SECTION");
const register = delivery.children.find(node => node.name === "Coverage register / 01 Orders");
const variableName = alias => alias && figma.variables.getVariableById(alias.id)?.name;
const collections = figma.variables.getLocalVariableCollections();
const modeName = node => Object.entries(node.explicitVariableModes).map(([collection, mode]) =>
  collections.find(found => found.id === collection).modes.find(found => found.modeId === mode).name);
const unbound = [];
function visit(node) {
  for (const key of ["fills", "strokes"]) {
    const paints = node.type === "TEXT" && key === "fills" ? [] : node[key] ?? [];
    if (paints.some(paint => paint.type === "SOLID" && !paint.boundVariables?.color)) unbound.push(node.name + " " + key);
  }
  if (node.type === "TEXT" && !node.boundVariables.fills?.length) unbound.push(node.name + " text fills");
  for (const child of node.children ?? []) visit(child);
}
figma.root.children.forEach(visit);
return {
  collections: collections.map(collection => ({
    name: collection.name,
    modes: collection.modes.map(mode => mode.name),
    variables: collection.variableIds.map(id => {
      const variable = figma.variables.getVariableById(id);
      return { name: variable.name, values: Object.values(variable.valuesByMode).map(value => variableName(value) ?? "raw") };
    }),
  })),
  unbound,
  screens: section.children.map(node => ({
    name: node.name,
    modes: modeName(node),
    background: node.fills[0]?.color,
    backgroundVariable: variableName(node.fills[0]?.boundVariables?.color),
    foreground: node.children[0].fills[0]?.color,
    foregroundVariable: variableName(node.children[0].boundVariables.fills?.[0]),
  })),
  accessibility: overview.children[0].children.find(node => node.name === "Accessibility requirements")?.characters,
  entries: JSON.parse(register.children[0].characters).entries,
};
` }), "--json"]);
      expect(inspected.exitCode, inspected.stderr.toString()).toBe(0);
      const { collections, unbound, screens, accessibility, entries } = JSON.parse(inspected.stdout.toString());

      expect(collections).toEqual([
        { name: "Primitives", modes: ["Value"], variables: [
          { name: "Color/White", values: ["raw"] },
          { name: "Color/Navy 900", values: ["raw"] },
          { name: "Color/Gray 50", values: ["raw"] },
        ] },
        { name: "Semantic", modes: ["Light", "Dark"], variables: [
          { name: "Color/Canvas", values: ["Color/White", "Color/Navy 900"] },
          { name: "Color/Text", values: ["Color/Navy 900", "Color/Gray 50"] },
        ] },
      ]);
      expect(unbound).toEqual([]);
      expect(screens.map((screen: { name: string }) => screen.name)).toEqual([
        "01 Orders / Ideal / 1440 / Light", "01 Orders / Ideal / 1440 / Dark",
        "01 Orders / Ideal / 390 / Light", "01 Orders / Ideal / 390 / Dark",
      ]);
      for (const { name, modes, background, backgroundVariable, foreground, foregroundVariable } of screens) {
        expect(modes).toEqual([name.endsWith("Dark") ? "Dark" : "Light"]);
        expect([backgroundVariable, foregroundVariable]).toEqual(["Color/Canvas", "Color/Text"]);
        const [dark, light] = name.endsWith("Dark") ? [background, foreground] : [foreground, background];
        for (const channel of ["r", "g", "b"]) {
          expect(dark[channel]).toBeLessThan(0.25);
          expect(light[channel]).toBeGreaterThan(0.9);
        }
      }
      for (const requirement of ["WCAG 2.2 AA", "Names and roles:", "Reading order:", "Focus order and restoration:",
        "Announcements:", "Contrast:", "Target size:", "Reduced motion:"]) {
        expect(accessibility).toContain(requirement);
      }
      for (const width of [1440, 390]) for (const theme of ["Light", "Dark"]) {
        const omitted = entries.filter((entry: { state: string; width: number; theme: string }) =>
          entry.width === width && entry.theme === theme && entry.state !== "Ideal");
        expect(omitted.map((entry: { state: string }) => entry.state)).toEqual([
          "Empty", "Loading", "Partial", "Error", "Pending", "Success", "Failure", "Offline", "Permission",
        ]);
        for (const entry of omitted) {
          expect(entry).toMatchObject({ kind: "not-applicable", basis: "product-fact", reason: expect.stringMatching(/\S/) });
        }
      }
    });
  });
}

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
    await candidate(variant, async (file, id) => {
      const positionDrift = variant === "frame-position";
      const result = await run("candidate-check.ts", file, ...(positionDrift ? [id] : []));
      if (result.exitCode !== 1) throw new Error(`Expected findings, got exit ${result.exitCode}\n${result.stdout}${result.stderr}`);
      const finding = expect.objectContaining({ group: "structure", code, message: expect.stringContaining(named) });
      const { findings } = JSON.parse(result.stdout);
      if (!positionDrift) {
        expect(findings).toContainEqual(finding);
        return;
      }
      expect(findings).toEqual([expect.objectContaining({
        group: "structure", code, nodeId: id, message: expect.stringContaining(named),
      })]);

      const repaired = join(dirname(file), "repaired.fig");
      const saved = openPencilCLI()(["tool", "call", "eval", file, "--args", JSON.stringify({ code: `
const target = figma.getNodeById(${JSON.stringify(id)});
target.y = 64;
return target.id;
` }), "--output", repaired, "--json"]);
      expect(saved.exitCode, saved.stderr.toString()).toBe(0);
      const digest = sha256(repaired);
      expect(digest).not.toBe(sha256(file));
      const checked = await run("candidate-check.ts", repaired, id);
      expect(checked.exitCode, checked.stdout + checked.stderr).toBe(0);
      expect(JSON.parse(checked.stdout)).toEqual({ ok: true, profile: "product", sha256: digest, findings: [] });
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

for (const variant of ["product-na", "defaults", "grid", "lint-accounted"]) {
  test.serial(`accepts ${variant}`, async () => {
    await candidate(variant, async (file) => {
      const result = await run("candidate-check.ts", file);
      if (result.exitCode !== 0) throw new Error(`${result.stdout}${result.stderr}`);
      expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, findings: [] });
    });
  });
}

test.serial("checks a custom-width candidate with a readable open Preview gap", async () => {
  await candidate("custom-width", async (file, id) => {
    const annotated = join(dirname(file), "annotated.fig");
    const saved = openPencilCLI()(["tool", "call", "eval", file, "--args", JSON.stringify({ code: `
const overview = figma.root.children.find(page => page.name === "01 Overview");
await figma.loadFontAsync({ family: "Inter", style: "Regular" });
const note = figma.createText();
overview.appendChild(note);
note.name = "Review annotation / Select Preview";
note.x = 840;
note.characters = "The required Select has no working Preview trial. This is an open review gap.";
return note.id;
` }), "--output", annotated, "--json"]);
    expect(saved.exitCode, saved.stderr.toString()).toBe(0);
    const before = sha256(annotated);
    const result = await run("candidate-check.ts", annotated, id);
    expect(result.exitCode, result.stdout + result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ ok: true, profile: "product", sha256: before, findings: [] });
  });
});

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
