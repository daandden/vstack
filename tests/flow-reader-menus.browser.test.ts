import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { answer, finish, option, picked, question, round, topic } from "./support/flow-page-fixture.ts";
import { ENV } from "./support/fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";

const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");
const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-menus-")));
const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const port = listener.port;
listener.stop(true);
function cli(args: string[], ...items: object[]) {
  const result = Bun.spawnSync([process.execPath, script, ...args, "--session", "menus", "--agent", "main", "--home", join(root, "home")], {
    cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
    stdin: items.length ? Buffer.from(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
  });
  if (result.exitCode) throw Error(result.stderr.toString());
  return JSON.parse(result.stdout.toString());
}
const open = (title: string, skill: string) => cli(["open", "--title", title, "--goal", "Search old notes.", "--status", "Working.", "--skill", skill]);
const next = (flow: string, skill: string) => cli(["open", "--status", "Working.", "--flow", flow, "--skill", skill]);
const done = (result: string) => ({ ...finish(), result });
const menu = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const words = async (page: Page, name: string) => (await menu(page, name).innerText()).replace(/\s+/g, " ").trim();
const targets = (page: Page, name: string) => menu(page, name).getByRole("link").evaluateAll(links => links.map(a => a.getAttribute("href")!.slice(1)));
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("href")?.slice(1) ?? document.activeElement?.id);
const keys = "j k move · Enter open · Esc close";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => {
  await browser?.close();
  try { cli(["host", "stop"]); } catch {}
  rmSync(root, { recursive: true, force: true });
});
async function reader(url: string, width = 880) {
  const page = await browser.newPage({ viewport: { width, height: 700 } });
  page.setDefaultTimeout(4000);
  await page.goto(url);
  await page.waitForFunction(() => "flowReaderAgent" in window);
  return page;
}

test("the status line, its link, and the pill name the same waiting item", async () => {
  const first = open("One selection", "grill-me");
  const old = cli(["submit"], { ...round(question("older")), now: "The older choice comes first." }).refs.older;
  const second = next(first.flow, "implement");
  const recent = cli(["submit"], { ...round(question("newer")), now: "The newer choice can wait." }).refs.newer;
  const page = await reader(first.live.url);
  const server = await browser.newPage({ javaScriptEnabled: false });
  const status = page.getByLabel("Catch-up").getByRole("status");
  const same = async (line: string, link: string, target: string, count: number) => {
    await status.getByText(line).waitFor();
    expect(await status.getByRole("link").evaluateAll(links => links.map(a => [a.textContent, a.getAttribute("href")]))).toEqual([[link, `#${target}`]]);
    await server.goto(first.live.url);
    expect(await server.getByLabel("Catch-up").getByRole("status").innerText()).toBe(await status.innerText());
    await actThroughReader(page, `Needs you · ${count}`, "press");
    expect(new URL(page.url()).hash).toBe(`#${target}`);
    await page.goto(`${first.live.url}#overview`);
  };
  try {
    await same("The older choice comes first.", "Open Grill me Q1", old, 2);
    const user = { title: "Allow access", steps: ["Open Settings."], tried: ["Restarted."], safe: "Nothing is lost." };
    const { drive } = cli(["submit", "--flow", first.flow, "--stage", second.stage], { kind: "blocker", ref: "drive", text: "The drive is locked.", user }).refs;
    await same("The drive is locked.", "Open Implement", `${drive}-action`, 3);
    cli(["session", "ended"]);
    await same("Stopped, and only you can start it again.", "Open Implement", second.stage, 4);
    cli(["session", "continued"]);
    cli(["submit"], { kind: "blocker", blocker: drive, resolved: "Access works." }, picked(recent, "A"),
      { kind: "blocker", text: "The index is rebuilding." });
    await same("The older choice comes first.", "Open Grill me Q1", old, 1);
    cli(["submit"], { ...round(question("latest")), now: "The latest choice is ready." });
    cli(["submit", "--flow", first.flow, "--stage", first.stage], picked(old, "A"));
    const { latest } = Object.fromEntries(cli(["show", "--flow", first.flow]).next.map((id: string) => ["latest", id]));
    await same("The latest choice is ready.", "Open Implement Q2", latest, 1);
    await actThroughReader(page, "Stages", "setOpen", true);
    await menu(page, "Stages").getByRole("link", { name: "Implement needs you · Q2" }).waitFor();
    await page.keyboard.press("Escape");
    cli(["submit"], picked(latest, "A"));
    await status.getByText("Working.").waitFor();
    await server.goto(first.live.url);
    for (const p of [page, server]) {
      expect(await p.getByLabel("Catch-up").getByRole("status").innerText()).toBe("Working. Nothing is waiting on you.");
      expect(await p.getByRole("button", { name: /Needs you/ }).count()).toBe(0);
    }
    await page.keyboard.press("m");
    await menu(page, "Stages").getByRole("link", { name: "Implement in progress" }).waitFor();
  } finally { await page.close(); await server.close(); }
}, 30_000);

