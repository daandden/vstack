import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { cards, card, finish, picked, question, round } from "./support/flow-page-fixture.ts";
import { editStoredFlow } from "./support/flow-store.ts";
import { actThroughReader } from "./support/reader-agent.ts";

const SCRIPT = join(import.meta.dir, "..", "plugin/skills/flow-page/scripts/flow-page.ts");
const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-overview-")));
const home = join(root, "home");
mkdirSync(home);
const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const port = socket.port;
socket.stop(true);
function cli(args: string[], ...items: object[]) {
  const p = Bun.spawnSync([process.execPath, SCRIPT, ...args, "--home", home, "--session", "overview", "--agent", "main"], {
    cwd: root, env: { ...ENV, VSTACK_FLOW_PORT: String(port), HOME: join(root, "default-home") },
    stdin: items.length ? new TextEncoder().encode(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
  });
  if (p.exitCode) throw new Error(p.stderr.toString());
  return JSON.parse(p.stdout.toString());
}
const open = (skill: string, title: string) => cli(["open", "--status", "Working.", "--goal", "Search old notes.", "--skill", skill, "--title", title]);
const next = (flow: string, skill: string, ...args: string[]) => cli(["open", "--status", "Working.", "--flow", flow, "--skill", skill, ...args]);
const ticket = (id: string, title: string, state = "frontier", blockers: string[] = [], extra = {}) => ({ id, title, url: `https://tracker.example.test/${id}`, state, blockers, ...extra });
const section = (page: Page, name: string) => page.locator("#overview").getByRole("region", { name, exact: true });
const text = async (page: Page, name: string) => (await section(page, name).innerText()).replace(/\s+/g, " ").trim();
let browser: Browser;
beforeAll(async () => { browser = await chromium.launch({ headless: true }); });
afterAll(async () => {
  await browser?.close();
  try { cli(["host", "stop"]); } catch {}
  rmSync(root, { recursive: true, force: true });
});

test("only a later visit lists what changed, with the new state of each ticket and task", async () => {
  const opened = open("to-spec", "Return to a task");
  const { spec } = cli(["submit"], cards("spec", card("scope")), { kind: "stage", state: "finished", result: "ready" }).refs;
  next(opened.flow, "implement-spec");
  const tickets = [ticket("7", "Index notes", "claimed"), ticket("8", "Show matches", "blocked", ["7"])];
  const { refs } = cli(["submit"], { kind: "wayfinder", tickets }, { kind: "task", ref: "docs", title: "Write the guide", state: "active" });
  const context = await browser.newContext({ viewport: { width: 880, height: 700 } });
  try {
    const visit = async () => {
      const page = await context.newPage();
      page.setDefaultTimeout(4000);
      await page.goto(opened.live.url);
      await page.waitForFunction(() => "flowReaderAgent" in window);
      await section(page, "Where it stands").waitFor();
      return page;
    };
    const news = "New since you last looked";
    for (const _ of ["first visit", "nothing changed"]) {
      const page = await visit();
      expect(await section(page, news).count()).toBe(0);
      expect(await page.locator("#overview").innerText()).not.toContain("First visit");
      await page.close();
    }
    cli(["submit"], { kind: "wayfinder", tickets: [{ ...tickets[0], state: "resolved" }, { ...tickets[1], state: "claimed" }] },
      { kind: "task", task: refs.docs, state: "done", evidence: ["The guide is saved."] },
      { ...cards("spec-2", card("scope")), title: "The search now reads old notes" }, { kind: "corrects", target: spec, replacement: "spec-2", reason: "Old notes were missing." });
    const page = await visit();
    await section(page, news).waitFor();
    expect(await text(page, news)).toBe(`${news} The search now reads old notes Cards corrected → Index notes is done #7 → Show matches is in progress #8 → Write the guide done →`);
    expect(await page.getByRole("link", { name: "#7 →" }).getAttribute("href")).toBe("https://tracker.example.test/7");
    await actThroughReader(page, "done →", "press");
    await page.getByRole("region", { name: "Authored progress" }).getByText("The guide is saved.").waitFor();
    expect(new URL(page.url()).hash).toBe(`#${refs.docs}`);
    await page.close();
    const again = await visit();
    expect(await section(again, news).count()).toBe(0);
    cli(["submit"], { ...cards("live", card("live")), title: "A live finding" });
    await section(again, news).getByText("A live finding").waitFor();
    await again.close();
    cli(["submit"], { kind: "wayfinder", tickets: [{ ...tickets[0], state: "resolved" }, { ...tickets[1], state: "claimed" }, ticket("9", "Rank matches", "claimed")] });
    cli(["session", "ended"]);
    const stopped = await visit();
    await section(stopped, news).getByText("Rank matches stopped").waitFor();
    expect(await text(stopped, news)).not.toContain("in progress");
  } finally { await context.close(); }
}, 30_000);

test("the Overview names finished, current and planned Stages, and a planned step gives way to its Stage", async () => {
  const opened = open("to-spec", "Follow the plan");
  cli(["submit"], finish());
  const build = next(opened.flow, "implement-spec");
  const { refs } = cli(["submit"], { kind: "plan", next: ["Code review", "Ship"], later: ["Search `archived` notes"] },
    { kind: "wayfinder", tickets: [ticket("7", "Index notes", "resolved"), ticket("8", "Show matches", "claimed", ["7"], { waits_for: "keys" })] }, round(question("keys")));
  const page = await browser.newPage({ viewport: { width: 400, height: 900 } });
  const server = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 400, height: 900 } });
  page.setDefaultTimeout(4000);
  try {
    const stands = "Where it stands";
    const both = async (expected: string) => {
      await server.goto(opened.live.url);
      for (const p of [server, page]) expect(await text(p, stands)).toBe(expected);
    };
    await page.goto(opened.live.url);
    await page.waitForFunction(() => "flowReaderAgent" in window);
    await both(`${stands} ✓ To spec Implement spec then Code review, Ship Index notes #7 · done Show matches #8 · waits for you · after #7`);
    expect(await section(page, stands).getByRole("listitem").getByRole("link").evaluateAll(links => links.map(el => el.getAttribute("aria-label")))).toEqual(["To spec, finished", "Implement spec, needs you"]);
    expect(await text(page, "Later, not a ticket yet")).toBe("Later, not a ticket yet Search archived notes");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
    await actThroughReader(page, "Open Implement spec Q1", "press");
    await page.getByRole("heading", { name: "Which keys?" }).waitFor();
    cli(["submit"], picked(refs.keys, "A"));
    next(opened.flow, "code-review");
    await page.goto(`${opened.live.url}#overview`);
    await section(page, stands).getByRole("link", { name: "Code review, in progress" }).waitFor();
    await both(`${stands} ✓ To spec Implement spec Code review then Ship Index notes #7 · done Show matches #8 · in progress · after #7`);
    expect(await page.getByRole("link", { name: "Implement spec, in progress" }).getAttribute("href")).toBe(`#${build.stage}`);
  } finally { await page.close(); await server.close(); }
}, 30_000);

