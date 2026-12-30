import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { card, change, finish } from "./support/flow-page-fixture.ts";
import { editStoredFlow } from "./support/flow-store.ts";
import { actThroughReader } from "./support/reader-agent.ts";

const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");
const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-documents-")));
const home = join(root, "home");
const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const port = listener.port;
listener.stop(true);
function cli(args: string[], ...items: object[]) {
  const result = Bun.spawnSync([process.execPath, script, ...args, "--session", "documents", "--agent", "main", "--home", home], {
    cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
    stdin: items.length ? Buffer.from(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
  });
  if (result.exitCode) throw Error(result.stderr.toString());
  return JSON.parse(result.stdout.toString());
}
const open = (title: string) => cli(["open", "--title", title, "--goal", "Keep the design.", "--status", "Working.", "--skill", "to-spec"]);
const filler = (name: string) => Array.from({ length: 12 }, (_, i) => `${name} paragraph ${i + 1}.`).join("\n\n");
const spec = (extra: object = {}, last = "Nothing is lost.") => ({
  kind: "result", ref: "spec", shape: "document", label: "Spec", title: "Save a design", summary: "One file holds the design.",
  sections: [
    { heading: "Problem", blocks: [{ prose: filler("Problem") }] },
    { heading: "Steps", blocks: [{ list: Array.from({ length: 14 }, (_, i) => `Point ${i + 1}`) }, { code: "save design.fig", source: "save.sh:7" }] },
    { heading: "Rejected", blocks: [{ table: { columns: ["Idea", "Why not"], rows: [{ cells: ["rclone", "It **cannot** save there [@try]."] }] } },
      { code: "flowchart LR\n  a[Save] --> b[Check]", language: "mermaid" }] },
    { heading: "Result", blocks: [{ prose: `${filler("Result")}\n\n${last}` }] },
  ],
  citations: [{ ref: "try", source: "Local run" }], ...extra,
});
const why = change({ what: "the agent never saves twice.", why: "a second save changes the file." });
const focusedText = (page: Page) => page.evaluate(() => document.activeElement?.textContent?.trim());
const hash = (page: Page) => new URL(page.url()).hash;

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => {
  await browser?.close();
  try { cli(["host", "stop"]); } catch {}
  rmSync(root, { recursive: true, force: true });
});
async function reader(url: string, width = 880) {
  const page = await browser.newPage({ viewport: { width, height: 500 } });
  page.setDefaultTimeout(4000);
  await page.goto(url);
  await page.waitForFunction(() => "flowReaderAgent" in window);
  return page;
}

