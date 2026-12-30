import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Locator } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { answer, contribution, option, picked, question, round } from "./support/flow-page-fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";

const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");
const root = realpathSync(mkdtempSync(join(tmpdir(), "reader-answers-")));
const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const env = { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(socket.port) };
socket.stop(true);
function cli(args: string[], ...items: object[]) {
  const result = Bun.spawnSync([process.execPath, script, ...args, "--session", "answers", "--agent", "reader", "--home", join(root, "home")], {
    cwd: root, env, stdin: items.length ? Buffer.from(JSON.stringify(contribution(...items))) : "ignore", stdout: "pipe", stderr: "pipe",
  });
  if (result.exitCode) throw Error(result.stderr.toString());
  return JSON.parse(result.stdout.toString());
}
const open = (title: string) => cli(["open", "--title", title, "--goal", "Check the release.", "--skill", "implement", "--status", "Testing the release."]);
let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => {
  await browser.close();
  cli(["host", "stop"]);
  rmSync(root, { recursive: true, force: true });
});

const yellowLetters = (choices: Locator) => choices.getByText(/^[A-Z]$/).evaluateAll(letters => {
  const pixel = new OffscreenCanvas(1, 1).getContext("2d")!;
  return letters.filter(letter => {
    pixel.fillStyle = getComputedStyle(letter).backgroundColor;
    pixel.fillRect(0, 0, 1, 1);
    return pixel.getImageData(0, 0, 1, 1).data.join(",") === "249,226,175,255";
  }).map(letter => letter.textContent);
});

test("a partial send puts the remaining question first and opens each answer in place", async () => {
  const { live, stage } = open("Partial answer");
  const { refs } = cli(["submit"], round(question("owner"), question("checks", {
    multi: true, options: [option("Audit, then ship"), option("Review"), option("Test", { recommended: "Catch errors first." })],
  })));
  const page = await browser.newPage({ colorScheme: "dark", viewport: { width: 880, height: 1000 } });
  page.setDefaultTimeout(4500);
  await page.goto(`${live.url}#${stage}`);
  await page.getByRole("heading", { name: "Which owner?" }).waitFor();
  const sent = cli(["submit"], picked(refs.owner, "B"), answer(refs.checks, { status: "empty" }));
  expect(sent.ask.questions).toMatchObject([{ id: refs.checks, multi: true }]);
  const next = page.getByRole("heading", { name: "Which checks?" });
  await next.waitFor();
  const first = page.getByRole("button", { name: /Q1 Which owner\?.*You: Second/ });
  expect(await first.getAttribute("aria-expanded")).toBe("false");
  expect((await first.boundingBox())!.y).toBeGreaterThan((await next.boundingBox())!.y);
  expect(await page.getByText(/Pick all that apply/).isVisible()).toBe(true);
  const server = await browser.newPage({ javaScriptEnabled: false });
  await server.goto(live.url);
  const stageHtml = server.locator(`#${stage}`);
  expect(await stageHtml.locator("h2").first().textContent()).toBe("Which checks?");
  expect(await stageHtml.locator(`#${refs.owner} button`).first().textContent()).toContain("You: Second");
  await server.close();
  await actThroughReader(page, "Q1 Which owner?", "setOpen", true);
  const owner = page.locator(`#${refs.owner}`).getByRole("list", { name: "Choices" });
  await owner.waitFor();
  expect(await yellowLetters(owner)).toEqual(["B"]);
  await first.focus();
  cli(["submit"], picked(refs.checks, "A", "B"));
  const second = page.getByRole("button", { name: /Q2 Which checks\?.*You: Audit, then ship · Review/ });
  await second.waitFor();
  expect(await first.evaluate(el => el === document.activeElement)).toBe(true);
  expect(await owner.isVisible()).toBe(true);
  await page.keyboard.press("Escape");
  expect(await first.getAttribute("aria-expanded")).toBe("false");
  await second.focus();
  const top = (await first.boundingBox())!.y;
  await page.keyboard.press("Enter");
  const checks = page.locator(`#${refs.checks}`).getByRole("list", { name: "Choices" });
  await checks.waitFor();
  expect(await yellowLetters(checks)).toEqual(["A", "B"]);
  expect((await first.boundingBox())!.y).toBe(top);
  await page.setViewportSize({ width: 400, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
  await page.reload();
  await second.waitFor();
  expect(await second.getAttribute("aria-expanded")).toBe("false");
  await page.goto(`${live.url}#${refs.checks}-full-toggle`);
  await checks.waitFor();
  await page.close();
});

for (const status of ["timed-out", "cancelled", "empty", "headless", "matched"]) {
  test(`${status} does not mark the recommended or matched letter as a pick`, async () => {
    const { live } = open(status);
    const { refs } = cli(["submit"], round(question("route")));
    const response = status === "matched"
      ? answer(refs.route, { status: "answered", text: "Keep the first one." }, {
        outcome: "resolved", decision: "Use the first route.", basis: "The note names the first one.", maps_to: "A",
      })
      : answer(refs.route, { status, ...(status === "empty" ? {} : { picks: ["A"] }) });
    cli(["submit"], response);
    const page = await browser.newPage({ colorScheme: "dark" });
    await page.goto(`${live.url}#${refs.route}`);
    const entry = page.locator(`#${refs.route}`);
    const choices = entry.getByRole("list", { name: "Choices" });
    await choices.waitFor({ timeout: 4000 });
    expect(await choices.getByText(/^[A-Z]$/).allTextContents()).toEqual(["A", "B"]);
    expect(await yellowLetters(choices)).toEqual([]);
    expect(await entry.innerText()).toContain(status === "matched" ? "which you did not pick" : "This is not your answer.");
    await page.close();
  });
}
