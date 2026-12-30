import { setReaderTheme } from "./support/reader-layout.ts";

import { decisionBrief } from "./support/decision-brief.ts";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Locator, type Page } from "playwright-core";
import { actThroughReader } from "./support/reader-agent.ts";
import { ENV } from "./support/fixture.ts";
import { seedHistoricalMermaidCapture as seedStoredMermaidCapture } from "./support/flow-store.ts";

const SCRIPT = join(import.meta.dir, "..", "plugin", "skills", "flow-page", "scripts", "flow-page.ts");
const CAPTURED_SVG = join(import.meta.dir, "fixtures", "flow-page-diagrams", "captured-pele-mocha.svg");
const STYLED_SOURCE = join(import.meta.dir, "fixtures", "flow-page-diagrams", "styled-mocha.mmd");
const STYLED_SVG = join(import.meta.dir, "fixtures", "flow-page-diagrams", "styled-pele-mocha.svg");
const SETUP = "./node_modules/.bin/playwright-core install --only-shell chromium (CI: the \"Install Chromium\" step in .github/workflows/check-register.yml)";

const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-diagrams-")));
const home = join(root, "home");
mkdirSync(home);
const proof = process.env.FLOW_DIAGRAM_EVIDENCE;
if (proof) mkdirSync(proof, { recursive: true });
const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const port = socket.port;
socket.stop(true);

function cli(args: string[], input?: object) {
  const p = Bun.spawnSync([process.execPath, SCRIPT, ...args, "--home", home, "--session", "diagrams"], {
    cwd: root, env: { ...ENV, VSTACK_FLOW_PORT: String(port), HOME: join(root, "default-home") },
    stdin: input ? new TextEncoder().encode(JSON.stringify(input)) : "ignore", stdout: "pipe", stderr: "pipe",
  });
  const stderr = p.stderr.toString();
  if (p.exitCode !== 0) throw new Error(`flow-page ${args.join(" ")} exited ${p.exitCode}: ${stderr}`);
  return JSON.parse(p.stdout.toString());
}

function seedHistoricalMermaidCapture(flow: string, attachmentId: string, source: Buffer, name: string) {
  seedStoredMermaidCapture(home, flow, attachmentId, source, name);
}

let browser: Browser;
beforeAll(async () => {
  try {
    browser = await chromium.launch({ headless: true });
  } catch (e) {
    throw new Error(`Headless Chromium for playwright-core is not installed. Run: ${SETUP}\n${(e as Error).message}`);
  }
});
afterAll(async () => {
  await browser?.close();
  try { cli(["host", "stop"]); } catch {}
  rmSync(root, { recursive: true, force: true });
});

// Catppuccin's published hex values, the independent source for "Latte" and "Mocha".
const PALETTES = {
  latte: { base: [0xef, 0xf1, 0xf5], mantle: [0xe6, 0xe9, 0xef], surface0: [0xcc, 0xd0, 0xda] },
  mocha: { base: [0x1e, 0x1e, 0x2e], mantle: [0x18, 0x18, 0x25], surface0: [0x31, 0x32, 0x44] },
};
type Rgb = number[];

async function palette(figure: Locator, decoder: Page): Promise<Record<string, number>> {
  const png = (await figure.screenshot()).toString("base64");
  const targets = Object.fromEntries(Object.entries(PALETTES).flatMap(([p, colors]) => Object.entries(colors).map(([c, rgb]) => [`${p}.${c}`, rgb])));
  return decoder.evaluate(async ({ png, targets }: { png: string; targets: Record<string, Rgb> }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    const px = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    const share: Record<string, number> = {};
    for (const [name, [r, g, b]] of Object.entries(targets)) {
      let near = 0;
      for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i]! - r!) <= 6 && Math.abs(px[i + 1]! - g!) <= 6 && Math.abs(px[i + 2]! - b!) <= 6) near++;
      share[name] = near / (px.length / 4);
    }
    return share;
  }, { png, targets });
}