test("a corrected Document says what changed first, and its whole text returns the reader to the same place", async () => {
  const flow = open("Read a whole spec");
  const { spec: id, notes } = cli(["submit"], { ...spec({ ref: "notes" }), title: "Earlier notes" }, spec()).refs;
  cli(["submit"], spec({ revises: id, change: why }));
  const page = await reader(`${flow.live.url}#${id}`);
  const server = await browser.newPage({ javaScriptEnabled: false });
  const whole = page.locator(".whole-document");
  const link = page.getByRole("link", { name: "Read the whole spec", exact: true });
  const menu = page.getByRole("dialog", { name: "Contents", exact: true });
  try {
    await server.goto(flow.live.url);
    expect(await server.locator(`#${id}`).textContent()).toContain("What changed: the agent never saves twice.Why: a second save changes the file.");
    const card = page.locator(`#${id}`);
    expect(await card.innerText()).not.toContain("Problem paragraph 1.");
    const versions = page.getByRole("region", { name: "Earlier versions, do not use" });
    expect(await versions.innerText()).toMatch(/First version[\s\S]*· replaced/);
    await page.getByRole("button", { name: /^Earlier in this Stage/ }).click();
    await link.scrollIntoViewIfNeeded();
    await actThroughReader(page, "Read the whole spec", "press");
    await whole.waitFor();
    expect(await page.evaluate(() => scrollY)).toBe(0);
    expect(await card.isVisible()).toBe(false);
    expect(await page.locator(`#${notes}`).isVisible()).toBe(false);
    expect(await whole.getByRole("heading", { level: 3 }).allTextContents()).toEqual(["Problem", "Steps", "Rejected", "Result", "Citations"]);
    expect(await whole.getByRole("table").getByRole("row").allInnerTexts()).toEqual(["Idea\nWhy not", "rclone\nIt cannot save there [1]."]);
    expect((await whole.locator("figure.excerpt").innerText()).split(/\s+/)).toEqual(["save.sh:7", "7", "save", "design.fig"]);
    expect(await whole.getByText("Point 14").isVisible()).toBe(false);
    await actThroughReader(page, "Show the other 10 points", "setOpen", true);
    expect(await whole.getByText("Point 14").isVisible()).toBe(true);

    await page.keyboard.press("g");
    await menu.waitFor();
    expect(await menu.getByRole("link").allInnerTexts()).toEqual(["Problem", "Steps", "Rejected", "Result", "Citations"]);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    expect(await whole.isVisible()).toBe(true);
    await page.keyboard.press("g");
    await menu.getByRole("link", { name: "Result" }).focus();
    await page.keyboard.press("Enter");
    await menu.waitFor({ state: "hidden" });
    await page.waitForURL(`**/#${id}-s4`);
    expect(await page.locator(`#${id}-s4`).evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(60);
    await page.keyboard.press("g");
    await menu.getByRole("link", { name: "Result" }).and(page.locator("[aria-current]")).waitFor();
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });

    await whole.getByRole("button", { name: /^Enlarge figure/ }).click();
    const figure = page.getByRole("dialog", { name: "Rejected diagram 2" });
    await figure.waitFor();
    await page.keyboard.press("Escape");
    await figure.waitFor({ state: "hidden" });
    expect(await whole.isVisible()).toBe(true);

    await page.reload();
    await page.waitForFunction(() => "flowReaderAgent" in window);
    await whole.waitFor();
    await page.keyboard.press("Escape");
    await whole.waitFor({ state: "hidden" });
    expect(hash(page)).toBe(`#${id}`);

    await page.getByRole("button", { name: /^Earlier in this Stage/, expanded: false }).click();
    await link.scrollIntoViewIfNeeded();
    for (const back of ["key", "link"]) {
      const before = await link.evaluate(el => el.getBoundingClientRect().top);
      await link.focus();
      await page.keyboard.press("Enter");
      await whole.waitFor();
      await page.keyboard.press("j");
      if (back === "key") await page.keyboard.press("Escape");
      else await actThroughReader(page, "← back to what changed", "press");
      await whole.waitFor({ state: "hidden" });
      expect(await link.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(before, 0);
      expect(await focusedText(page)).toBe("›Read the whole spec");
      await page.getByRole("button", { name: /^Earlier in this Stage/, expanded: true }).waitFor();
    }
  } finally { await page.close(); await server.close(); }
}, 60_000);