test("Stages lists every Stage from oldest to newest with its result, then the planned steps", async () => {
  const flow = open("Follow the Stages", "grill-with-docs");
  cli(["submit"], round(question("scope")), picked("scope", "A"), done("search `old` notes"));
  const spec = next(flow.flow, "to-spec");
  cli(["submit"], done("spec #12, second version"));
  const build = next(flow.flow, "implement-spec");
  const { keys: asked } = cli(["submit"], round(question("keys")), { kind: "plan", next: ["Code review", "Ship"] }).refs;
  const page = await reader(flow.live.url);
  const list = "Overview where it stands Topics none yet Stages, oldest first Grill with docs search old notes To spec spec #12, second version Implement spec";
  try {
    await page.keyboard.press("m");
    await menu(page, "Stages").waitFor();
    expect(await words(page, "Stages")).toBe(`${list} needs you · Q1 then Code review, Ship ${keys}`);
    expect(await targets(page, "Stages")).toEqual(["overview", "topics", flow.stage, spec.stage, build.stage]);
    expect(await focused(page)).toBe("overview");
    for (const key of ["j", "j", "j", "k"]) await page.keyboard.press(key);
    expect(await focused(page)).toBe(flow.stage);
    cli(["submit"], picked(asked, "A"), topic("index"));
    await menu(page, "Stages").getByText("1 note", { exact: true }).waitFor();
    expect(await words(page, "Stages")).toBe(`${list.replace("none yet", "1 note")} in progress then Code review, Ship ${keys}`);
    expect(await focused(page)).toBe(flow.stage);
    await page.keyboard.press("Enter");
    await page.waitForURL(`**/#${flow.stage}`);
    await menu(page, "Stages").waitFor({ state: "hidden" });
    await page.waitForFunction(id => document.activeElement?.id === id, flow.stage);

    cli(["session", "ended"]);
    await actThroughReader(page, "Stages", "setOpen", true);
    await menu(page, "Stages").getByRole("link", { name: "Implement spec stopped" }).waitFor();
    await actThroughReader(page, "To spec", "press");
    await page.waitForURL(`**/#${spec.stage}`);
  } finally { await page.close(); }
}, 30_000);

