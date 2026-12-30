import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { background, card, cards, change, finish, picked, question, round } from "./support/flow-page-fixture.ts";
import { editStoredFlow } from "./support/flow-store.ts";

// Older versions accepted text of any length, so the stored State gets it in place of these short words.
const long = {
  LongSummary: `The agent read every shelf twice and wrote down each book, ${"then compared both lists line by line, ".repeat(12)}and found no difference.`,
  LongUrl: `https://example.test/${"shelf".repeat(60)}`,
  LongTitle: `Count ${"each book on the upper and the lower shelf ".repeat(6)}again`,
};
const words = Object.keys(long).join(" ");

test("rows keep long old text inside the page and hold all of it when opened", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-long-")));
  const home = join(root, "home");
  const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = String(socket.port);
  socket.stop(true);
  function cli(args: string[], ...items: object[]) {
    const child = Bun.spawnSync([process.execPath, join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts"), ...args, "--session", "long", "--home", home], {
      cwd: root, env: { ...ENV, HOME: join(root, "default"), VSTACK_FLOW_PORT: port },
      stdin: items.length ? Buffer.from(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (child.exitCode) throw Error(child.stderr.toString());
    return JSON.parse(child.stdout.toString());
  }
  const browser = await chromium.launch();
  try {
    const opened = cli(["open", "--skill", "implement", "--title", "Shelves", "--goal", "Count books.", "--status", "Counting."]);
    const { flow } = opened;
    const stage = (skill: string) => cli(["open", "--flow", flow, "--skill", skill, "--status", "Counting."]).stage as string;
    const found = (ref: string) => ({ ...cards(ref, card(`${ref}-a`)), title: `${ref} ${words}`, summary: `${ref} ${words}` });
    cli(["submit"], found("alpha"), found("beta"), found("gamma"), finish());

    const asked = stage("grill-me");
    const ask = (ref: string, extra = {}) => question(ref, { title: `${ref} ${words}?`, options: ["One", "Two"].map(label => ({ label: `${label} ${words}`, does: `${ref} counts ${label}.`, gains: [`${ref} ${label} fast`], costs: [`${ref} ${label} slow`] })), ...extra });
    const first = cli(["submit"], background(), round(ask("plain"), ask("again"), ask("later")), found("delta"),
      { kind: "assumed", ref: "ink", decision: `Which ink ${words}?`, pick: `Black ${words}.`, why: "It lasts." }).refs;
    cli(["submit"], picked(first.plain, "A"), picked(first.again, "A"), picked(first.later, "A"));
    const repeat = cli(["submit"], round(ask("again", { again: first.again }))).refs;
    cli(["submit"], picked(repeat.again, "B"), finish());

    // A tracker of local files names a ticket by its path.
    cli(["open", "--flow", flow, "--skill", "wayfinder", "--status", "Counting.", "--ticket", "LongUrl"]);
    cli(["submit"], picked(cli(["submit"], round(ask("path"))).refs.path, "A"), finish());

    const work = stage("implement-spec");
    const now = cli(["submit"], round(ask("changed", { again: first.later })), found("epsilon"),
      { kind: "wayfinder", tickets: [{ id: "LongUrl", title: `Path ${words}`, url: "https://example.test/path", state: "resolved", blockers: [] }, ...Array.from({ length: 12 }, (_, i) => ({ id: `t${i}`, title: `Ticket ${i} LongTitle LongUrl`, url: `https://example.test/${i}`, state: i ? "frontier" : "claimed", blockers: [] }))] },
      { kind: "task", title: `Task ${words}`, state: "active" },
      { kind: "blocker", text: `Blocked ${words}` },
      { kind: "check", name: `Check ${words}`, outcome: "failed", evidence: [words], run: { number: 1, reason: words } },
      { kind: "check", name: `Check ${words}`, outcome: "pending", run: { number: 2, scope: words } },
      { kind: "plan", next: [`Review ${words}`], later: [`Idea ${words}`] },
      { kind: "result", ref: "steps", shape: "timeline", title: "Steps", summary: words, entries: [{ title: `Step ${words}`, outcome: "succeeded", detail: words }] }).refs;
    cli(["submit"], picked(now.changed, "B"));
    cli(["submit"], { ...found("epsilon"), revises: now.epsilon, change: change() });
    editStoredFlow(home, flow, state => {
      let text = JSON.stringify(state);
      for (const [word, value] of Object.entries(long)) text = text.replaceAll(word, value);
      Object.assign(state, JSON.parse(text));
    });

    const problems: string[] = [];
    const shots = process.env.FLOW_READER_EVIDENCE;
    for (const width of [880, 400]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(5000);
      const inside = async (view: string) => {
        const wide = await page.evaluate(() => Array.from(document.querySelectorAll("main *, [role=dialog] *")).filter(el => {
          const box = el.getBoundingClientRect();
          return box.width && el.checkVisibility() && (box.right > innerWidth + 1 || box.left < -1);
        }).map(el => `${el.tagName}.${el.className}: ${el.textContent!.trim().slice(0, 30)}`).slice(0, 5));
        const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
        if (scroll > width || wide.length) problems.push(`${view} at ${width} px scrolls to ${scroll}: ${wide.join(" | ")}`);
      };
      const openAll = async () => {
        for (let round = 0; round < 4; round++) {
          const closed = page.locator("main button[aria-expanded=false]:visible");
          if (!await closed.count()) return;
          await closed.evaluateAll(buttons => { for (const button of buttons) (button as HTMLElement).click(); });
          await page.waitForTimeout(50);
        }
      };
      await page.goto(opened.live.url);
      await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith("flow-visit:")) localStorage.setItem(key, JSON.stringify({ revision: 0, blocks: {} })); });
      for (const view of ["overview", "topics", opened.stage, asked, work]) {
        await page.goto("about:blank");
        await page.goto(`${opened.live.url}#${view}`);
        await page.waitForFunction(() => "flowReaderAgent" in window);
        if (view === "overview") await page.getByRole("region", { name: "New since you last looked" }).waitFor();
        await inside(view);
        if (shots) await Bun.write(join(shots, `${view}-${width}.png`), await page.screenshot({ fullPage: true }));
        for (const key of ["m", "g"]) {
          await page.keyboard.press(key);
          const menu = page.getByRole("dialog");
          await menu.waitFor();
          await inside(`${view} menu ${key}`);
          if (await menu.locator(".menu-body").evaluate(el => el.scrollWidth > el.clientWidth)) problems.push(`${view} menu ${key} at ${width} px scrolls`);
          await page.keyboard.press("Escape");
          await menu.waitFor({ state: "hidden" });
        }
        if (view === opened.stage) await oneLine(page);
        await openAll();
        await inside(`${view} opened`);
        if (view === opened.stage) {
          const text = await page.locator(`#${view}`).innerText();
          for (const value of Object.values(long)) expect(text.replace(/\s+/g, " ")).toContain(value);
        }
      }
      await page.close();
    }
    expect(problems).toEqual([]);
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);

/** A closed row of a finished Stage cuts its long summary to one line. */
async function oneLine(page: Page) {
  const summary = page.getByRole("button", { name: /^alpha/ }).locator(".fold-count");
  expect((await summary.boundingBox())!.height).toBeLessThan(24);
  expect(await summary.evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow)).toBe("ellipsis");
}