test("a new version leaves a reader in the section they were reading", async () => {
  const flow = open("Read while it changes");
  const { spec: id } = cli(["submit"], spec()).refs;
  const page = await reader(`${flow.live.url}#${id}-s4`, 400);
  const section = page.locator(`#${id}-s4`);
  try {
    expect(await page.locator(".whole-document").count()).toBe(0);
    await page.keyboard.press("g");
    const menu = page.getByRole("dialog", { name: "Contents", exact: true });
    expect(await menu.getByRole("region", { name: "Spec", exact: true }).getByRole("link").allInnerTexts()).toEqual(["Problem", "Steps", "Rejected", "Result", "Citations"]);
    await page.keyboard.press("Escape");
    const top = await section.evaluate(el => el.getBoundingClientRect().top);
    cli(["submit"], spec({ revises: id, change: why }, "Every save is checked."));
    await page.getByText("Every save is checked.").waitFor();
    expect(await page.locator(".whole-document").isVisible()).toBe(true);
    expect(await section.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(top, 0);
    cli(["submit"], spec({ revises: id, change: why }, "A third version."));
    await page.getByText("A third version.").waitFor();
    expect(await section.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(top, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
    await page.keyboard.press("Escape");
    await page.locator(`#${id}`).getByText("What changed:").waitFor();
    expect(hash(page)).toBe(`#${id}`);
  } finally { await page.close(); }
}, 30_000);

test("a Document from an old Flow opens the same way without a change line, and its old links still work", async () => {
  const flow = open("Read an old spec");
  const first = cli(["submit"], spec({}, "The first ending."));
  const id = first.refs.spec;
  cli(["submit"], spec({ revises: id, change: why }, "The current ending."));
  editStoredFlow(home, flow.flow, state => { for (const r of [...state.results, ...state.history]) { delete r.changes; delete r.label; } });
  const page = await reader(`${flow.live.url}#${id}`);
  const whole = page.locator(".whole-document");
  try {
    const card = page.locator(`#${id}`);
    expect(await card.innerText()).toMatch(/One file holds the design\.\s+›\s*Read the whole document/);
    expect(await page.locator("main").innerText()).not.toMatch(/What changed|It added|Why:/);
    await page.getByRole("link", { name: "Read the whole document" }).click();
    await whole.getByText("The current ending.").waitFor();
    await actThroughReader(page, "← back to the stage", "press");
    await whole.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "First version", exact: true }).click();
    await page.getByRole("link", { name: "Read the whole first version", exact: true }).click();
    await whole.getByText("The first ending.").waitFor();
    expect(await whole.innerText()).toContain("Do not use this version. The second version replaced it.");
    for (const [old, text] of [[`${id}-s4-row`, "The current ending."], [`${id}-r1-s4`, "The first ending."], [`${id}-r1`, "The first ending."], [`${id}-changes-${first.revision}`, "The first ending."]] as const) {
      await page.goto("about:blank");
      await page.goto(`${flow.live.url}#${old}`);
      await whole.getByText(text).first().waitFor();
    }
    const compared = page.getByRole("region", { name: "Changes to Save a design" });
    await compared.locator("ins").getByText("current").waitFor();
    await page.keyboard.press("Escape");
    await card.waitFor();
  } finally { await page.close(); }
}, 30_000);

test("a revised finding names its new repair state, and many versions fold", async () => {
  const flow = open("Follow a repair");
  const saved = cli(["submit"], {
    kind: "result", ref: "review", shape: "review", title: "Saving can lose work",
    axes: [{ axis: "standards", status: "findings" }, { axis: "spec", status: "clean", reason: "Covered." }, { axis: "blast-radius", status: "skipped", reason: "No callers." }],
    entries: [{ ...card("save"), axis: "standards", location: "save.ts", repair: "not-started" }],
  });
  const repair = (state: string, reason: string) => cli(["submit"], { kind: "revise", result: saved.refs["review/save"], base: cli(["show"]).revision, set: { repair: state }, change: { why: reason } });
  repair("being-fixed", "the test is written.");
  const page = await reader(`${flow.live.url}#${saved.refs.review}`);
  const versions = page.getByRole("region", { name: "Earlier versions, do not use" });
  try {
    await page.getByText("“Finding save” is now being fixed.").waitFor();
    for (const n of [1, 2, 3, 4, 5]) repair(n % 2 ? "fixed" : "being-fixed", `run ${n} ended.`);
    await page.getByText("run 5 ended.").waitFor();
    expect(await versions.getByRole("button").filter({ visible: true }).allInnerTexts()).toEqual([
      ...["Sixth", "Fifth", "Fourth", "Third", "Second"].map(name => expect.stringContaining(`${name} version`)), expect.stringContaining("Show 1 older version"),
    ]);
    await actThroughReader(page, "Sixth version", "setOpen", true);
    await versions.getByText("“Finding save” is now being fixed.").filter({ visible: true }).waitFor();
    cli(["submit"], finish());
    await page.getByRole("button", { name: "Sixth version", expanded: true }).waitFor();
  } finally { await page.close(); }
}, 30_000);

test("an earlier version opens in the layout of its own kind, whatever the Result is now", async () => {
  const flow = open("Change the kind");
  const found = { kind: "result", ref: "notes", shape: "cards", title: "Loose notes", entries: [card("scope")] };
  const { notes, plan } = cli(["submit"], found, { ...spec({ ref: "plan" }), title: "Written plan" }).refs;
  cli(["submit"], { ...spec({ revises: notes, change: why }), title: "Notes as a spec" }, { ...found, ref: "cards", revises: plan, title: "Plan as cards", change: why });
  const page = await reader(`${flow.live.url}#${notes}-r1`);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.getByRole("heading", { name: "Loose notes", exact: true }).waitFor();
    await page.getByRole("button", { name: /Finding scope/ }).or(page.getByRole("heading", { name: /Finding scope/ })).first().waitFor();
    expect(await page.getByText("Do not use this version.").isVisible()).toBe(true);
    await page.goto(`${flow.live.url}#${notes}-r1-e1`);
    await page.locator(`#${notes}-r1-e1`).waitFor();
    await page.goto(`${flow.live.url}#${notes}-whole`);
    await page.getByRole("heading", { name: "Notes as a spec", exact: true }).waitFor();
    await page.goto(`${flow.live.url}#${plan}-r1`);
    await page.locator(`#${plan}-r1`).getByText("Problem paragraph 1.").waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 30_000);