async function drawnIn(figure: Locator, decoder: Page, scheme: "latte" | "mocha"): Promise<Record<string, number>> {
  const other = scheme === "latte" ? "mocha" : "latte";
  let seen: Record<string, number> = {};
  for (const end = Date.now() + 10_000; Date.now() < end; await Bun.sleep(100)) {
    seen = await palette(figure, decoder);
    const total = (p: string) => Object.keys(PALETTES[p as keyof typeof PALETTES]).reduce((s, c) => s + seen[`${p}.${c}`]!, 0);
    if (seen[`${scheme}.surface0`]! > 0.05 && total(scheme) > 0.3 && total(other) < 0.005) return seen;
  }
  throw new Error(`the figure did not show ${scheme}: ${JSON.stringify(seen)}`);
}

test("stored flowcharts redraw with export step routes, boxed edge labels, and theme-colored cluster outlines", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Stored flowchart readability"]);
  const historical = readFileSync(join(import.meta.dir, "fixtures", "flow-page-diagrams", "release-cascade.mmd"), "utf8");
  const grouped = "flowchart TD\n subgraph Run[Review run]\n A[Read] -->|continue| B[Answer]\n A --> C[Inspect]\n C --> B\n end\n";
  const sources = { historical, grouped };
  const exported: Record<string, string[]> = {};
  const commands = (svg: string) => [...svg.matchAll(/<g class="pele-edge"[^>]*><path d="([^"]+)"/g)].map((m) => m[1]!.replace(/[^a-z]/gi, ""));
  for (const [name, source] of Object.entries(sources)) {
    writeFileSync(join(root, `${name}.mmd`), source);
    const output = join(root, `${name}.svg`);
    const rendered = Bun.spawnSync([process.execPath, join(import.meta.dir, "..", "plugin", "skills", "vstack-figures", "scripts", "render.ts"), "-", output], {
      stdin: Buffer.from(source), stdout: "pipe", stderr: "pipe",
    });
    expect({ exit: rendered.exitCode, stderr: rendered.stderr.toString() }).toEqual({ exit: 0, stderr: "" });
    exported[name] = commands(readFileSync(output, "utf8"));
  }
  cli(["submit"], { version: 1, items: [
    ...Object.keys(sources).map((name) => ({ kind: "attachment", ref: name, type: "mermaid", caption: name, origin: "Stored flowchart source", path: `${name}.mmd` })),
    { kind: "result", shape: "document", title: "Stored flowcharts", sections: [{ heading: "Drawings", blocks: Object.keys(sources).map((figure) => ({ figure })) }] },
  ] });
  const context = await browser.newContext({ colorScheme: "light", viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(`${opened.live.url}#${opened.stage}`);
    for (const [theme, background] of [["Light", [239, 241, 245]], ["Dark", [30, 30, 46]]] satisfies [string, [number, number, number]][]) {
      await setReaderTheme(page, theme);
      for (const name of Object.keys(sources)) {
        const figure = page.getByRole("img", { name, exact: true });
        await figure.locator("svg").waitFor();
        const drawing = await figure.evaluate((host) => {
          const svg = host.shadowRoot!.querySelector("svg")!;
          const previous = (host as HTMLElement & { readabilitySVG?: Element }).readabilitySVG;
          (host as HTMLElement & { readabilitySVG?: Element }).readabilitySVG = svg;
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 1;
          const paint = canvas.getContext("2d")!;
          return {
            sameDrawing: !previous || previous === svg,
            edges: [...svg.querySelectorAll(".pele-edge > path:first-child")].map((p) => p.getAttribute("d")!.replace(/[^a-z]/gi, "")),
            labels: [...svg.querySelectorAll(".pele-cluster-label")].map((label) => {
              const style = getComputedStyle(label);
              paint.fillStyle = style.stroke;
              paint.fillRect(0, 0, 1, 1);
              return { stroke: [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3), width: parseFloat(style.strokeWidth), fontSize: parseFloat(style.fontSize), order: style.paintOrder, join: style.strokeLinejoin };
            }),
            boxes: [...svg.querySelectorAll(".pele-edge-label > rect")].map((box) => {
              const style = getComputedStyle(box);
              paint.fillStyle = style.fill;
              paint.fillRect(0, 0, 1, 1);
              return { display: style.display, fill: [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3) };
            }),
            edgeTextStroke: [...svg.querySelectorAll(".pele-edge-label text")].map((text) => getComputedStyle(text).stroke),
          };
        });
        expect(drawing.sameDrawing).toBe(true);
        expect(drawing.edges.length).toBeGreaterThan(0);
        expect(drawing.edges.every((d) => !/[CSA]/i.test(d))).toBe(true);
        expect(drawing.edges.some((d) => /[LHV].*[LHV].*[LHV]/i.test(d))).toBe(true);
        expect(exported[name]!.length).toBe(drawing.edges.length);
        expect(exported[name]!.every((d) => !/[CSA]/i.test(d))).toBe(true);
        expect(exported[name]!.some((d) => /[LHV].*[LHV].*[LHV]/i.test(d))).toBe(true);
        for (const label of drawing.labels) {
          expect(label).toMatchObject({ stroke: background, order: "stroke", join: "round" });
          expect(label.width).toBeCloseTo(label.fontSize * 0.3, 3);
        }
        expect(drawing.boxes.length).toBeGreaterThan(0);
        for (const box of drawing.boxes) expect(box).toEqual({ display: "inline", fill: background });
        expect(drawing.edgeTextStroke.every((stroke) => stroke === "none")).toBe(true);
        if (name === "grouped") expect(drawing.labels.length).toBeGreaterThan(0);
      }
    }
    const model = await (await fetch(new URL("content", opened.live.url))).json() as any;
    const attachment = model.attachments.find((a: any) => a.caption === "historical");
    expect(await (await fetch(new URL(`assets/${attachment.file}`, opened.live.url))).text()).toBe(historical);
  } finally {
    await context.close();
  }
}, 120_000);

