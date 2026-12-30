import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Locator } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { answer, attachment, contribution, option, picked, PNG, question, round } from "./support/flow-page-fixture.ts";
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

test("only a plain pick drops the card around a lone answer", async () => {
  const page = await browser.newPage({ viewport: { width: 880, height: 751 } });
  const note = { option: "A", text: "Keep the preview.", reading: "Keep the first route." };
  writeFileSync(join(root, "preview.png"), PNG);
  for (const [name, response, ...attachments] of [
    ["Plain pick", picked("route", "A")],
    ["Picker note", { ...picked("route", "A"), notes: [note] }],
    ["Note image", { ...picked("route", "A"), notes: [{ ...note, images: ["preview"] }] }, attachment("preview", "image", { path: "preview.png" })],
    ["Other words", answer("route", { status: "answered", picks: ["A"], text: "Check the second one later.", note_on: "B" })],
    ["Agent reading", answer("route", { status: "answered", text: note.text }, {
      outcome: "resolved", decision: note.reading, basis: "The first route keeps the preview.",
    })],
  ] as const) {
    const { live, stage } = open(name);
    cli(["submit"], ...attachments, round(question("route")), response);
    await page.goto(`${live.url}#${stage}`);
    const answers = page.getByRole("region", { name: "Answers", exact: true });
    await answers.getByRole("button", { name: /^Q1 Which route/ }).click({ timeout: 3000 });
    const padding = await answers.evaluate(el => getComputedStyle(el).padding);
    expect(padding, name).toBe(name === "Plain pick" ? "0px" : "14px 16px 16px");
  }
  await page.close();
}, 10000);

