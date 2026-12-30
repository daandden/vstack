import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";

const SCRIPT = join(import.meta.dir, "..", "plugin/skills/flow-page/scripts/flow-page.ts");
const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-wayfinder-")));
const home = join(root, "home");
mkdirSync(home);
const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const port = socket.port;
socket.stop(true);
function cli(args: string[], items?: object[]) {
  const p = Bun.spawnSync([process.execPath, SCRIPT, ...args, "--home", home, "--session", "wayfinder", "--agent", "main"], {
    cwd: root, env: { ...ENV, VSTACK_FLOW_PORT: String(port), HOME: join(root, "default-home") },
    stdin: items ? new TextEncoder().encode(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
  });
  if (p.exitCode) throw new Error(p.stderr.toString());
  return JSON.parse(p.stdout.toString());
}
const ticket = (id: string, state = "frontier", blockers: string[] = [], title = `Decide ${id}`) => ({ id, title, url: `https://tracker.example.test/issues/${id}`, state, blockers });
const publish = (tickets: object[]) => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "wayfinder", "--title", "Wayfinder ticket graph"]);
  cli(["submit", "--flow", opened.flow, "--stage", opened.stage], [{ kind: "wayfinder", tickets }]);
  return opened;
};
let browser: Browser;
beforeAll(async () => { browser = await chromium.launch({ headless: true }); });
afterAll(async () => {
  await browser?.close();
  try { cli(["host", "stop"]); } catch {}
  rmSync(root, { recursive: true, force: true });
});

test("the Overview draws ticket dependencies and opens the tracker from the enlarged map", async () => {
  const tickets = [ticket("scope", "resolved"), ticket("storage", "frontier", ["scope"]), ticket("reader", "blocked", ["storage", "scope"]), ticket("auth", "claimed"), ticket("billing", "out-of-scope")];
  const opened = publish(tickets);
  const context = await browser.newContext();
  try {
    await context.route("https://tracker.example.test/**", (route) => route.fulfill({ body: "Ticket opened", contentType: "text/plain" }));
    const page = await context.newPage();
    await page.goto(opened.live.url);
    await page.getByRole("navigation", { name: "Flow navigation", exact: true }).waitFor();
    const figure = page.getByRole("figure", { name: "Tickets · 5" });
    const image = figure.getByRole("img", { name: /Tickets and what blocks what/ });
    await image.locator("svg").waitFor();
    expect(await image.locator("text").allTextContents()).toContain("Decide storage");
    await image.click();
    const pane = page.getByRole("dialog", { name: "Ticket map" });
    await pane.waitFor({ timeout: 3000 });
    await actThroughReader(page, "Zoom figure", "setPressed", true);
    await pane.getByRole("img", { name: "Figure position" }).waitFor();
    expect(await pane.getByRole("listitem").filter({ hasText: "Decide reader" }).innerText()).toContain("Blocked by storage, scope");
    await pane.getByRole("link", { name: "Decide storage" }).focus();
    const popup = context.waitForEvent("page");
    await page.keyboard.press("Enter");
    const tracker = await popup;
    await tracker.waitForLoadState();
    expect(tracker.url()).toBe(tickets[1]!.url);
    await tracker.close();
    await page.bringToFront();
    await page.keyboard.press("Escape");
    const ordinary = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "No map"]);
    await page.goto(ordinary.live.url);
    await page.getByRole("navigation", { name: "Flow navigation", exact: true }).waitFor();
    expect(await page.getByRole("figure", { name: /Tickets ·/ }).count()).toBe(0);
  } finally { await context.close(); }
}, 120_000);

test("local ticket paths are selectable text and Enter does not navigate", async () => {
  const url = ".scratch/storage/issues/01-storage.md";
  const opened = publish([ticket("scope"), { ...ticket("storage"), url }, ticket("reader")]);
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(opened.live.url);
    await page.getByRole("navigation", { name: "Flow navigation", exact: true }).waitFor();
    await page.getByRole("button", { name: "Enlarge figure: Ticket map" }).click();
    const local = page.getByRole("dialog").getByRole("listitem").filter({ hasText: url });
    expect(await local.isVisible()).toBe(true);
    expect(await local.getByRole("link").count()).toBe(0);
  } finally { await context.close(); }
}, 120_000);