test.each(["mermaid", "svg"] as const)("Flow diagrams draw safely in the reader's Latte or Mocha theme with styled %s, and captured bytes stay unchanged", async (type) => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Diagrams in the reader"]);
  writeFileSync(join(root, "hostile.mmd"), [
    "flowchart LR",
    '  h1["<img src=x onerror=alert(1)> <script>alert(2)</script> Plain text"] --> h2["</text><foreignObject><div>pwn</div></foreignObject>"]',
    '  h2 --> h3["&lt;svg onload=alert(3)&gt; and javascript:alert(4)"]',
    '  click h1 "javascript:alert(5)"',
    '  click h3 href "https://example.com/beacon"',
    "",
  ].join("\n"));
  if (type === "mermaid") writeFileSync(join(root, "reading"), "flowchart TD\n a1[Read the page] --> a2[Answer the question]:::ok\n");
  else copyFileSync(STYLED_SVG, join(root, "reading"));
  copyFileSync(CAPTURED_SVG, join(root, "captured.svg"));
  copyFileSync(STYLED_SVG, join(root, "styled.svg"));
  const captured = readFileSync(CAPTURED_SVG);
  const capturedSha = new Bun.CryptoHasher("sha256").update(captured).digest("hex");
  const figure = (ref: string, title: string) => ({
    ref: `${ref}-question`, short_name: ref, title, description: `Look at the ${title} diagram.`,
    brief: decisionBrief(title),
    needs: [{ need: `Follow the ${title} steps.`, kind: "context-diagram" }],
    figures: [{ attachment: ref, kind: "context-diagram" }],
    options: [{ label: "Fine", does: `Accepts the ${title} drawing`, gains: [`Clarity for ${title}`], costs: [`No revision of ${title}`] }],
  });
  const submitted = cli(["submit"], { version: 1, items: [
    { kind: "attachment", ref: "hostile", type: "mermaid", caption: "Hostile labels", origin: "Mermaid source hostile.mmd", path: "hostile.mmd", focus: ["h1"] },
    { kind: "attachment", ref: "reading", type, caption: "Reading then answering", origin: `Styled ${type} capture`, path: "reading", ...(type === "mermaid" ? { focus: ["a2"] } : {}) },
    { kind: "attachment", ref: "captured", type: "svg", caption: "Captured design review", origin: "Pele render of design-review-sequence.mmd", path: "captured.svg" },
    { kind: "attachment", ref: "styled", type: "svg", caption: "Styled historical design", origin: "Pele render of styled-mocha.mmd", path: "styled.svg" },
    { kind: "round", now: "The diagrams are captured and ready to read.", questions: [figure("hostile", "hostile"), figure("reading", "reading"), figure("captured", "captured"), figure("styled", "styled")] },
  ] });
  if (type === "mermaid") seedHistoricalMermaidCapture(submitted.flow, submitted.refs.reading, readFileSync(STYLED_SOURCE), "reading.mmd");

  const context = await browser.newContext({ colorScheme: "light", viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const decoder = await context.newPage();
  const dialogs: string[] = [];
  const offOrigin: string[] = [];
  const popups: string[] = [];
  const origin = new URL(opened.live.url).origin;
  page.on("dialog", (d) => { dialogs.push(d.message()); void d.dismiss(); });
  page.on("request", (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith("data:")) offOrigin.push(r.url()); });
  context.on("page", (p) => { if (p !== decoder) popups.push(p.url()); });

  const stageUrl = `${opened.live.url}#${submitted.refs["styled-question"]}`;
  await page.goto(stageUrl);
  await page.getByRole("button", { name: /^Earlier in this Stage/ }).click();
  for (const name of ["hostile", "reading", "captured", "styled"]) {
    const question = page.locator(`#${submitted.refs[`${name}-question`]}`);
    const history = question.getByRole("button", { name: /^Q\d/ });
    if (await history.isVisible()) {
      await history.click();
      await question.getByRole("button", { name: "Full question", exact: true }).click();
    }
  }
  await setReaderTheme(page, "Light");

  const hostile = page.getByRole("img", { name: "Hostile labels" });
  await hostile.getByText("Plain text").waitFor();
  for (const text of ["pwn", "javascript:alert(4)"]) expect(await hostile.getByText(text).first().isVisible()).toBe(true);
  const injected = await hostile.evaluate((host) => {
    const all = [...(host.shadowRoot ?? host).querySelectorAll("*")];
    return {
      active: all.filter((e) => ["script", "img", "image", "foreignobject", "iframe", "object", "embed", "a", "div"].includes(e.localName.toLowerCase())).map((e) => e.localName),
      handlers: all.flatMap((e) => [...e.attributes].filter((a) => /^on/i.test(a.localName)).map((a) => `${e.localName}@${a.name}`)),
      links: all.flatMap((e) => [...e.attributes].filter((a) => /href$/i.test(a.localName) && !a.value.startsWith("#")).map((a) => `${e.localName}@${a.value}`)),
    };
  });
  expect(injected).toEqual({ active: [], handlers: [], links: [] });
  const enlarged = page.getByRole("dialog", { name: "Hostile labels", exact: true });
  for (const text of ["Plain text", "javascript:alert(4)"]) {
    await hostile.getByText(text).first().click();
    await enlarged.waitFor();
    await page.keyboard.press("Escape");
    await enlarged.waitFor({ state: "hidden" });
  }
  await Bun.sleep(300);
  expect(page.url()).toBe(stageUrl);
  expect({ dialogs, offOrigin, popups }).toEqual({ dialogs: [], offOrigin: [], popups: [] });

  const reading = page.getByRole("img", { name: "Reading then answering" });
  await reading.getByText("Answer the question").waitFor();
  await reading.scrollIntoViewIfNeeded();
  await drawnIn(reading, decoder, "latte");
  await page.evaluate(() => { (window as any).sameDocument = true; });
  await setReaderTheme(page, "Dark");
  await drawnIn(reading, decoder, "mocha");
  expect(await page.evaluate(() => (window as any).sameDocument)).toBe(true);

  await setReaderTheme(page, "Light");
  const old = page.getByRole("img", { name: "Captured design review" });
  await old.scrollIntoViewIfNeeded();
  await drawnIn(old, decoder, "latte");
  const styled = page.getByRole("img", { name: "Styled historical design" });
  await styled.scrollIntoViewIfNeeded();
  await drawnIn(styled, decoder, "latte");
  const authored = (f: Locator) => f.evaluate((host) => getComputedStyle(host.shadowRoot!.querySelector('[data-id="a4"] rect')!).fill);
  expect(await authored(reading)).toBe("rgb(18, 52, 86)");
  expect(await authored(styled)).toBe("rgb(18, 52, 86)");
  await setReaderTheme(page, "Dark");
  await drawnIn(styled, decoder, "mocha");
  expect(await authored(reading)).toBe("rgb(18, 52, 86)");
  expect(await authored(styled)).toBe("rgb(18, 52, 86)");
  const model = await (await fetch(new URL("content", opened.live.url))).json() as any;
  const stored = model.attachments.find((a: any) => a.caption === "Captured design review");
  const served = Buffer.from(await (await fetch(new URL(`assets/${stored.file}`, opened.live.url))).arrayBuffer());
  expect(new Bun.CryptoHasher("sha256").update(served).digest("hex")).toBe(capturedSha);
  for (const [caption, file] of [["Reading then answering", type === "mermaid" ? STYLED_SOURCE : STYLED_SVG], ["Styled historical design", STYLED_SVG]]) {
    const attachment = model.attachments.find((a: any) => a.caption === caption);
    const bytes = Buffer.from(await (await fetch(new URL(`assets/${attachment.file}`, opened.live.url))).arrayBuffer());
    expect(bytes.equals(readFileSync(file!))).toBe(true);
  }
  expect({ dialogs, offOrigin, popups }).toEqual({ dialogs: [], offOrigin: [], popups: [] });
  await context.close();
}, 120_000);