test("many tickets become rows and each settled wayfinder question carries its ticket", async () => {
  const opened = cli(["open", "--status", "Working.", "--goal", "Search old notes.", "--skill", "wayfinder", "--title", "Many tickets", "--ticket", "1"]);
  cli(["submit"], round(question("scope", { title: "Which notes count?" })), picked("scope", "A"), finish());
  next(opened.flow, "wayfinder", "--ticket", "2");
  const tickets = [ticket("1", "Which notes count?", "resolved"), ticket("2", "Where is the index kept?", "claimed"),
    ticket("3", "Who may search?", "blocked", ["2"]), ...Array.from({ length: 12 }, (_, i) => ticket(`${i + 4}`, `Open question ${i + 1}?`))];
  cli(["submit"], { kind: "wayfinder", tickets });
  const page = await browser.newPage({ viewport: { width: 880, height: 900 } });
  page.setDefaultTimeout(4000);
  try {
    await page.goto(opened.live.url);
    await page.waitForFunction(() => "flowReaderAgent" in window);
    const stands = section(page, "Where it stands");
    expect(await text(page, "Where it stands")).toStartWith("Where it stands Wayfinder settles the open questions before the spec · 1 of 15 decided Where is the index kept? #2 in progress Who may search? #3 waits · after #2 Open question 1? #4 not started");
    expect(await stands.getByRole("img").count()).toBe(0);
    expect(await stands.getByText("Open question 12?").isVisible()).toBe(false);
    await actThroughReader(page, "Show 4 more tickets", "setOpen", true);
    await stands.getByText("Open question 12?").waitFor();
    expect(await stands.getByRole("link", { name: "#3", exact: true }).getAttribute("href")).toBe("https://tracker.example.test/3");
    const decided = section(page, "Decided so far");
    expect(await text(page, "Decided so far")).toBe("Decided so far › Which notes count? #1 You: First");
    await actThroughReader(page, "Which notes count?", "setOpen", true);
    await decided.getByRole("link", { name: "Open Q1 in Wayfinder #1 →" }).waitFor();
  } finally { await page.close(); }
}, 30_000);