test("a picker note reopens D2, leaving the pick and the remaining decision numbers intact", async () => {
  const { live, stage } = open("Revisit storage");
  const decisions = ["Route", "Storage", "Delivery"].map(decision => ({
    kind: "assumed", decision, ref: decision.toLowerCase(), pick: "keep the old file", why: "The file is small.",
  }));
  const { refs } = cli(["submit"], ...decisions, round(question("scope")));
  const note = { option: "B", text: "D2: ask me", reading: "Ask about storage." };
  cli(["submit"], { ...picked(refs.scope, "B"), notes: [note] });
  const page = await browser.newPage({ colorScheme: "dark", viewport: { width: 400, height: 800 } });
  page.setDefaultTimeout(3500);
  await page.goto(`${live.url}#${stage}`);
  const row = page.getByRole("button", { name: /Q1 Which scope\?.*You: Second.*with a note/ });
  await row.waitFor();
  await actThroughReader(page, "Q1 Which scope?", "setOpen", true);
  const original = page.locator(`#${refs.scope}`);
  const words = original.getByText("You wrote: “D2: ask me”");
  const interpretation = original.getByText("The agent reads this as:");
  expect(await words.evaluate(el => getComputedStyle(el).color)).not.toEqual(await interpretation.evaluate(el => getComputedStyle(el).color));
  expect(await yellowLetters(original.getByRole("list", { name: "Choices" }))).toEqual(["B"]);
  const next = cli(["submit"], round(question("confirm", { reopens: refs.storage, reopened_by_answer: refs.scope }))).refs.confirm;
  const reopened = page.locator(`#${next}`);
  await reopened.getByText(/Was agent decision D2/).waitFor();
  expect(await reopened.innerText()).toContain("D2: ask me");
  expect(await reopened.getByRole("link", { name: "Q1", exact: true }).getAttribute("href")).toBe(`#${refs.scope}`);
  await page.getByRole("link", { name: "see them" }).click();
  const overview = page.getByRole("region", { name: "Overview" });
  await overview.getByRole("button", { name: /^Agent decisions/, expanded: true }).waitFor();
  for (const label of ["D1 Route", "D2 Storage", "D3 Delivery"])
    expect(await overview.getByRole("link", { name: label }).isVisible()).toBe(true);
  await overview.getByRole("link", { name: "D2 Storage" }).click();
  await page.getByRole("link", { name: "Reopened in Q2" }).click();
  await reopened.getByRole("link", { name: "Q1", exact: true }).click();
  await words.waitFor();
  expect(await original.getByRole("link", { name: "Your answer led to Q2" }).getAttribute("href")).toBe(`#${next}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
  await page.close();
}, 10000);

test("a chat message reopens an agent decision and the question quotes it without naming an answer", async () => {
  const { live, flow } = open("Object in chat");
  const { storage } = cli(["submit"], { kind: "assumed", decision: "Storage", ref: "storage", pick: "keep the old file", why: "The file is small." },
    { kind: "stage", state: "finished", result: "Settled.", meaning: ["The file stays."] }).refs;
  cli(["open", "--flow", flow, "--skill", "implement", "--status", "Asking about storage."]);
  const { confirm } = cli(["submit"], round(question("confirm", { reopens: storage, reopened_by_message: "D1: ask me, the file leaks" }))).refs;
  const page = await browser.newPage({ viewport: { width: 880, height: 800 } });
  page.setDefaultTimeout(3500);
  await page.goto(`${live.url}#${confirm}`);
  const asked = page.locator(`#${confirm}`);
  await asked.getByText(/Was agent decision D1/).waitFor();
  expect(await asked.innerText()).toContain("“D1: ask me, the file leaks”");
  expect(await asked.getByRole("link", { name: /Reopens an Assumed pick/ }).getAttribute("href")).toBe(`#${storage}`);
  expect(await asked.getByRole("link", { name: /answer/i }).count()).toBe(0);
  await page.close();
}, 10_000);

test("an open question shows why an answer is missing, not a pick, and a withdrawal keeps its reason", async () => {
  const { live, stage } = open("Wait for a reply");
  const { refs } = cli(["submit"], round(question("first"), question("second"), question("third"), question("duplicate")));
  cli(["submit"], answer(refs.first, { status: "cancelled" }), answer(refs.second, { status: "timed-out", picks: ["A"] }),
    answer(refs.third, { status: "empty" }), { kind: "retire", question: refs.duplicate, reason: "a copy of Q1" });
  const page = await browser.newPage();
  await page.goto(`${live.url}#${stage}`);
  await page.locator(`#${refs.first}`).getByText("Q1 · waits for you · you closed the picker").waitFor({ timeout: 2500 });
  expect(await page.getByRole("button", { name: /Q2 .*waits for you · timed out/ }).isVisible()).toBe(true);
  expect(await page.getByRole("button", { name: /Q3 .*waits for you · empty answer/ }).isVisible()).toBe(true);
  expect(await page.getByRole("button", { name: /Q4 .*taken back, a copy of Q1/ }).isVisible()).toBe(true);
  await page.close();
});

test("a captured note image opens beside the exact words and a previous Document note stays readable", async () => {
  const { live } = open("Preserve old notes");
  const { refs } = cli(["submit"], round(question("preview")));
  writeFileSync(join(root, "note.png"), PNG);
  const text = "  keep `this` <literal>\n[Image #1]";
  const recorded = cli(["submit"], attachment("picture", "image", { path: "note.png" }),
    { ...picked(refs.preview, "A"), notes: [{ option: "A", text, reading: "Keep this preview.", images: ["picture"] }] },
    { kind: "result", ref: "old", shape: "document", title: "Native selected-option Note", sections: [
      { heading: "A. First", blocks: [{ prose: `[View question](#${refs.preview})` }, { code: "Saved before the upgrade" }] },
    ] });
  const server = await browser.newPage({ javaScriptEnabled: false });
  await server.goto(live.url);
  expect(await server.locator(`#${refs.preview}`).textContent()).toContain(text);
  await server.close();
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  await page.goto(`${live.url}#${recorded.refs.old}`);
  await page.getByText("Saved before the upgrade", { exact: true }).waitFor();
  await page.getByRole("link", { name: "View question" }).click();
  const original = page.locator(`#${refs.preview}`);
  await original.getByRole("img", { name: "Caption of picture" }).waitFor();
  expect(await original.innerText()).toContain(text);
  await actThroughReader(page, "Enlarge figure: Caption of picture", "press");
  await page.getByRole("dialog", { name: "Caption of picture" }).waitFor();
  await page.close();
}, 10000);