test.each(["mermaid", "svg"] as const)("narrow readers reflow %s or pan a historical capture without shrinking its labels", async (type) => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Reading a wide diagram"]);
  const source = join(root, `wide.${type === "mermaid" ? "mmd" : "svg"}`);
  if (type === "mermaid") writeFileSync(source, [
    "flowchart LR",
    '  d["Continue reading the next contribution"]',
    '  a["Read the first contribution"] --> b["Answer the current question"]',
    '  b --> c["Keep the earlier contribution in place"]',
    '  c --> d',
  ].join("\n"));
  else copyFileSync(CAPTURED_SVG, source);
  const bytes = readFileSync(source);
  cli(["submit"], { version: 1, items: [
    { kind: "attachment", ref: "wide", type, caption: "Wide reading diagram", origin: "Captured diagram", path: source },
    { kind: "round", now: "The diagrams are captured and ready to read.", questions: [{
      ref: "wide-reading", title: "Can you follow the full path?", description: "Read every step before answering.",
      brief: decisionBrief("the full reading path"),
      needs: [{ need: "Follow the full reading path.", kind: "context-diagram" }],
      figures: [{ attachment: "wide", kind: "context-diagram" }],
      options: [{ label: "Continue", does: "Keeps the reading path", gains: ["Readable steps"], costs: ["None"] }],
    }] },
  ] });
  const context = await browser.newContext({ viewport: { width: 360, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(`${opened.live.url}#${opened.stage}`);
    const figure = page.getByRole("img", { name: "Wide reading diagram" });
    await figure.locator(type === "mermaid" ? "ol" : "svg").waitFor();
    for (const width of [1280, 360]) for (const theme of ["Light", "Dark"]) {
      await page.setViewportSize({ width, height: 900 });
      await setReaderTheme(page, theme);
      if (width === 360 && type === "mermaid") {
        const parts = figure.locator("li");
        await parts.first().waitFor();
        expect(await parts.allTextContents()).toEqual(["Read the first contribution", "Answer the current question", "Keep the earlier contribution in place", "Continue reading the next contribution"]);
        expect(await parts.first().evaluate(el => getComputedStyle(el).fontSize)).toBe("14px");
        expect(await figure.evaluate(el => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await figure.press("Enter");
        const enlarged = page.getByRole("dialog", { name: "Wide reading diagram" });
        await enlarged.locator("svg").waitFor();
        await page.keyboard.press("Escape");
        await enlarged.waitFor({ state: "hidden" });
        continue;
      }
      await figure.locator("svg").waitFor();
      const geometry = await figure.evaluate((host) => ({
        fonts: [...host.shadowRoot!.querySelectorAll("text")].filter((t) => t.textContent?.trim()).map((t) => {
          const matrix = t.getScreenCTM()!;
          return parseFloat(getComputedStyle(t).fontSize) * Math.hypot(matrix.a, matrix.b);
        }),
        viewport: host.clientWidth, drawing: host.scrollWidth,
        page: document.documentElement.scrollWidth, screen: innerWidth,
      }));
      expect(geometry.fonts.length).toBeGreaterThan(0);
      expect(Math.min(...geometry.fonts)).toBeGreaterThanOrEqual(12);
      if (width === 360) expect(geometry.drawing).toBeGreaterThan(geometry.viewport);
      expect(geometry.page).toBeLessThanOrEqual(geometry.screen);
      await figure.evaluate((host) => { host.scrollLeft = 0; });
      await figure.focus();
      const readingUrl = page.url();
      const name = `ssr-${type}-${theme.toLowerCase()}-${width}`;
      if (proof) {
        await figure.screenshot({ path: join(proof, `${name}-start.png`) });
        writeFileSync(join(proof, `${name}.aria.txt`), await page.locator("body").ariaSnapshot());
        writeFileSync(join(proof, `${name}.json`), JSON.stringify({ browser: browser.version(), type, theme, width, geometry }, null, 2));
      }
      await page.keyboard.press("ArrowRight");
      await Bun.sleep(250);
      const panned = await figure.evaluate((host) => host.scrollLeft);
      expect(panned > 0).toBe(geometry.drawing > geometry.viewport);
      await page.keyboard.press("ArrowLeft");
      await Bun.sleep(250);
      if (panned) expect(await figure.evaluate((host) => host.scrollLeft)).toBeLessThan(panned);
      else expect(await figure.evaluate((host) => host.scrollLeft)).toBe(0);
      expect(page.url()).toBe(readingUrl);
      expect(await figure.evaluate((host) => document.activeElement === host)).toBe(true);
      if (proof) {
        await figure.evaluate(host => { host.scrollLeft = host.scrollWidth; });
        await figure.screenshot({ path: join(proof, `${name}-end.png`) });
      }
    }
    const model = await (await fetch(new URL("content", opened.live.url))).json() as any;
    const attachment = model.attachments.find((a: any) => a.caption === "Wide reading diagram");
    const served = Buffer.from(await (await fetch(new URL(`assets/${attachment.file}`, opened.live.url))).arrayBuffer());
    expect(served.equals(bytes)).toBe(true);
    if (proof) writeFileSync(join(proof, `ssr-${type}-source.json`), JSON.stringify({
      capturedSha256: new Bun.CryptoHasher("sha256").update(bytes).digest("hex"),
      servedSha256: new Bun.CryptoHasher("sha256").update(served).digest("hex"),
    }, null, 2));
  } finally {
    await context.close();
  }
}, 120_000);

test("figures retain caption, formatted description and Source when a question separates the deciding figure from its sources", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Figure captions"]);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
  writeFileSync(join(root, "caption.png"), png);
  writeFileSync(join(root, "narrow.mmd"), "flowchart TD\n  a[Start] --> b[End]\n");
  const description = "Two steps:\n\n- `Start` comes first\n- [End](https://example.com/end) comes last";
  const options = [{ label: "Inspect", does: "Reads the figure", gains: ["Context"], costs: ["Reading"] }];
  const sent = cli(["submit"], { version: 1, items: [
    { kind: "attachment", ref: "flow", type: "mermaid", path: "narrow.mmd", caption: "Narrow flow", description, origin: "Mermaid source narrow.mmd" },
    { kind: "attachment", ref: "shot", type: "image", path: "caption.png", caption: "Q1 · Legacy screenshot", origin: "Recorded image fixture" },
    { kind: "background", title: "Context", summary: "Why these figures exist.", sections: [{ heading: "Today", body: "Two figures." }], sources: ["fixture"], figures: [{ attachment: "shot" }] },
    { kind: "round", now: "The diagrams are captured and ready to read.", questions: [{
      ref: "decision", title: "Which figure reads better?", description: "Compare them.",
      brief: decisionBrief("the diagram layout"),
      needs: [{ need: "Read the label.", kind: "source-excerpt" }, { need: "Follow the flow.", kind: "context-diagram" }, { need: "See the screenshot.", kind: "option-preview" }],
      figures: [{ text: "Narrow flow", kind: "source-excerpt" }, { attachment: "flow", kind: "context-diagram" }],
      options: [{ ...options[0], preview: { attachment: "shot", kind: "option-preview" } }],
    }] },
    { kind: "result", shape: "document", title: "Figures in a Result", sections: [{ heading: "Flow", blocks: [{ figure: "flow" }] }], attachments: ["shot"] },
  ] });
  const historical = join(home, ".vstack", "tmp", "_global", "caption-history");
  mkdirSync(historical, { recursive: true });
  writeFileSync(join(historical, "caption.png"), png);
  const pretitle = "Q7 · Historical example";
  writeFileSync(join(historical, "page.jsonl"), [
    { type: "page", id: "page", title: "Historical title projection" },
    { type: "stage", id: "grill", skill: "grill-me", state: "in-progress", order: 1 },
    { type: "round", id: "r1", stage: "grill", time: "2026-10-28T20:09:59+07:00", session: 1, round: 1 },
    { type: "question", id: "historical-caption", round: "r1", q: 7, title: "Historical pretitle", description: "Keep the exact pretitle.",
      options: [{ ...options[0], label: "A. Inspect", preview: { html: '<img alt="Unrecorded example">' } }], visual: { html: `<p>${pretitle}</p><img src="caption.png" alt="${pretitle}">` } },
  ].map((row) => JSON.stringify(row)).join("\n") + "\n");
  const migrated = cli(["migrate", historical]);

  const context = await browser.newContext({ colorScheme: "light", viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(`${opened.live.url}#${opened.stage}`);
    expect(await page.locator("main").evaluate((m) => m.getBoundingClientRect().width)).toBe(832);
    const question = page.locator(`#${sent.refs.decision}`);
    const drawn = question.getByRole("img", { name: "Narrow flow", exact: true });
    await drawn.locator("svg").waitFor();
    expect(await question.getByRole("img", { name: "Q1 · Legacy screenshot" }).isVisible()).toBe(true);
    const enlarge = question.getByRole("button", { name: "Enlarge figure: Narrow flow", exact: true });
    expect(await question.locator("figcaption").filter({ hasText: "Narrow flow" }).isVisible()).toBe(true);
    expect(await enlarge.innerText()).not.toContain("Enlarge");
    expect(await question.getByRole("button", { name: "Source", exact: true }).isVisible()).toBe(false);
    await actThroughReader(page, "Enlarge figure: Narrow flow", "setOpen", true);
    const dialog = page.getByRole("dialog", { name: "Narrow flow", exact: true });
    expect(await dialog.getByRole("heading", { name: "Narrow flow", exact: true }).count()).toBe(1);
    const zoom = dialog.getByRole("button", { name: "Zoom figure", exact: true });
    expect(await zoom.getAttribute("aria-pressed")).toBe("false");
    await actThroughReader(page, "Zoom figure", "setPressed", true);
    expect(await zoom.getAttribute("aria-pressed")).toBe("true");
    await zoom.focus();
    const viewport = dialog.locator('[aria-label="Figure viewport"]');
    const beforePan = await viewport.evaluate(el => el.scrollLeft);
    const readingUrl = page.url();
    await page.keyboard.press("ArrowRight");
    expect(await viewport.evaluate(el => el.scrollLeft)).toBeGreaterThan(beforePan);
    expect(page.url()).toBe(readingUrl);
    expect(await dialog.evaluate(el => getComputedStyle(el).borderTopLeftRadius)).toBe("8px");
    await actThroughReader(page, "Zoom figure", "setPressed", false);
    expect(await zoom.getAttribute("aria-pressed")).toBe("false");
    const diagramSourceRow = dialog.getByRole("button", { name: "Source", exact: true });
    expect(await diagramSourceRow.getAttribute("aria-expanded")).toBe("false");
    await actThroughReader(page, "Source", "setOpen", true);
    expect(await dialog.getByText("Mermaid source narrow.mmd", { exact: true }).isVisible()).toBe(true);
    const description = dialog.locator(".figure-description");
    expect(await description.locator("li").count()).toBe(2);
    expect(await description.locator("code").innerText()).toBe("Start");
    expect(await description.locator("a").getAttribute("href")).toBe("https://example.com/end");
    const font = await dialog.getByRole("img", { name: "Narrow flow" }).locator("svg").evaluate(svg => {
      const text = svg.querySelector("text")!;
      return [parseFloat(getComputedStyle(text).fontSize), parseFloat(getComputedStyle(document.body).fontSize)];
    });
    expect(font[0]).toBeCloseTo(font[1]!, 1);
    await actThroughReader(page, "Narrow flow", "setOpen", false);
    await dialog.waitFor({ state: "hidden" });
    expect(await page.locator("figcaption").filter({ hasText: /Q\d+ ·/ }).count()).toBe(0);

    const response = await page.goto(`${migrated.live.url}#historical-caption`);
    expect(response!.status()).toBe(200);
    expect((await response!.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "")).toContain("Historical example");
    const old = page.locator("#historical-caption");
    const historicalImage = old.getByRole("img", { name: pretitle, exact: true });
    await historicalImage.evaluate((img: HTMLImageElement) => img.decode());
    expect(await old.getByText("Historical example", { exact: true }).count()).toBe(1);
    expect((await old.innerText()).split("Historical example").length - 1).toBe(1);
    expect(await historicalImage.getAttribute("alt")).toBe(pretitle);
    expect(await old.getByText("Historical example", { exact: true }).evaluate((el) => getComputedStyle(el.closest("[id]")!).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    await historicalImage.click();
    const largerImage = page.getByRole("dialog", { name: "Historical figure", exact: true });
    expect(await largerImage.getByRole("img", { name: pretitle, exact: true }).evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth))).toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    await largerImage.waitFor({ state: "hidden" });
    expect(await old.getByRole("button", { name: "Enlarge figure: Historical figure" }).first().evaluate(el => document.activeElement === el)).toBe(true);
    await old.getByRole("button", { name: "Enlarge figure: Historical figure" }).first().click();
    const sourceRow = largerImage.getByRole("button", { name: "Source", exact: true });
    await sourceRow.click();
    const source = await largerImage.locator(".source-facts").innerText();
    for (const field of ["Image", "Captured", "revision", "Origin", "Grilling page"]) expect(source).toContain(field);
    expect(await largerImage.locator("time").getAttribute("datetime")).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(source).toMatch(/revision [a-f0-9]{12}\b/);
    await page.keyboard.press("Escape");
    await old.getByRole("list", { name: "Choices" }).getByRole("button", { name: /^Enlarge figure:/ }).click();
    const unknownDialog = page.getByRole("dialog");
    await unknownDialog.getByRole("button", { name: "Source", exact: true }).click();
    expect(await unknownDialog.getByText("unknown", { exact: true }).isVisible()).toBe(true);
    expect(await unknownDialog.getByText("Unrecorded example identity, theme, or viewport: unknown.", { exact: true }).isVisible()).toBe(true);
  } finally {
    await context.close();
  }
}, 120_000);

test("a narrow diagram paints each part in the colour that the wide drawing gives it", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Narrow colours"]);
  writeFileSync(join(root, "colours.mmd"), "flowchart TD\n  app[App] --> db[(Records)] --> old[Old copy]:::bad --> done[Done]\n");
  const { refs } = cli(["submit"], { version: 1, items: [
    { kind: "attachment", ref: "colours", type: "mermaid", caption: "Where records go", origin: "Mermaid source colours.mmd", path: "colours.mmd", focus: ["done"] },
    { kind: "result", ref: "map", shape: "document", title: "Records", sections: [{ heading: "Path", blocks: [{ prose: "One path." }, { figure: "colours" }] }] },
  ] });
  const page = await browser.newPage({ colorScheme: "light", viewport: { width: 880, height: 900 } });
  page.setDefaultTimeout(4000);
  try {
    await page.goto(`${opened.live.url}#${refs.map}`);
    const figure = page.getByRole("img", { name: "Where records go" });
    await figure.locator("svg").waitFor();
    const wide = await figure.evaluate(host => Object.fromEntries([...host.shadowRoot!.querySelectorAll(".pele-node")].map(node =>
      [node.textContent!.trim(), getComputedStyle(node.querySelector("rect, path, polygon")!).stroke])));
    await page.setViewportSize({ width: 400, height: 900 });
    await figure.getByRole("listitem").or(figure.locator("li")).first().waitFor();
    const narrow = await figure.locator("[data-figure-node]").evaluateAll(parts => Object.fromEntries(parts.map(part => [part.textContent!.trim(), getComputedStyle(part).borderTopColor])));
    for (const name of ["Records", "Old copy", "Done"]) expect([name, narrow[name]]).toEqual([name, wide[name]]);
    expect(new Set(["App", "Records", "Old copy", "Done"].map(name => narrow[name])).size).toBe(4);
  } finally { await page.close(); }
});