test("answers open in place under their Stage and stay open, in place and focused through an update", async () => {
  const opened = open("grill-with-docs", "Read decisions");
  const { refs } = cli(["submit"], { kind: "assumed", ref: "names", decision: "Keep file names", pick: "Yes, for now", why: "Nothing links to new ones.", example: "notes keep their names" },
    round(question("place"), question("format")), picked("place", "A"), picked("format", "B"),
    { kind: "stage", state: "finished", result: "keep the notes as files", meaning: ["Nothing moves."] });
  const later = next(opened.flow, "implement-spec");
  const page = await browser.newPage({ viewport: { width: 880, height: 500 } });
  page.setDefaultTimeout(4000);
  try {
    await page.goto(opened.live.url);
    await page.waitForFunction(() => "flowReaderAgent" in window);
    const decided = section(page, "Decided so far");
    expect(await text(page, "Decided so far")).toBe("Decided so far › Grill with docs 2 answers: keep the notes as files › Agent decisions 1, for example: notes keep their names");
    const stage = decided.getByRole("button", { name: /^Grill with docs/ });
    const top = (await stage.boundingBox())!.y;
    await actThroughReader(page, "Grill with docs", "setOpen", true);
    expect((await stage.boundingBox())!.y).toBeCloseTo(top, 0);
    const row = decided.getByRole("button", { name: /^Q2 Which format\? You: Second/ });
    await row.press("Enter");
    await decided.getByRole("link", { name: "Open Q2 in Grill with docs →" }).waitFor();
    const before = (await row.boundingBox())!.y;
    const again = cli(["submit"], round(question("place-again", { title: "Which place?", again: refs.place, options: undefined }))).refs["place-again"];
    await page.getByRole("status").filter({ hasText: "You decide." }).waitFor();
    cli(["submit"], picked(again, "B"));
    const changed = decided.getByText("Changed to Second in");
    await changed.waitFor();
    expect(await decided.getByRole("link", { name: "Implement spec Q1" }).getAttribute("href")).toBe(`#${again}`);
    expect(await row.getAttribute("aria-expanded")).toBe("true");
    expect(await row.evaluate(el => el === document.activeElement)).toBe(true);
    expect((await row.boundingBox())!.y).toBeCloseTo(before, 0);
    await page.goto(`${opened.live.url}#decided-${refs.format}-toggle`);
    await row.waitFor();
    await actThroughReader(page, "Agent decisions", "setOpen", true);
    expect(await decided.getByRole("link", { name: "D1 Keep file names" }).getAttribute("href")).toBe(`#${refs.names}`);
    expect(later.stage).not.toBe(opened.stage);
  } finally { await page.close(); }
}, 30_000);

