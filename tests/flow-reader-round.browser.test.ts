import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { picked, question, round } from "./support/flow-page-fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";

const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");

test("read ahead, return to the picker and distinguish moving from sending", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "reader-round-")));
  const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = listener.port;
  listener.stop(true);
  const cli = (args: string[], ...items: object[]) => {
    const result = Bun.spawnSync([process.execPath, script, ...args, "--session", "round", "--agent", "main", "--home", join(root, "home")], {
      cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
      stdin: items.length ? Buffer.from(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (result.exitCode) throw Error(result.stderr.toString());
    return JSON.parse(result.stdout.toString());
  };
  const browser = await chromium.launch({ headless: true });
  try {
    const { live, stage } = cli(["open", "--title", "Release", "--goal", "Ship it.", "--skill", "implement", "--status", "Checking the release."]);
    const { owner, window } = cli(["submit"], round(question("owner"), question("window", { short_name: "rollout time" }))).refs;
    const picker = (...args: string[]) => cli(["picker", ...args, "--picker", "release"]);
    const page = await browser.newPage({ viewport: { width: 400, height: 740 } });
    page.setDefaultTimeout(4000);
    await page.goto(`${live.url}#${stage}`);
    const status = page.getByLabel("Catch-up").getByRole("status");
    const card = page.locator("[data-stage-card]:visible");
    const next = "Q2, rollout time";
    const back = "back to Q1, in the picker now";
    await card.getByRole("link", { name: next }).waitFor();
    expect(await card.innerText()).toContain("1 of 2 in this round");
    expect(await status.innerText()).not.toContain("picker");
    picker("open", owner, window);
    await page.waitForURL(`**/#${owner}`);
    expect(await status.innerText()).not.toContain("picker");
    picker("move", owner, "1");
    await page.getByRole("button", { name: /Later in this Stage/ }).waitFor({ state: "hidden" });
    await actThroughReader(page, next, "press");
    await card.getByRole("heading", { name: "Which window?" }).waitFor();
    expect(await status.innerText()).toContain("The picker still shows Q1.");
    expect(await page.getByText("not sent yet").count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
    await actThroughReader(page, back, "press");
    await card.getByRole("heading", { name: "Which owner?" }).waitFor();
    picker("move", window, "2");
    const unsent = page.getByRole("link", { name: /Q1.*not sent yet/ });
    await unsent.waitFor();
    expect(await page.locator("main").innerText()).not.toContain("You:");
    const server = await browser.newPage({ javaScriptEnabled: false });
    await server.goto(live.url);
    expect(await server.locator(`[data-stage-card][data-reading="${window}"]`).textContent()).toContain("2 of 2 in this round");
    expect(await server.locator(`#${stage}`).textContent()).toContain("not sent yet");
    await unsent.click();
    await status.getByText(/picker still shows Q2/).waitFor();
    picker("clear");
    await status.getByText(/picker still shows/).waitFor({ state: "hidden" });
    expect(await card.innerText()).toContain("1 of 2 in this round");
    const rest = cli(["submit"], picked(owner, "B"));
    cli(["picker", "open", rest.ask.questions[0].id, "--picker", "remaining"]);
    cli(["picker", "move", window, "1", "--picker", "remaining"]);
    await card.getByRole("heading", { name: "Which window?" }).waitFor();
    expect(await card.innerText()).toContain("2 of 2 in this round");
    expect(await page.getByText("not sent yet").count()).toBe(0);
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
