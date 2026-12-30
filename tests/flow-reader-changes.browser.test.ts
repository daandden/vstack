import { setReaderTheme } from "./support/reader-layout.ts";
import { expect, test } from "bun:test";
import { repoKey } from "../plugin/skills/vstack-tmp/scripts/scratch.ts";
import { decisionBrief } from "./support/decision-brief.ts";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { ENV } from "./support/fixture.ts";

const SCRIPT = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");
type Receipt = { flow: string; stage: string; revision: number; refs: Record<string, string>; live: { url: string } };
const doc = (ref: string, title = ref) => ({ kind: "result", ref, shape: "document", title, sections: [{ heading: "Evidence", blocks: [{ prose: `Recorded evidence for ${title}.` }] }] });
const question = (ref: string) => ({ ref, title: "Choose the recovery route", brief: decisionBrief("the recovery route"), description: "Which route should we use?", needs: [{ need: "Understand the route", kind: "prose" }], options: [
  { label: "Keep", does: "Keeps the route", gains: ["Stable"], costs: ["No change"] },
  { label: "Change", does: "Changes the route", gains: ["New route"], costs: ["Work"] },
] });

async function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-changes-")));
  const home = join(root, "home");
  mkdirSync(home);
  const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = socket.port;
  socket.stop(true);
  function cli(args: string[], items?: unknown[]): Receipt {
    const result = Bun.spawnSync([process.execPath, SCRIPT, ...args, "--home", home, "--session", "01a1cad3-9dfc-7048-b4e0-099d559a9c69", "--agent", "Impl475"], {
      cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
      stdin: items ? new TextEncoder().encode(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (result.exitCode !== 0) throw new Error(`flow-page ${args.join(" ")}: ${result.stdout} ${result.stderr}`);
    return JSON.parse(result.stdout.toString()) as Receipt;
  }
  const browser = await chromium.launch({ headless: true });
  return { root, home, cli, browser, async close() { await browser.close(); cli(["host", "stop"]); rmSync(root, { recursive: true, force: true }); } };
}

const index = (page: Page) => page.getByRole("navigation", { name: "Changed since you last looked", exact: true });
const links = (page: Page) => index(page).getByRole("link").evaluateAll(elements => elements.map(el => el.getAttribute("href")));
const changeButtons = (page: Page) => index(page).getByRole("listitem").getByRole("button", { name: / (new|revised)( · Historical)?$/ });
const order = (page: Page) => page.locator("[data-reading]").evaluateAll(elements => elements.map(el => ({ id: el.getAttribute("data-reading"), position: el.getAttribute("data-position"), historical: el.hasAttribute("data-historical") })));
async function capture(page: Page, name: string) {
  const proof = process.env.FLOW_READER_EVIDENCE;
  if (!proof) return;
  mkdirSync(proof, { recursive: true });
  await page.screenshot({ path: join(proof, `${name}.png`), fullPage: true });
  writeFileSync(join(proof, `${name}.aria.txt`), await page.locator("body").ariaSnapshot());
}

test("an uncovered blocker is the oldest Needs you item until an open question covers it", async () => {
  const f = await fixture();
  try {
    const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Recover the service"]);
    const { refs } = f.cli(["submit"], [
      { kind: "task", ref: "recover", title: "Restart the service" },
      { kind: "blocker", ref: "route", text: "Choose a recovery route first.", tasks: ["recover"] },
    ]);
    const page = await f.browser.newPage();
    page.setDefaultTimeout(4000);
    await page.goto(`${opened.live.url}#${opened.stage}`);
    const pill = page.getByRole("button", { name: "Needs you · 1", exact: true });
    await pill.waitFor();
    const act = (name: string, action: "press" | "setOpen") => page.evaluate(async ({ name, action }) => {
      const agent = (window as unknown as { flowReaderAgent: ReturnType<typeof import("@ui-sdk/vue/agent").createAgent> }).flowReaderAgent;
      const entry = agent.snapshot().find(e => e.label?.startsWith(name));
      if (!entry) throw new Error(`The reader bridge cannot find ${name}`);
      return (await agent.act({ steps: [{ ref: entry.ref, action, ...(action === "setOpen" ? { args: [true] } : {}) }] })).ok;
    }, { name, action });
    expect(await act("Needs you · 1", "press")).toBe(true);
    expect(new URL(page.url()).hash).toBe(`#${refs.route}`);
    const overview = page.getByRole("region", { name: "Overview", exact: true });
    await overview.getByRole("link", { name: "Restart the service" }).waitFor();
    expect(await overview.getByRole("button", { name: /^Restart the service.*blocked/ }).getAttribute("aria-expanded")).toBe("true");
    await page.keyboard.press("g");
    const contents = page.getByRole("dialog", { name: "Contents", exact: true });
    await contents.getByRole("link", { name: "Needs you 1", exact: true }).click();
    await overview.getByRole("link", { name: "Restart the service" }).waitFor();
    expect(await act("Progress", "setOpen")).toBe(true);
    await overview.getByRole("region", { name: "Authored progress" }).getByText("Restart the service", { exact: true }).waitFor();
    const asked = f.cli(["submit"], [{ kind: "round", now: "Recovery waits for the route.", questions: [
      { ...question("choice"), clears: refs.route },
    ] }]);
    const queue = overview.getByRole("region", { name: "Needs you · 1", exact: true });
    await queue.getByText("unblocks 1 task", { exact: false }).waitFor();
    expect(await queue.getByText("Choose a recovery route first.").count()).toBe(0);
    await page.keyboard.press("g");
    expect(await contents.getByRole("link", { name: "Needs you 1", exact: true }).isVisible()).toBe(true);
    expect(await contents.getByRole("link", { name: /Choose a recovery route first|Choose the recovery route/ }).count()).toBe(0);
    await page.keyboard.press("Escape");
    expect(await act("Q1 Choose the recovery route", "setOpen")).toBe(true);
    await queue.getByRole("link", { name: /Open Q1/ }).waitFor();
    expect(await queue.getByRole("link", { name: "Restart the service" }).getAttribute("href")).toBe(`#${refs.recover}`);
    expect(await pill.isVisible()).toBe(true);
    expect(await act("Open Q1 in Implement", "press")).toBe(true);
    expect(new URL(page.url()).hash).toBe(`#${asked.refs.choice}`);
    f.cli(["submit"], [{ kind: "answer", question: asked.refs.choice, response: { status: "answered", picks: ["A"] } }]);
    const remaining = page.getByRole("button", { name: "Needs you · 1", exact: true });
    await remaining.waitFor();
    await page.getByText("You: Keep", { exact: true }).first().waitFor({ state: "attached" });
    await remaining.click();
    await queue.getByText("Choose a recovery route first.").first().waitFor();
    expect(new URL(page.url()).hash).toBe(`#${refs.route}`);
    expect(await overview.getByRole("heading", { name: /Decided · 1 question/ }).isVisible()).toBe(true);
    expect(await act("Q1 Choose the recovery route", "setOpen")).toBe(true);
    await overview.getByRole("link", { name: "Open Q1 in its Stage →" }).waitFor();
  } finally { await f.close(); }
});

test("covering questions count only the tasks recorded on each blocker", async () => {
  const f = await fixture();
  try {
    const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Recover both services"]);
    const { refs } = f.cli(["submit"], [
      { kind: "task", ref: "database", title: "Restore the database" },
      { kind: "task", ref: "search", title: "Rebuild the search index" },
      { kind: "blocker", ref: "storage", text: "Choose where the restored data goes.", tasks: ["database", "search"] },
      { kind: "blocker", ref: "owner", text: "Choose who reviews the run." },
      { kind: "round", now: "The recovery plan is ready.", questions: [
        { ...question("destination"), title: "Where should the restored data go?", clears: "storage" },
      ] },
    ]);
    f.cli(["submit"], [
      { kind: "round", now: "The review still needs an owner.", questions: [
        { ...question("reviewer"), title: "Who should review the run?", clears: refs.owner },
      ] },
    ]);
    const page = await f.browser.newPage();
    await page.goto(opened.live.url);
    const queue = page.getByRole("region", { name: "Needs you · 2", exact: true });
    const destination = queue.getByRole("button", { name: /Where should the restored data go/ });
    const reviewer = queue.getByRole("button", { name: /Who should review the run/ });
    expect(await destination.innerText()).toContain("unblocks 2 tasks");
    expect(await reviewer.innerText()).toContain("clears a blocker");
    await reviewer.click();
    const ownerRow = queue.getByRole("listitem").filter({ hasText: "Who should review the run?" });
    expect(await ownerRow.getByRole("link").allTextContents()).toEqual(["Open Q2 in Implement →"]);
    expect(await queue.getByRole("listitem").count()).toBe(2);
    expect(await page.getByRole("button", { name: "Needs you · 2", exact: true }).isVisible()).toBe(true);
    await destination.click();
    expect(await queue.getByRole("link", { name: "Restore the database" }).getAttribute("href")).toBe(`#${refs.database}`);
    const index = queue.getByRole("link", { name: "Rebuild the search index" });
    await index.click();
    expect(new URL(page.url()).hash).toBe(`#${refs.search}`);
    await page.getByRole("region", { name: "Authored progress" }).getByRole("button", { name: /Rebuild the search index.*blocked/ }).waitFor();
  } finally { await f.close(); }
});

test("Overview labels a blocked task and groups waiting items under its Contents section", async () => {
  const f = await fixture();
  try {
    const flow = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Recover the service"]);
    f.cli(["submit"], [
      { kind: "task", ref: "restart", title: "Restart the service" },
      { kind: "blocker", text: "Supply the service credentials.", tasks: ["restart"] },
      { kind: "round", now: "Restoration is ready.", questions: [question("route")] },
    ]);
    const page = await f.browser.newPage();
    await page.goto(flow.live.url);
    const needs = page.getByRole("region", { name: "Needs you · 2" });
    const design = [];
    for (const theme of ["Light", "Dark"]) {
      await setReaderTheme(page, theme);
      await page.getByRole("button", { name: "Contents", exact: true }).click();
      const menu = page.getByRole("dialog", { name: "Contents", exact: true });
      await menu.waitFor();
      design.push({ theme, blockedTaskLabel: await needs.getByRole("button", { name: /Restart the service.*blocked/ }).count(),
        waitingLinks: (await menu.getByRole("link").allTextContents()).filter(label => /Needs you|waiting/.test(label)) });
      await page.keyboard.press("Escape");
    }
    expect(design).toEqual(["Light", "Dark"].map(theme => ({ theme, blockedTaskLabel: 1, waitingLinks: ["Needs you2"] })));
    await needs.getByRole("button", { name: /Restart the service.*blocked/ }).press("Enter");
    await needs.getByText("Supply the service credentials.", { exact: true }).waitFor();
  } finally { await f.close(); }
});

test("Progress keeps task evidence reachable without chevrons and Assumed picks use secondary ink", async () => {
  const f = await fixture();
  try {
    const flow = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Recover the service"]);
    const { refs } = f.cli(["submit"], [
      { kind: "task", ref: "run", title: "Check recovered requests", state: "done", evidence: ["All requests succeeded."] },
      { kind: "assumed", ref: "pick", decision: "Keep the same route", pick: "Use the existing route.", why: "All requests succeeded." },
      { kind: "round", now: "Check the route.", questions: [question("check")] },
      { kind: "answer", question: "check", response: { status: "answered", picks: ["A"] } },
    ]);
    f.cli(["submit"], [
      { kind: "round", now: "The earlier route needs a new check.", questions: [{ ...question("new-route"), reopens: refs.pick, reopened_by_answer: refs.check }] },
      { kind: "answer", question: "new-route", response: { status: "answered", picks: ["A"] } },
    ]);
    const page = await f.browser.newPage();
    await page.goto(`${flow.live.url}#${refs.run}`);
    const progress = page.getByRole("region", { name: "Authored progress" });
    const task = progress.getByRole("button", { name: /Check recovered requests/ });
    await progress.getByText("All requests succeeded.", { exact: true }).waitFor();
    await page.getByRole("button", { name: /^1 decision the agent made/ }).click();
    const decision = page.getByRole("link", { name: "D1 Keep the same route", exact: true });
    const label = page.getByRole("heading", { name: /^Decided ·/ });
    const design = [];
    for (const theme of ["Light", "Dark"]) {
      await setReaderTheme(page, theme);
      design.push({ theme,
        visibleChevron: await task.locator('.i-lucide-chevron-right').isVisible(),
        secondaryInk: await decision.evaluate(el => getComputedStyle(el).color) === await label.evaluate(el => getComputedStyle(el).color),
        reopenedDot: await decision.locator("..").getByText("reopened in Q2", { exact: true }).locator(".state-dot").isVisible(),
      });
    }
    expect(design).toEqual(["Light", "Dark"].map(theme => ({ theme, visibleChevron: false, secondaryInk: true, reopenedDot: true })));
  } finally { await f.close(); }
});

test("returning readers find new and revised blocks in place without authoring or inventing historical publication order", async () => {
  const f = await fixture();
  const context = await f.browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const historical = join(f.home, ".vstack", "tmp", repoKey(f.root), "visit-history");
    mkdirSync(historical, { recursive: true });
    writeFileSync(join(historical, "page.jsonl"), [
      { type: "page", id: "page", title: "Returning reader" },
      { type: "stage", id: "first", skill: "grill-me", state: "in-progress", order: 1 },
      { type: "round", id: "r1", stage: "first", time: "2026-10-28T20:09:59+07:00", session: 1, round: 1 },
      { type: "question", id: "old-question", round: "r1", q: 1, title: "Historical route?", description: "Pick one. The earlier notes cover the alternative.", options: [{ label: "A. Keep", does: "Keeps it", gains: ["Stable"], costs: ["None"] }] },
    ].map(row => JSON.stringify(row)).join("\n") + "\n");
    const opened = f.cli(["migrate", historical]);
    const stage = f.cli(["open", "--status", "Reviewing the change.", "--flow", opened.flow, "--skill", "research"]);
    const submit = (items: unknown[], target = stage.stage) => f.cli(["submit", "--flow", opened.flow, "--stage", target], items);
    const seed = submit([doc("report", "Recovery evidence"), { kind: "round", now: "The recovery report is ready to review.", questions: [question("route")] }, doc("unchanged", "Untouched evidence")]);
    let page = await context.newPage();
    await page.goto(`${opened.live.url}#overview`);
    const decisions = page.getByRole("region", { name: "Needs you · 2" });
    const historicalRow = decisions.getByRole("listitem").filter({ hasText: "Historical route?" });
    await historicalRow.getByRole("button").click();
    await historicalRow.getByText("Pick one.", { exact: true }).waitFor();
    expect(await historicalRow.getByText("The earlier notes cover the alternative.", { exact: false }).count()).toBe(0);
    expect(await historicalRow.locator("time").count()).toBe(0);
    expect(await historicalRow.getByRole("link").getAttribute("href")).toBe("#old-question");
    await index(page).getByText("First visit", { exact: false }).waitFor();
    expect(await links(page)).toEqual([]);
    const historicalRowOrder = { id: "old-question", historical: true, position: null };
    const report = { id: seed.refs.report!, historical: false, position: "1" };
    const route = { id: seed.refs.route!, historical: false, position: "2" };
    const unchanged = { id: seed.refs.unchanged!, historical: false, position: "3" };
    expect(await order(page)).toEqual([historicalRowOrder, route, report, unchanged]);
    const beforeViewing = f.cli(["show", "--flow", opened.flow]);
    await capture(page, "first-visit");
    await page.close();
    page = await context.newPage();
    await page.goto(`${opened.live.url}#overview`);
    await index(page).waitFor({ state: "hidden" });
    expect(await links(page)).toEqual([]);
    expect(f.cli(["show", "--flow", opened.flow])).toEqual(beforeViewing);
    await page.close();

    const longTitle = "Recovery evidence for operations/worker/recovery/confirm-all-queued-customer-requests-completed-without-retries and customer-feedback-from-enterprise-onboarding";
    const changed = submit([
      { ...doc("updated", "Recovery evidence, revised"), revises: seed.refs.report },
      doc("new", longTitle),
      { kind: "answer", question: seed.refs.route, response: { status: "answered", picks: ["B"] } },
    ]);
    submit([{ kind: "answer", question: "old-question", response: { status: "answered", picks: ["A"] } }], "first");
    const authored = f.cli(["show", "--flow", opened.flow]);
    page = await context.newPage();
    await page.goto(`${opened.live.url}#overview`);
    await index(page).getByRole("button", { name: /Recovery evidence, revised/ }).waitFor();
    expect(await changeButtons(page).count()).toBe(3);
    expect(await links(page)).toEqual([]);
    await index(page).getByRole("button", { name: "1 more" }).click();
    expect(await changeButtons(page).count()).toBe(4);
    expect(await changeButtons(page).first().innerText()).toContain("Historical");
    expect(await changeButtons(page).first().innerText()).not.toContain("new");
    expect(await changeButtons(page).last().innerText()).toContain("new");
    expect(await order(page)).toEqual([
      historicalRowOrder, report, route, unchanged, { id: changed.refs.new!, historical: false, position: "4" },
    ]);
    const destinations = ["#old-question", `#${seed.refs.report}-changes-${seed.revision}`, `#${seed.refs.route}`, `#${changed.refs.new}`];
    for (const [i, href] of destinations.entries()) {
      const row = changeButtons(page).nth(i);
      const before = page.url();
      await row.press("Enter");
      expect(page.url()).toBe(before);
      await index(page).locator(`a[href="${href}"]`).press("Enter");
      const target = page.locator(href);
      await target.waitFor();
      expect(await target.count()).toBe(1);
      expect(new URL(page.url()).hash).toBe(href);
      await page.getByRole("navigation", { name: "Flow navigation" }).getByRole("link", { name: "Returning reader", exact: true }).click();
      await row.press("Enter");
    }
    await page.goto(`${opened.live.url}#${seed.refs.report}`);
    const revisions = page.locator(`#${seed.refs.report}`);
    if (!await revisions.getByRole("link", { name: "Open revision 1 →" }).isVisible()) await revisions.getByRole("button", { name: /^Compare revisions/ }).click();
    await revisions.getByRole("link", { name: "Open revision 1 →" }).click();
    expect(await page.locator(`#${seed.refs.report}-r1`).getByRole("heading", { name: "Recovery evidence", exact: true }).isVisible()).toBe(true);
    await page.getByRole("navigation", { name: "Flow navigation" }).getByRole("link", { name: "Returning reader", exact: true }).click();
    for (const theme of ["Light", "Dark"]) {
      await setReaderTheme(page, theme);
      for (const width of [320, 1280, 2560]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await capture(page, `return-${theme.toLowerCase()}-${width}`);
      }
    }
    await page.setViewportSize({ width: 320, height: 900 });
    await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await capture(page, "return-text-growth-proxy");
    expect(f.cli(["show", "--flow", opened.flow])).toEqual(authored);
    const fresh = await f.browser.newContext();
    const independent = await fresh.newPage();
    await independent.goto(`${opened.live.url}#overview`);
    await index(independent).getByText("First visit", { exact: false }).waitFor();
    expect(await links(independent)).toEqual([]);
    await fresh.close();
    await page.reload();
    await index(page).waitFor({ state: "hidden" });
    expect(await links(page)).toEqual([]);
    expect(f.cli(["show", "--flow", opened.flow])).toEqual(authored);
  } finally { await context.close(); await f.close(); }
}, 120_000);

test("the live visit index handles one and a thousand new blocks without duplicating their targets", async () => {
  const f = await fixture();
  const context = await f.browser.newContext({ viewport: { width: 320, height: 900 } });
  try {
    const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Large returning visit"]);
    const page = await context.newPage();
    await page.goto(`${opened.live.url}#overview`);
    await index(page).getByText("First visit", { exact: false }).waitFor();
    await page.reload();
    await index(page).waitFor({ state: "hidden" });
    const first = f.cli(["submit"], [doc("single", "One new finding")]);
    await changeButtons(page).getByText("One new finding", { exact: true }).waitFor();
    await changeButtons(page).press("Enter");
    expect(await links(page)).toEqual([`#${first.refs.single}`]);
    await changeButtons(page).press("Enter");
    const rest = f.cli(["submit"], Array.from({ length: 999 }, (_, i) => doc(`finding-${i}`, `Finding ${i + 2}`)));
    await index(page).getByRole("button", { name: "997 more" }).click();
    const last = index(page).getByRole("button", { name: /^Finding 1000 new$/ });
    await last.waitFor();
    expect(await changeButtons(page).count()).toBe(1000);
    await last.click();
    await index(page).getByRole("link", { name: /^Open entry/ }).click();
    expect(await page.locator(`#${rest.refs["finding-998"]}`).isVisible()).toBe(true);
    expect(await page.locator(`[data-reading="${rest.refs["finding-998"]}"]`).count()).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  } finally { await context.close(); await f.close(); }
}, 120_000);