test("a finished Stage shows its result unless a group summary covers every answer", async () => {
  const decide = (title: string, through: string) => {
    const flow = open("grill-me", title);
    const { refs } = cli(["submit"], round(question("place"), question("format")), picked("place", "A"), picked("format", "A"));
    cli(["submit"], { kind: "status", sentence: "Done.", answers: { through: refs[through], result: "the group summary" } },
      { kind: "stage", state: "finished", result: "the final result", meaning: ["Nothing moves."] });
    return flow.live.url;
  };
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  try {
    for (const [title, through, shown] of [["Part", "place", "the final result"], ["Whole", "format", "the group summary"]] as const) {
      await page.goto(decide(title, through));
      expect(await text(page, "Decided so far")).toBe(`Decided so far › Grill me 2 answers: ${shown}`);
    }
  } finally { await page.close(); }
}, 30_000);

test("a shipped task leads with what the user has now, and an old one invents nothing", async () => {
  const opened = open("ship", "Ship search");
  cli(["submit"], { kind: "pr", title: "Pull request with search", url: "https://code.example.test/notes/pull/31", state: "merged" },
    { kind: "end-state", requested: "shipped", reached: "shipped", evidence: ["Merged."], have_now: ["Search finds old notes."] }, { kind: "stage", state: "finished", result: "Search works" });
  editStoredFlow(home, opened.flow, state => { state.progress!.reached!.time = "2026-11-26T18:19:00Z"; });
  const page = await browser.newPage({ viewport: { width: 880, height: 700 } });
  page.setDefaultTimeout(4000);
  const now = "What you have now";
  const first = () => page.locator("#overview > :visible").first().getAttribute("aria-label");
  try {
    await page.goto(opened.live.url);
    expect(await page.getByLabel("Catch-up").getByRole("status").innerText()).toBe("Shipped on 26 Nov. Search works. Nothing is waiting on you.");
    expect(await first()).toBe(now);
    expect(await text(page, now)).toBe(`${now} Search finds old notes. Pull request with search #31 · merged →`);
    expect(await page.getByRole("link", { name: "#31 · merged →" }).getAttribute("href")).toBe("https://code.example.test/notes/pull/31");
    expect(await text(page, "How it got there")).toBe("How it got there ✓ Ship");
    cli(["close", "--flow", opened.flow]);
    await page.getByRole("status").filter({ hasText: /^Closed on/ }).waitFor();
    expect(await first()).toBe(now);
    expect(await text(page, now)).toContain("shipped on 26 Nov");
    editStoredFlow(home, opened.flow, state => { delete state.progress!.reached!.have_now; state.progress!.prs = []; state.revision++; });
    await page.getByText("Search finds old notes.").waitFor({ state: "hidden" });
    expect(await text(page, now)).toBe(`${now} · shipped on 26 Nov Merged.`);
  } finally { await page.close(); }
}, 30_000);

test("a link to a recorded task opens the progress record that the Overview otherwise leaves out", async () => {
  const opened = open("implement", "Find a task");
  const { refs } = cli(["submit"], { kind: "task", ref: "build", title: "Build search" }, { kind: "blocker", ref: "disk", text: "The disk is full.", tasks: ["build"] });
  const page = await browser.newPage({ viewport: { width: 880, height: 700 } });
  page.setDefaultTimeout(4000);
  try {
    await page.goto(opened.live.url);
    await page.waitForFunction(() => "flowReaderAgent" in window);
    expect(await page.getByRole("button", { name: /^Progress/ }).isVisible()).toBe(false);
    await actThroughReader(page, "Contents", "setOpen", true);
    await actThroughReader(page, "Progress", "press");
    await page.getByRole("button", { name: /^Build search blocked: The disk is full/ }).waitFor();
    for (const [link, shown] of [[refs.build, /^Reported \d/], [refs.disk, "Holds up"], [`waiting-${refs.disk}-toggle`, "Holds up"], ["overview:decisions", "Goal: Search old notes."]] as const) {
      await page.goto("about:blank");
      await page.goto(`${opened.live.url}#${link}`);
      await page.getByText(shown).first().waitFor();
    }
  } finally { await page.close(); }
}, 30_000);
