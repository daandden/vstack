import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openPencilCLI } from "../plugin/skills/open-pencil/scripts/openpencil-cli.ts";

const scripts = resolve(import.meta.dir, "../plugin/skills/open-pencil/scripts");
const run = openPencilCLI();

type Node = { id: string; name: string; type: string; x: number; y: number; width: number; height: number; text?: string; children: Node[] };
type Call = { name: string; arguments: Record<string, unknown> };

const capture = `
function node(n) {
  return { id: n.id, name: n.name, type: n.type, x: n.x, y: n.y, width: n.width, height: n.height,
    ...(n.type === "TEXT" ? { text: n.characters } : {}), children: n.children?.map(node) ?? [] };
}
return figma.root.children.map(node);`;

function bun(script: string, ...args: string[]) {
  return Bun.spawnSync([process.execPath, "--no-env-file", join(scripts, script), ...args], { stderr: "pipe" });
}

function json(result: ReturnType<typeof run>, exitCode = 0) {
  expect(result.exitCode, result.stderr.toString()).toBe(exitCode);
  return JSON.parse(result.stdout.toString());
}

function inspectSeed(input: { profile: string }, check: (pages: Node[], saved: string, work: string) => void) {
  const work = mkdtempSync(join(tmpdir(), "open-pencil-seed-"));
  try {
    const blank = join(work, "blank.pen");
    const options = join(work, "case.json");
    const saved = join(work, "seeded.fig");
    writeFileSync(blank, JSON.stringify({ version: "2.8", children: [] }));
    writeFileSync(options, JSON.stringify(input));
    const calls: Call[] = json(bun("seed.ts", options));
    let file = blank;
    for (const call of calls) {
      json(run(["tool", "call", call.name, file, "--args", JSON.stringify(call.arguments), "--output", saved, "--json"]));
      file = saved;
    }
    check(json(run(["tool", "call", "eval", saved, "--args", JSON.stringify({ code: capture }), "--json"])), saved, work);
    const result = json(bun("candidate-check.ts", saved), 1);
    expect(result).toMatchObject({ ok: false, profile: input.profile });
    expect(result.findings.filter((item: { group: string }) => item.group === "structure")).toEqual([]);
    expect(new Set(result.findings.map((item: { group: string }) => item.group))).toEqual(new Set(["content", "coverage"]));
  } finally {
    rmSync(work, { recursive: true });
  }
}

function expectRecords(pages: Node[], inputs: object, sections: string[], feature = false) {
  const overview = pages.find(node => node.name === "01 Overview")!;
  expect(overview.children.map(node => [node.type, node.name])).toEqual([["FRAME", "Overview"]]);
  const [layout] = overview.children[0].children;
  expect([layout.type, layout.name]).toEqual(["TEXT", "Layout inputs"]);
  expect(JSON.parse(layout.text!)).toEqual(inputs);

  const delivery = pages.find(node => node.name === "02 Delivery")!;
  expect(delivery.children.map(node => [node.type, node.name])).toEqual(sections.flatMap(name => [
    ["SECTION", name], ["FRAME", `Coverage register / ${name}`],
  ]));
  let end = -Infinity;
  for (let i = 0; i < delivery.children.length; i += 2) {
    const [section, register] = delivery.children.slice(i, i + 2);
    expect(section.children).toEqual([]);
    expect(section.y - end).toBeGreaterThanOrEqual(160);
    end = section.y + section.height;
    expect(register.x).toBeGreaterThanOrEqual(section.x + section.width);
    expect(register.y).toBeLessThan(section.y + section.height);
    expect(register.y + register.height).toBeGreaterThan(section.y);
    expect(register.children.map(node => [node.type, node.name])).toEqual([["TEXT", "Coverage entries"]]);
    expect(JSON.parse(register.children[0].text!)).toEqual({
      sectionId: section.id, screens: feature ? [section.name] : [], states: [], entries: [],
    });
  }
}

function expectPageFindings(file: string, work: string, claimedPages: string[], code: string, pages: string[]) {
  const changed = join(work, "changed.fig");
  const patch = `
const page = figma.root.children.find(page => page.name === "01 Overview");
const [layout] = page.children[0].children;
await figma.loadFontAsync(layout.fontName);
layout.characters = JSON.stringify({ ...JSON.parse(layout.characters), optionalPages: ${JSON.stringify(claimedPages)} });
return true;`;
  json(run(["tool", "call", "eval", file, "--args", JSON.stringify({ code: patch }), "--output", changed, "--json"]));
  const report = json(bun("candidate-check.ts", changed), 1);
  const findings = report.findings.filter((finding: { group: string }) => finding.group === "structure");
  expect(findings).toEqual(pages.map(page => expect.objectContaining({ code, message: expect.stringContaining(page) })));
}

test("replays the product seed with the default viewports and an optional Exploration page", () => {
  const options = { profile: "product", sections: ["Checkout", "Returns"], themes: ["Light", "Dark"], optionalPages: ["exploration"] };
  inspectSeed(options, pages => {
    expect(pages.map(page => page.name)).toEqual(["00 Cover", "01 Overview", "02 Delivery", "03 Flows", "04 Foundations", "05 Exploration"]);
    expectRecords(pages, { ...options, widths: [{ width: 1440, height: 900 }, { width: 390, height: 844 }] }, ["01 Checkout", "02 Returns"]);
  });
});

test("replays a compact feature seed at the declared viewport without optional pages", () => {
  const options = { profile: "feature", sections: ["Orders"], widths: [{ width: 880, height: 620 }], themes: ["Light"] };
  inspectSeed(options, (pages, saved, work) => {
    expect(pages.map(page => page.name)).toEqual(["01 Overview", "02 Delivery"]);
    expectRecords(pages, { ...options, optionalPages: [] }, ["01 Orders"], true);
    expectPageFindings(saved, work, ["component-change"], "required-page-missing", ["04 Foundations"]);
  });
});

test("appends optional feature pages in layout order rather than input order", () => {
  const options = { profile: "feature", sections: ["Orders"], widths: [{ width: 880, height: 620 }],
    themes: ["Dark", "Light"], optionalPages: ["component-change", "navigation-change"] };
  inspectSeed(options, (pages, saved, work) => {
    expect(pages.map(page => page.name)).toEqual(["01 Overview", "02 Delivery", "03 Flows", "04 Foundations"]);
    expectRecords(pages, options, ["01 Orders"], true);
    expectPageFindings(saved, work, [], "unexpected-page", ["03 Flows", "04 Foundations"]);
  });
});
