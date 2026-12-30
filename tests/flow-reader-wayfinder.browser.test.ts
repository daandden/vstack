import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";
import { picked, question, round } from "./support/flow-page-fixture.ts";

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

test("a running Stage keeps the ticket dependencies at 400 px and leads with a live user action", async () => {
  const opened = publish([ticket("41", "resolved"), { ...ticket("42", "claimed", ["41"]), now: "checking links" }, ticket("43", "blocked", ["42"])]);
  const page = await browser.newPage({ viewport: { width: 880, height: 800 } });
  page.setDefaultTimeout(4000);
  try {
    const response = await page.goto(`${opened.live.url}#${opened.stage}`);
    expect(await response!.text()).toContain("after #42");
    const stage = page.getByRole("region", { name: "Wayfinder", exact: true });
    const graph = stage.getByRole("img");
    await graph.locator("svg").waitFor();
    expect(await graph.locator("tspan").allTextContents()).toContain("#42 · checking links");
    expect(await graph.locator(".pele-edge").count()).toBe(2);
    await actThroughReader(page, "Enlarge figure: Ticket dependencies", "press");
    const dialog = page.getByRole("dialog", { name: "Ticket dependencies" });
    await dialog.getByRole("img", { name: /checking links/ }).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 400, height: 800 });
    expect(await stage.innerText()).toMatch(/#41 · done[\s\S]*#42 · checking links · after #41[\s\S]*#43 · waits · after #42/);
    const { refs } = cli(["submit"], [
      { kind: "task", ref: "links", title: "Check links" },
      round(question("route")),
      { kind: "blocker", ref: "access", tasks: ["links"], text: "The drive is locked.",
        user: { title: "Unlock the drive", steps: ["Open Settings.", "Allow access."], tried: ["Restart failed."], safe: "Your work is saved." } },
    ]);
    await page.getByRole("status").filter({ hasText: "Stuck, and only you can fix it." }).waitFor();
    await actThroughReader(page, "Needs you · 2", "press");
    expect(await stage.getByRole("region", { name: "Unlock the drive" }).locator("ol li").allInnerTexts()).toEqual(["Open Settings.", "Allow access."]);
    expect(await stage.innerText()).toMatch(/Stuck since \d+ \w+ \d+:\d+[\s\S]*Restart failed.[\s\S]*Your work is saved.[\s\S]*Check links/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
    cli(["submit"], [{ kind: "blocker", blocker: refs.access, resolved: "Unlocked." }]);
    await page.getByRole("status").filter({ hasText: "You decide." }).waitFor();
    expect(await stage.getByText("Unlock the drive").count()).toBe(0);
  } finally { await page.close(); }
}, 20_000);

test("numbered checks and grouped answers open in place, retain focus and lead to the build timeline", async () => {
  const opened = cli(["open", "--status", "Testing.", "--goal", "Run the build.", "--skill", "implement-spec", "--title", "Publish"]);
  const questions = Array.from({ length: 22 }, (_, i) => question(`scope-${i + 1}`));
  const { refs } = cli(["submit"], [
    round(...questions), ...questions.map(q => picked(q.ref, "A")),
    ...[3, 1, 2, 4].map(number => ({ kind: "check", name: "Build checks", outcome: "failed", evidence: [`Log ${number}`], run: { number, passed: number, total: 8 } })),
    { kind: "check", ref: "latest", name: "Build checks", outcome: "pending", run: { number: 5, total: 8, allowed_by: "scope-22" } },
    { kind: "result", shape: "timeline", title: "Build timeline", ref: "steps", entries: [{ title: "Built the app", outcome: "noted" }] },
  ]);
  const page = await browser.newPage({ viewport: { width: 400, height: 600 } });
  page.setDefaultTimeout(5000);
  try {
    const response = await page.goto(`${opened.live.url}#${opened.stage}`);
    expect(await response!.text()).toContain("Show Q1 to Q17");
    await page.waitForFunction(() => "flowReaderAgent" in window);
    expect(await page.locator("main").innerText()).toMatch(/Check 5[\s\S]*allowed in Q22[\s\S]*Check 4[\s\S]*Show checks 1 to 3[\s\S]*best had 3 of 8/);
    expect(await page.getByRole("link", { name: /allowed in Q22/ }).getAttribute("href")).toBe(`#${refs["scope-22"]}`);
    expect(await page.getByRole("button", { name: /Show Q1 to Q17/ }).innerText()).toEndWith("17 answers");
    await actThroughReader(page, "Show checks 1 to 3", "setOpen", true);
    await actThroughReader(page, "Check 2", "setOpen", true);
    expect(await page.getByRole("region", { name: /Build checks, newest first/ }).getByText("Log 2", { exact: true }).isVisible()).toBe(true);
    await actThroughReader(page, "Show Q1 to Q17", "setOpen", true);
    const row = page.getByRole("button", { name: /Q2 Which scope-2/ });
    await row.press("Enter");
    const top = (await row.boundingBox())!.y;
    cli(["submit"], [
      { kind: "check", check: refs.latest, outcome: "passed", passed: 8, evidence: ["All passed."] },
      { kind: "status", sentence: "Done.", answers: { through: refs["scope-17"], result: "approved the scope" } },
    ]);
    await page.getByRole("button", { name: /17 answers: approved the scope/, expanded: true }).waitFor();
    expect(await row.getAttribute("aria-expanded")).toBe("true");
    expect(await row.evaluate(el => el === document.activeElement)).toBe(true);
    expect((await row.boundingBox())!.y).toBeCloseTo(top, 0);
    await actThroughReader(page, "Build timeline", "setOpen", true);
    await page.getByText("Built the app", { exact: true }).waitFor();
    await actThroughReader(page, "Build timeline", "setOpen", false);
    await page.goto(`${opened.live.url}#${refs.steps}`);
    await page.getByText("Built the app", { exact: true }).waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
  } finally { await page.close(); }
}, 20_000);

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