test("Contents says where the picker is only when it reports, and an update keeps the menu open and focused", async () => {
  const flow = open("Read a round", "implement");
  const { owner, window, region } = cli(["submit"], round(question("owner"), question("window"), question("region"))).refs;
  const page = await reader(`${flow.live.url}#${flow.stage}`, 400);
  const picker = (...args: string[]) => cli(["picker", ...args, "--picker", "round"]);
  const list = (...states: string[]) => `Round 1, open Q1 Which owner? ${states[0]} Q2 Which window? ${states[1]} Q3 Which region? ${states[2]} ${keys}`;
  const shows = async (...states: string[]) => {
    await page.waitForFunction(text => document.querySelector("[data-menu='Contents']")?.textContent?.includes(text), states[0]!);
    expect(await words(page, "Contents")).toBe(list(...states));
  };
  try {
    await page.keyboard.press("g");
    await shows("waits for you", "waits for you", "waits for you");
    expect(await targets(page, "Contents")).toEqual([owner, window, region]);
    picker("open", owner, window, region);
    await page.waitForResponse(response => response.url().endsWith("/versions"));
    await page.waitForURL(`**/#${owner}`);
    await shows("waits for you", "waits for you", "waits for you");
    await page.keyboard.press("j");
    expect(await focused(page)).toBe(window);
    picker("move", owner, "1");
    await shows("in the picker now", "comes next", "waits for you");
    picker("move", window, "2");
    await shows("not sent yet", "in the picker now", "comes next");
    expect(await focused(page)).toBe(window);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
    await actThroughReader(page, "Q3 Which region?", "press");
    await page.getByRole("heading", { name: "Which region?" }).waitFor();
    cli(["submit"], answer(window, { status: "timed-out" }));
    await actThroughReader(page, "Contents", "setOpen", true);
    await menu(page, "Contents").getByRole("link", { name: /Which window\?.*waits for you · timed out/ }).waitFor();
  } finally { picker("clear"); await page.close(); }
}, 30_000);

test("questions asked again in another order read the same in the picker, Contents and the card", async () => {
  const flow = open("Ask in another order", "implement");
  const { owner, window } = cli(["submit"], round(question("owner"), question("window"))).refs;
  cli(["submit"], answer(owner, { status: "cancelled" }), answer(window, { status: "cancelled" }));
  const { ask } = cli(["submit"], round(question("window-2", { again: window }), question("owner-2", { again: owner })));
  const [first, second] = ask.questions.map((q: { id: string }) => q.id);
  const page = await reader(`${flow.live.url}#${flow.stage}`);
  const picker = (...args: string[]) => cli(["picker", ...args, "--picker", "again"]);
  try {
    await page.getByRole("heading", { name: "Which window-2?" }).waitFor();
    await page.getByRole("link", { name: "Q1, owner-2" }).waitFor();
    picker("open", first, second);
    picker("move", first, "1");
    await page.getByRole("link", { name: "Q1, owner-2" }).waitFor();
    await page.keyboard.press("g");
    await menu(page, "Contents").getByText("in the picker now").waitFor();
    expect(await targets(page, "Contents")).toEqual([first, second]);
    expect(await words(page, "Contents")).toContain("in the picker now Q1 Which owner-2? asked again comes next");
    await page.keyboard.press("Escape");
    await page.keyboard.press("n");
    await page.waitForURL(`**/#${second}`);
    await page.getByRole("link", { name: "back to Q2, in the picker now" }).waitFor();
  } finally { picker("clear"); await page.close(); }
}, 30_000);

test("Contents lists all 22 answers of a long Stage and Escape returns to the entry you left", async () => {
  const flow = open("A long Stage", "implement-spec");
  const asked = Array.from({ length: 22 }, (_, i) => question(`choice-${i + 1}`, {
    options: [option("Yes", { does: `Accept choice ${i + 1}`, gains: [`Settles choice ${i + 1}`], costs: [`Choice ${i + 1} is work`] })],
  }));
  const refs = cli(["submit"], { kind: "assumed", ref: "names", decision: "Keep names", pick: "Yes", why: "Links stay valid.", example: "one name" },
    { kind: "background", ref: "why", title: "Why now", summary: "Old notes are lost.", sections: [{ heading: "Today", body: "No search." }], sources: ["Notes"] },
    round(...asked), ...asked.map(q => picked(q.ref, "A")),
    { kind: "check", name: "Final checks", outcome: "pending", run: { number: 7, total: 19 } }).refs;
  const page = await reader(`${flow.live.url}#${flow.stage}`);
  try {
    const last = page.getByRole("button", { name: /^Q22 / });
    await last.focus();
    await page.keyboard.press("g");
    await menu(page, "Contents").waitFor();
    const ids = asked.map(q => refs[q.ref]);
    expect((await targets(page, "Contents")).slice(1)).toEqual([...ids, refs.names, refs.why]);
    const list = await words(page, "Contents");
    expect(list).toStartWith("Final checks Check 7 is running Questions Q1 Which choice-1? You: Yes Q2 ");
    expect(list).toEndWith(`Q22 Which choice-22? You: Yes Agent decisions 1, for example: one name Background ${keys}`);
    await page.keyboard.press("Escape");
    await menu(page, "Contents").waitFor({ state: "hidden" });
    expect(await last.evaluate(el => el === document.activeElement)).toBe(true);

    await page.keyboard.press("g");
    await menu(page, "Contents").getByRole("link", { name: /^Q3 / }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /^Q3 / }).waitFor();
    expect(new URL(page.url()).hash).toBe(`#${refs["choice-3"]}`);
    await page.keyboard.press("g");
    expect(await focused(page)).toBe(refs["choice-3"]);
  } finally { await page.close(); }
}, 30_000);

