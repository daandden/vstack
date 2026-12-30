import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { editStoredFlow } from "./support/flow-store.ts";
import { question, round } from "./support/flow-page-fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { openProgress } from "./support/reader-layout.ts";

const SCRIPT = join(import.meta.dir, "..", "plugin", "skills", "flow-page", "scripts", "flow-page.ts");
const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-path-")));
const home = join(root, "home");
mkdirSync(home);
const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const port = socket.port;
socket.stop(true);

function cli(args: string[], items?: object[]) {
  const p = Bun.spawnSync([process.execPath, SCRIPT, ...args, "--home", home, "--session", "path", "--agent", "main"], {
    cwd: root, env: { ...ENV, VSTACK_FLOW_PORT: String(port), HOME: join(root, "default-home") },
    stdin: items ? new TextEncoder().encode(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
  });
  if (p.exitCode !== 0) throw new Error(`flow-page ${args.join(" ")} exited ${p.exitCode}: ${p.stderr.toString()}`);
  return JSON.parse(p.stdout.toString());
}

let browser: Browser;
beforeAll(async () => {
  try { browser = await chromium.launch({ headless: true }); }
  catch (e) { throw new Error(`Install Chromium: ./node_modules/.bin/playwright-core install --only-shell chromium\n${(e as Error).message}`); }
});
afterAll(async () => {
  await browser?.close();
  try { cli(["host", "stop"]); } catch {}
  rmSync(root, { recursive: true, force: true });
});

test("the first render, a live update and a fresh render use the same goal and status without saving reading state", async () => {
  const opened = cli(["open", "--skill", "implement", "--title", "Release", "--goal", "Publish the report.", "--status", "Reviewing the draft."]);
  const page = await browser.newPage({ viewport: { width: 880, height: 720 } });
  const server = await browser.newPage({ javaScriptEnabled: false });
  page.setDefaultTimeout(4000);
  try {
    const heading = (p: typeof page) => p.getByLabel("Catch-up", { exact: true });
    await server.goto(opened.live.url);
    expect(await heading(server).getByText("Goal: Publish the report.").isVisible()).toBe(true);
    expect(await heading(server).getByRole("status").innerText()).toBe("Reviewing the draft. Nothing is waiting on you.");
    await page.goto(opened.live.url);
    await page.waitForFunction(() => "flowReaderAgent" in window);
    expect(await heading(page).innerText()).toEqual(await heading(server).innerText());
    const receipt = cli(["submit"], [round(question("route"))]);
    await heading(page).getByText("You decide.").waitFor();
    await server.reload();
    expect(await heading(page).innerText()).toEqual(await heading(server).innerText());
    expect(await page.getByRole("navigation", { name: "Matt flow path" }).count()).toBe(0);
    await actThroughReader(page, "Needs you · 1", "press");
    await page.getByRole("heading", { name: "Which route?" }).waitFor();
    for (const width of [880, 400]) {
      await page.setViewportSize({ width, height: 760 });
      const card = page.locator("[data-stage-card]:visible");
      expect(await card.evaluate(el => [el.getBoundingClientRect().x, el.getBoundingClientRect().width, getComputedStyle(el).borderRadius])).toEqual(width === 880 ? [24, 832, "8px"] : [12, 376, "8px"]);
      expect(await heading(page).getByText("Goal: Publish the report.").isVisible()).toBe(true);
      expect(await page.getByText(/waiting (just now|\d+ min)/).count()).toBe(0);
    }
    await page.goto(`${opened.live.url}#topics`);
    await page.getByRole("region", { name: "Topic notes" }).waitFor();
    expect(await heading(page).getByText("You decide.").isVisible()).toBe(true);
    expect(cli(["show", "--flow", opened.flow]).revision).toBe(receipt.revision);
  } finally { await page.close(); await server.close(); }
});

test("old work has no invented goal or sentence and an added goal does not close the row", async () => {
  const opened = cli(["open", "--skill", "research", "--title", "History", "--goal", "Read the report.", "--status", "Checking."]);
  editStoredFlow(home, opened.flow, state => { delete state.flow.goal; delete state.stages[0]!.status; });
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  try {
    await page.goto(opened.live.url);
    const head = page.getByLabel("Catch-up");
    expect(await head.innerText()).toBe("Nothing is waiting on you.");
    const progress = await openProgress(page);
    await progress.focus();
    cli(["submit"], [{ kind: "goal", text: "Read the report." }]);
    await head.getByText("Goal: Read the report.").waitFor();
    expect(await progress.getAttribute("aria-expanded")).toBe("true");
    expect(await progress.evaluate(el => el === document.activeElement)).toBe(true);
  } finally { await page.close(); }
});
