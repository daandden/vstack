import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright-core";
import { ENV } from "./support/fixture.ts";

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

test("the Overview Catch-up shows the recorded Matt path and omits it off-path", async () => {
  const grill = cli(["open", "--skill", "grill-with-docs", "--title", "Matt path map"]);
  cli(["submit", "--flow", grill.flow, "--stage", grill.stage], [{ kind: "stage", state: "finished" }]);
  const spec = cli(["open", "--skill", "to-spec", "--flow", grill.flow]);
  cli(["submit", "--flow", spec.flow, "--stage", spec.stage], [{ kind: "stage", state: "finished" }]);
  cli(["open", "--skill", "to-tickets", "--flow", grill.flow]);
  const offPath = cli(["open", "--skill", "research", "--title", "Off-path findings"]);
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  try {
    const page = await context.newPage();
    await page.goto(grill.live.url);
    await page.getByRole("navigation", { name: "Flow navigation", exact: true }).waitFor();
    const path = page.getByRole("navigation", { name: "Matt flow path" });
    await path.waitFor();
    expect(await path.locator("[data-path-step]").evaluateAll((els) => els.map((el) => [el.getAttribute("data-path-step"), el.getAttribute("data-state")]))).toEqual([
      ["grill", "finished"], ["to-spec", "finished"], ["to-tickets", "in-progress"], ["implement-spec", "to-come"],
    ]);
    expect(await path.locator('[aria-current="step"]').getAttribute("data-path-step")).toBe("to-tickets");
    const active = path.locator('[aria-current="step"]');
    expect(await active.getByRole("link").getAttribute("aria-description")).toBe("In progress");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await path.getByRole("link", { name: "Grill with docs" }).focus();
    await page.keyboard.press("Enter");
    await page.locator(`#${grill.stage}`).waitFor();
    await page.goto(offPath.live.url);
    await page.getByRole("navigation", { name: "Flow navigation", exact: true }).waitFor();
    expect(await path.count()).toBe(0);
    expect(await page.locator("#overview").textContent()).toContain("Research");
  } finally { await context.close(); }
}, 120_000);

test("the finished ticket path keeps the connector between spec and tickets", async () => {
  const grill = cli(["open", "--skill", "grill-with-docs", "--title", "Shipped ticket path"]);
  const finish = () => cli(["submit"], [{ kind: "stage", state: "finished" }]);
  finish();
  for (const skill of ["to-spec", "to-tickets", "implement-spec"]) {
    cli(["open", "--skill", skill, "--flow", grill.flow]);
    finish();
  }
  const connectors = [];
  for (const colorScheme of ["light", "dark"] as const) {
    const page = await browser.newPage({ colorScheme, viewport: { width: 880, height: 1100 } });
    try {
      await page.goto(grill.live.url);
      const path = page.getByRole("navigation", { name: "Matt flow path" });
      const tickets = path.locator('[data-path-step="to-tickets"]');
      connectors.push(await tickets.evaluate(el => getComputedStyle(el, "::before").borderBlockStartWidth));
    } finally { await page.close(); }
  }
  expect(connectors).toEqual(["1px", "1px"]);
});

test("repeated Matt path Stages have distinct labels and nonoverlapping compact links", async () => {
  const first = cli(["open", "--skill", "implement", "--title", "Repeated implement Stages"]);
  cli(["submit", "--flow", first.flow, "--stage", first.stage], [{ kind: "stage", state: "finished" }]);
  const second = cli(["open", "--skill", "implement", "--flow", first.flow]);
  cli(["submit", "--flow", second.flow, "--stage", second.stage], [{ kind: "stage", state: "finished" }]);
  const third = cli(["open", "--skill", "implement", "--flow", first.flow]);
  for (const [width, showStageCrumb] of [[320, false], [1280, true]] as const) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    try {
      const page = await context.newPage();
      await page.goto(first.live.url);
      const navigation = page.getByRole("navigation", { name: "Flow navigation", exact: true });
      await navigation.waitFor();
      const step = page.locator('[data-path-step="implement"]');
      const links = step.getByRole("link");
      expect(await links.allTextContents()).toEqual(["Implement", "Implement 2", "Implement 3"]);
      expect(await links.evaluateAll(els => els.map(el => el.getAttribute("aria-description")))).toEqual(["Finished", "Finished", "In progress"]);
      expect(await links.evaluateAll((els) => {
        const rects = els.map((el) => el.getBoundingClientRect());
        return rects.every((r, i) => rects.slice(i + 1).every((s) => r.bottom <= s.top || s.bottom <= r.top || r.right <= s.left || s.right <= r.left));
      })).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      for (const [index, stage] of [[2, second], [3, third]] as const) {
        const label = `Implement ${index}`;
        await step.getByRole("link", { name: label, exact: true }).click();
        expect(new URL(page.url()).hash).toBe(`#${stage.stage}`);
        await page.getByRole("region", { name: label, exact: true }).and(page.locator(`#${stage.stage}`)).waitFor();
        expect(await navigation.getByText(label, { exact: true }).isVisible()).toBe(showStageCrumb);
        if (index === 2) {
          await navigation.locator('a[href="#overview"]').click();
          await step.waitFor();
        }
      }
    } finally { await context.close(); }
  }
}, 120_000);