test("Contents follows a finished Stage by round and links the later question that changed an answer", async () => {
  const flow = open("Read a finished Stage", "grill-me");
  const first = cli(["submit"], round(question("scope", { title: "Which `notes` count?" }), question("reach"))).refs;
  const { again } = cli(["submit"], picked(first.scope, "A"), answer(first.reach, { status: "answered", text: "Compare them first." }, { outcome: "question", unresolved: "Compare both." }),
    { kind: "result", ref: "compared", shape: "document", title: "Both ways compared", summary: "the index is faster", sections: [{ heading: "Result", blocks: [{ prose: "Faster." }] }] },
    round(question("again", { again: first.reach }))).refs;
  cli(["submit"], picked(again, "A"), finish());
  next(flow.flow, "implement");
  const { changed } = cli(["submit"], round(question("changed", { again }))).refs;
  cli(["submit"], picked(changed, "B"));
  const page = await reader(`${flow.live.url}#${flow.stage}`);
  try {
    await page.getByLabel("Catch-up").waitFor();
    await actThroughReader(page, "Contents", "setOpen", true);
    expect(await words(page, "Contents")).toBe(`What it means now Round 1 Q1 Which notes count? You: First Both ways compared the index is faster Round 2 Q2 Which again? asked twice, first in round 1 You: First Changed to Second in Implement Q1 ${keys}`);
    await actThroughReader(page, "What it means now", "press");
    await menu(page, "Contents").waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.textContent?.startsWith("What it means now"));
    await page.keyboard.press("g");
    const row = menu(page, "Contents").getByRole("link", { name: /^Q2 / });
    await row.focus();
    await page.keyboard.press("Tab");
    expect(await focused(page)).toBe(changed);
    await page.keyboard.press("Enter");
    await page.waitForURL(`**/#${changed}`);
  } finally { await page.close(); }
}, 30_000);

test("the Reader menu sets the theme and single keys, and both survive a reload", async () => {
  const flow = open("Set the reader", "implement");
  const page = await reader(flow.live.url);
  try {
    await actThroughReader(page, "Reader", "setOpen", true);
    expect(await words(page, "Reader")).toBe("Theme System Light Dark Keys n next thing that needs you j k next and previous entry h l previous and next stage m stages g contents Esc close Single keys are on Turn off");
    await actThroughReader(page, "Dark", "press");
    await actThroughReader(page, "Turn off", "press");
    await menu(page, "Reader").getByText("Single keys are off").waitFor();
    await page.reload();
    await page.waitForFunction(() => "flowReaderAgent" in window);
    expect(await page.locator("html").getAttribute("data-theme")).toBe("dark");
    await page.keyboard.press("g");
    expect(await page.getByRole("dialog").count()).toBe(0);
    await page.getByRole("button", { name: "Stages", exact: true }).click();
    await menu(page, "Stages").getByText("↑ ↓ move").waitFor();
    await page.keyboard.press("ArrowDown");
    expect(await focused(page)).toBe("topics");
    await page.keyboard.press("Escape");
    await actThroughReader(page, "Reader", "setOpen", true);
    await actThroughReader(page, "Turn on", "press");
    await page.keyboard.press("Escape");
    await page.keyboard.press("m");
    await menu(page, "Stages").waitFor();
  } finally { await page.close(); }
}, 30_000);