test("live map revisions preserve a retained ticket selection and update the figure", async () => {
  const opened = publish([ticket("scope"), ticket("storage"), ticket("reader")]);
  const submit = (tickets: object[]) => cli(["submit", "--flow", opened.flow, "--stage", opened.stage], [{ kind: "wayfinder", tickets }]);
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(opened.live.url);
    await page.getByRole("navigation", { name: "Flow navigation", exact: true }).waitFor();
    const trigger = page.getByRole("button", { name: "Enlarge figure: Ticket map" });
    await trigger.click();
    const map = page.getByRole("dialog", { name: "Ticket map" });
    const storage = map.getByRole("link", { name: "Decide storage" });
    await storage.focus();
    submit([ticket("scope", "resolved"), ticket("storage"), ticket("reader")]);
    await map.getByRole("listitem").filter({ hasText: "Decide scope · Resolved" }).waitFor();
    expect(await storage.evaluate((el) => document.activeElement === el)).toBe(true);

    submit([ticket("scope"), ticket("reader")]);
    await storage.waitFor({ state: "detached" });
    await page.keyboard.press("Escape");
    await map.waitFor({ state: "hidden" });
    await page.getByRole("navigation", { name: "Flow navigation", exact: true }).locator('a[href="#overview"]').focus();
    const focus = await page.evaluateHandle(() => document.activeElement);
    submit([ticket("after-close")]);
    await page.getByRole("img", { name: /Tickets and what blocks what/ }).locator("text").filter({ hasText: "Decide after-close" }).waitFor();
    expect(await page.evaluate((el) => document.activeElement === el, focus)).toBe(true);
    await focus.dispose();
  } finally { await context.close(); }
}, 120_000);

test("empty and single-ticket maps stay readable at 320px and with enlarged text", async () => {
  const long = "Compare privacy boundaries for enterprise workspace synchronisation and retained investigation evidence ".repeat(8);
  for (const tickets of [[], [ticket("privacy", "frontier", [], long)]]) {
    const opened = publish(tickets);
    const context = await browser.newContext({ viewport: { width: 320, height: 800 }, colorScheme: "dark", reducedMotion: "reduce" });
    try {
      const page = await context.newPage();
      await page.goto(opened.live.url);
      await page.getByRole("navigation", { name: "Flow navigation", exact: true }).waitFor();
      await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
      const pane = page.getByRole("figure", { name: /^Tickets ·/ });
      if (!tickets.length) expect(await pane.getByText("No tickets charted yet.").isVisible()).toBe(true);
      else {
        await pane.getByRole("button", { name: "Enlarge figure: Ticket map" }).click();
        const node = page.getByRole("dialog").getByRole("link", { name: long.trim(), exact: true });
        expect((await node.innerText()).trim()).toBe(long.trim());
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.keyboard.press("Escape");
    } finally { await context.close(); }
  }
}, 120_000);

test("a large ticket graph pans on both axes without moving the page's selection", async () => {
  const tickets = Array.from({ length: 1000 }, (_, i) => ticket(`decision-${i}`, i < 4 ? "blocked" : "frontier", i < 4 ? [`decision-${i + 1}`] : []));
  const opened = publish(tickets);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    await page.goto(opened.live.url);
    const pane = page.getByRole("figure", { name: "Tickets · 1000" }).getByRole("img");
    await pane.locator("svg").waitFor();
    await pane.focus();
    await pane.evaluate((el) => { el.scrollTop = 0; el.scrollLeft = 0; });
    const before = await page.evaluate(() => ({ hash: location.hash, selected: document.activeElement?.textContent }));
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    const scroll = await pane.evaluate((el) => ({ x: el.scrollLeft, y: el.scrollTop }));
    expect(scroll.x).toBeGreaterThan(0);
    expect(scroll.y).toBeGreaterThan(0);
    expect(await page.evaluate(() => ({ hash: location.hash, selected: document.activeElement?.textContent }))).toEqual(before);
  } finally { await context.close(); }
}, 120_000);
