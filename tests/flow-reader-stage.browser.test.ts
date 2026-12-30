import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { decisionBrief } from "./support/decision-brief.ts";
import { ENV } from "./support/fixture.ts";
import { seedStoredQuestion } from "./support/flow-store.ts";

type ReaderAgent = ReturnType<typeof import("@ui-sdk/vue/agent").createAgent>;

const SCRIPT = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");
const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-stage-")));
const home = join(root, "home");
const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const port = socket.port;
socket.stop(true);

function cli(args: string[], items?: object[]) {
  const result = Bun.spawnSync([process.execPath, SCRIPT, ...args, "--home", home, "--session", "01a22b1b-2706-746d-b09d-c6431e966bf1", "--agent", "stage-fixture"], {
    cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
    stdin: items ? new TextEncoder().encode(JSON.stringify({ version: 1, items })) : "ignore",
    stdout: "pipe", stderr: "pipe",
  });
  if (result.exitCode !== 0) throw new Error(`flow-page ${args.join(" ")}: ${result.stderr.toString()}`);
  return JSON.parse(result.stdout.toString());
}

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch({ headless: true }); });
afterAll(async () => {
  await browser?.close();
  try { cli(["host", "stop"]); } catch {}
  rmSync(root, { recursive: true, force: true });
});

const capture = async (page: Page, frame: string, theme: "light" | "dark", height = 1100, width = 880) => {
  const dir = process.env.FLOW_STAGE_PROOF_DIR;
  if (!dir) return;
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme: theme });
  await page.evaluate(async () => { await document.fonts.ready; });
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ animations: "disabled", path: join(dir, `${frame}.png`) });
  writeFileSync(join(dir, `${frame}.aria.txt`), await page.locator("body").ariaSnapshot());
  const geometry = await page.evaluate(() => {
    const box = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el) return undefined;
      const { x, y, width, height } = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      return { x, y, width, height, font: css.fontFamily, fontSize: css.fontSize, lineHeight: css.lineHeight, bg: css.backgroundColor, color: css.color, radius: css.borderRadius, padding: css.padding, outlineWidth: css.outlineWidth, outlineOffset: css.outlineOffset };
    };
    return {
      viewport: { width: innerWidth, height: innerHeight }, scroll: scrollY,
      body: box("body"), bar: box("nav.bar"), stage: box(".stage-view:not([hidden])"),
      catchUp: box(".catch-up"), card: box(".stage-view:not([hidden]) > [data-stage-card]"),
      title: box(".stage-view:not([hidden]) > [data-stage-card] h2"),
      earlier: box('.stage-view:not([hidden]) > [id$="-earlier"] > button'),
      later: box('.stage-view:not([hidden]) > [id$="-later"] > button'), focus: box(":focus-visible"),
    };
  });
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const { root: { nodeId } } = await cdp.send("DOM.getDocument");
    const fonts: Record<string, unknown> = {};
    for (const [role, selector] of [
      ["text", ".catch-up .goal"],
      ["title", ".stage-view:not([hidden]) > [data-stage-card] h2"],
    ]) {
      const match = await cdp.send("DOM.querySelector", { nodeId, selector: selector! });
      if (match.nodeId) fonts[role!] = (await cdp.send("CSS.getPlatformFontsForNode", { nodeId: match.nodeId })).fonts;
    }
    writeFileSync(join(dir, `${frame}.json`), JSON.stringify({ theme, ...geometry, fonts }, null, 2));
  } finally { await cdp.detach(); }
};

const bridge = (page: Page, label: string, action: "press" | "setOpen" | "setChecked", value = true) => page.evaluate(async ({ label, action, value }) => {
  const agent = (window as unknown as { flowReaderAgent: ReaderAgent }).flowReaderAgent;
  const entry = agent.snapshot().find(entry => entry.label === label || entry.label?.startsWith(`${label} `));
  if (!entry) throw new Error(`Agent cannot find ${label}: ${JSON.stringify(agent.snapshot())}`);
  return agent.act({ steps: [{ ref: entry.ref, action, ...(action !== "press" ? { args: [value] } : {}) }] });
}, { label, action, value });

const title = "Where should the review start?";
test("the agent can open menu destinations and change reader preferences without answering", async () => {
  const flow = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Read the decision"]);
  const { refs } = cli(["submit"], [
    { kind: "background", ref: "context", title: "Why the report changed", summary: "The policy changed.", sections: [{ heading: "Policy", body: "Use the new policy." }], sources: ["Policy"] },
    { kind: "round", now: "The choice is ready.", questions: [{ ref: "ask", title, description: "Pick a starting point.", needs: [{ kind: "prose", need: "Know where review starts." }], options: [{ label: "Draft", does: "Read the draft.", gains: ["Catch gaps."], costs: ["Wait for review."] }], brief: decisionBrief("the draft") }] },
  ]);
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  try {
    await page.goto(flow.live.url);
    await page.waitForFunction(() => "flowReaderAgent" in window);
    expect((await bridge(page, "Stages", "setOpen")).ok).toBe(true);
    expect((await bridge(page, "Research", "press")).ok).toBe(true);
    await page.getByRole("region", { name: "Research", exact: true }).waitFor();
    expect((await bridge(page, "Contents", "setOpen")).ok).toBe(true);
    expect((await bridge(page, "Background", "press")).ok).toBe(true);
    await page.getByRole("heading", { name: "Why the report changed", exact: true }).waitFor();
    expect(await page.getByRole("button", { name: /^Earlier in this Stage/ }).getAttribute("aria-expanded")).toBe("true");
    expect((await bridge(page, "Reader", "setOpen")).ok).toBe(true);
    expect((await bridge(page, "Dark", "press")).ok).toBe(true);
    expect(await page.locator("html").getAttribute("data-theme")).toBe("dark");
    expect((await bridge(page, "Single-key shortcuts", "setChecked", false)).ok).toBe(true);
    await page.keyboard.press("Escape");
    await page.reload();
    await page.getByRole("heading", { name: "Why the report changed", exact: true }).waitFor();
    await page.keyboard.press("g");
    expect(await page.getByRole("dialog", { name: "Contents" }).count()).toBe(0);
    await page.getByRole("button", { name: "Reader", exact: true }).click();
    expect(await page.getByRole("dialog", { name: "Reader" }).getByText("Next thing that needs you", { exact: false }).isVisible()).toBe(true);
    const shortcuts = page.getByRole("switch", { name: "Single-key shortcuts" });
    expect(await shortcuts.getAttribute("aria-checked")).toBe("false");
    await shortcuts.click();
    await page.keyboard.press("Escape");
    await page.keyboard.press("g");
    await page.getByRole("dialog", { name: "Contents" }).waitFor();
    expect(cli(["show", "--flow", flow.flow]).next).toEqual([refs.ask]);
  } finally { await page.close(); }
});

test("the Reader trigger shows hover only to a fine pointer", async () => {
  const flow = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Open Reader settings"]);
  for (const hasTouch of [false, true]) {
    const page = await browser.newPage({ hasTouch });
    try {
      await page.goto(flow.live.url);
      const button = page.getByRole("button", { name: "Reader", exact: true });
      const canHover = await page.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches);
      expect(canHover).toBe(!hasTouch);
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send("DOM.enable");
        await cdp.send("CSS.enable");
        const { root: { nodeId } } = await cdp.send("DOM.getDocument");
        const trigger = await cdp.send("DOM.querySelector", { nodeId, selector: "#flow-reader" });
        const color = () => button.evaluate(el => getComputedStyle(el).backgroundColor);
        const before = await color();
        await cdp.send("CSS.forcePseudoState", { nodeId: trigger.nodeId, forcedPseudoClasses: ["hover"] });
        expect(await color() !== before).toBe(!hasTouch);
      } finally { await cdp.detach(); }
    } finally { await page.close(); }
  }
});

test("a Stage opens on a Catch-up and one question, with other entries in rows", async () => {
  const flow = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Plan the review"]);
  const { refs } = cli(["submit"], [
    { kind: "result", ref: "notes", shape: "document", title: "Review notes", sections: [{ heading: "Scope", blocks: [{ prose: "Read the draft first." }] }] },
    { kind: "round", now: "The draft is ready for review.", questions: [
      { ref: "first", short_name: "starting point", title, description: "Pick the starting point.",
        needs: [{ kind: "prose", need: "Describe the starting point." }],
        options: [{ label: "Start with the draft", does: "Read the draft", gains: ["Find gaps"], costs: ["Wait for feedback"] }],
        brief: decisionBrief("the review") },
      { ref: "later", short_name: "next reader", title: "Who reads next?", description: "Pick the next reader.",
        needs: [{ kind: "prose", need: "Describe who reads next." }],
        options: [{ label: "Ask the editor", does: "Send the draft", gains: ["Get feedback"], costs: ["Wait for the editor"] }],
        brief: decisionBrief("the next reader") },
    ] },
  ]);
  const page = await browser.newPage({ viewport: { width: 880, height: 740 } });
  page.setDefaultTimeout(5000);
  const browserErrors: string[] = [];
  page.on("pageerror", error => browserErrors.push(error.stack ?? error.message));
  try {
    await page.goto(`${flow.live.url}#${refs.first}`);
    const card = page.getByRole("heading", { name: title, exact: true });
    await card.waitFor({ timeout: 5000 });
    const stage = page.getByRole("region", { name: "Implement", exact: true });
    const bar = page.getByRole("navigation", { name: "Flow navigation" });
    expect(await page.getByText("Goal: Check the release before shipping.", { exact: true }).isVisible()).toBe(true);
    expect(await page.getByLabel("Catch-up").getByText("The draft is ready for review.", { exact: true }).isVisible()).toBe(true);
    const earlier = stage.getByRole("button", { name: /Earlier in this Stage.*1 entr/ });
    const later = stage.getByRole("button", { name: /Later in this Stage.*1 waiting for you/ });
    expect(await earlier.isVisible()).toBe(true);
    expect(await later.isVisible()).toBe(true);
    expect(await stage.getByRole("heading", { name: "Who reads next?" }).isVisible()).toBe(false);
    expect(await bar.evaluate(el => el.getBoundingClientRect().height)).toBe(36);
    expect(await card.evaluate(el => [getComputedStyle(el).fontSize, getComputedStyle(el).lineHeight])).toEqual(["18px", "24px"]);
    expect(await stage.evaluate(el => [el.getBoundingClientRect().x, el.getBoundingClientRect().width])).toEqual([24, 832]);
    expect(await earlier.evaluate(el => el.getBoundingClientRect().height)).toBe(28);
    await capture(page, "6466", "dark", 1684, 1200);
    await page.setViewportSize({ width: 880, height: 740 });

    const before = (await earlier.boundingBox())!.y;
    expect(await stage.getByRole("link", { name: title, exact: true }).count()).toBe(0);
    expect((await bridge(page, "Earlier in this Stage", "setOpen")).ok).toBe(true);
    await stage.getByRole("button", { name: /^Review notes/ }).waitFor();
    expect((await earlier.boundingBox())!.y).toBeCloseTo(before, 0);
    expect((await bridge(page, "Later in this Stage", "setOpen")).ok).toBe(true);
    await stage.getByRole("button", { name: /Who reads next/ }).waitFor();
    expect(await stage.getByRole("heading", { name: "Who reads next?" }).isVisible()).toBe(false);
    for (const control of ["Stages", "Contents", "Reader"]) {
      expect((await bridge(page, control, "setOpen")).ok).toBe(true);
      await page.getByRole("dialog", { name: control, exact: true }).waitFor();
      await page.keyboard.press("Escape");
    }
    expect(await stage.getByRole("button", { name: /^(Details|Why I am asking you|Sources)$/ }).count()).toBe(0);
    expect(cli(["show", "--flow", flow.flow]).next).toEqual([refs.first, refs.later]);
    await page.keyboard.press("n");
    await stage.getByRole("heading", { name: "Who reads next?", exact: true }).waitFor();
    expect(new URL(page.url()).hash).toBe(`#${refs.later}`);
    await page.keyboard.press("n");
    await card.waitFor();
    expect(new URL(page.url()).hash).toBe(`#${refs.first}`);
    const earlierStop = await earlier.getAttribute("id");
    await page.keyboard.press("j");
    await page.waitForFunction(id => document.activeElement?.id === id, earlierStop);
    await page.keyboard.press("k");
    await page.waitForFunction(id => document.activeElement?.id === id, refs.first);
    await page.keyboard.press("g");
    await page.getByRole("dialog", { name: "Contents" }).getByRole("link", { name: /Who reads next/ }).click();
    await stage.getByRole("heading", { name: "Who reads next?", exact: true }).waitFor();
    expect(await later.getAttribute("aria-expanded")).toBe("true");
    expect(await card.isVisible()).toBe(true);
    await page.keyboard.press("n");
    expect(new URL(page.url()).hash).toBe(`#${refs.first}`);
  } catch (error) {
    console.error(browserErrors.join("\n"));
    console.error(await page.locator("body").ariaSnapshot({ timeout: 2000 }).catch(() => "No body"));
    const log = join(home, ".vstack", "host", "host.log");
    if (existsSync(log)) console.error(readFileSync(log, "utf8").replace(/\b[0-9a-f]{64}\b/g, "[redacted]").slice(-6000));
    throw error;
  } finally { await page.close(); }
});

test("the question shows tradeoffs and all figures without tagging the As-today option", async () => {
  const flow = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Set a review route"]);
  writeFileSync(join(root, "choices.mmd"), "flowchart LR\ns[New draft] -->|A| r[Full review]\ns -->|B| q[Quick review]\n");
  writeFileSync(join(root, "context.mmd"), "flowchart LR\ns[Draft] --> r[Review] --> p[Publish]\n");
  const question = "Which review should a new draft get?";
  const { no_as_today: _, ...brief } = decisionBrief("review routes", { recommended: true });
  const submission = cli(["submit"], [
    { kind: "attachment", ref: "choices", type: "mermaid", path: "choices.mmd", caption: "How a draft reaches review", origin: "Review plan" },
    { kind: "attachment", ref: "context", type: "mermaid", path: "context.mmd", caption: "How a draft reaches publication", origin: "Release plan" },
    { kind: "round", now: "Both review routes are ready.", questions: [
      { ref: "review", short_name: "review scope", title: question, bigger: true, description: "A full pass catches more before you publish.",
        example: "For example, a full pass checks every source.",
        needs: [{ kind: "option-diagram", need: "Compare the routes." }, { kind: "context-diagram", need: "Understand the publication order." }],
        figures: [{ attachment: "choices", kind: "option-diagram" }, { attachment: "context", kind: "context-diagram" }],
        today: [{ text: "Editors only read the changes.", source: "Review handbook" }],
        terms: [{ term: "Full review", text: "Read the complete draft." }],
        brief, options: [
          { label: "Run the full review", does: "Check every source.", gains: ["Catch missed sources.", "Keep links current.", "Verify earlier changes."], costs: ["One more reading pass.", "A longer review for the author who supplied the sources."], recommended: "The sources changed." },
          { label: "Keep the quick review", does: "Check the changes.", gains: ["Release today."], costs: ["Miss unchanged sources."], as_today: true },
        ] },
      { ref: "format", short_name: "feedback format", title: "Which feedback format should we add?", bigger: true,
        description: "Neither format exists today.",
        needs: [{ kind: "before-after", need: "See the earlier review." }],
        figures: [{ attachment: "context", kind: "before-after" }],
        brief: decisionBrief("feedback formats"), options: [
          { label: "Send a form", does: "Send each reviewer a form.", gains: ["Comparable feedback."], costs: ["Set up the form."] },
          { label: "Hold a meeting", does: "Talk to reviewers together.", gains: ["Answer questions at once."], costs: ["Find a meeting time."] },
          { label: "Collect notes", does: "Read each reviewer's notes.", gains: ["No meeting needed."], costs: ["Compare different layouts."] },
        ] },
    ] },
  ]);
  expect(submission.ask.questions[0].question).toBe(`Q1. ${question}`);
  const page = await browser.newPage({ viewport: { width: 880, height: 1100 }, colorScheme: "dark" });
  page.setDefaultTimeout(5000);
  try {
    await page.goto(`${flow.live.url}#${submission.refs.review}`);
    const card = page.locator(`#${submission.refs.review}`);
    const options = card.getByRole("list", { name: "Choices" });
    await options.waitFor();
    expect(await options.getByText("as today", { exact: true }).count()).toBe(0);
    expect(await options.getByRole("heading").first().getByText("recommended", { exact: true }).isVisible()).toBe(true);
    expect(await options.getByRole("heading").last().innerText()).toBe("Keep the quick review");
    const first = options.getByRole("listitem").first();
    expect((await first.innerText()).replace(/\s+/g, " ")).toMatch(/Check every source\. The sources changed\. Pros Catch missed sources\. Keep links current\. Verify earlier changes\. Cons One more reading pass\. A longer review/);
    expect(await options.getByText("A", { exact: true }).evaluate(el => getComputedStyle(el).backgroundColor)).toBe(await options.getByText("B", { exact: true }).evaluate(el => getComputedStyle(el).backgroundColor));
    expect(await card.getByText("bigger decision, take your time").isVisible()).toBe(true);
    const deciding = card.getByRole("img", { name: "How a draft reaches review" });
    await deciding.locator("svg").waitFor();
    expect(await deciding.locator("text").allTextContents()).toContain("B");
    expect(await card.getByRole("img", { name: "How a draft reaches publication" }).isVisible()).toBe(true);
    expect(await card.getByText("Compare the routes.").count()).toBe(0);
    await capture(page, "7022", "dark");
    await capture(page, "9949", "light");
    await capture(page, "6853", "dark");
    await capture(page, "10092", "light");
    await assertFigureDialog(page, "How a draft reaches review");
    await card.getByRole("img", { name: "How a draft reaches publication" }).locator("svg").waitFor();
    expect(await card.getByText("Check every source.", { exact: true }).isVisible()).toBe(true);
    expect(await card.getByText("What I checked").count()).toBe(0);
    expect(await card.getByText("Review handbook").count()).toBe(0);
    await capture(page, "13313", "dark", 1221);
    await page.keyboard.press("n");
    const next = page.locator(`#${submission.refs.format}`);
    await next.getByRole("heading", { name: "Which feedback format should we add?" }).waitFor();
    expect(await next.getByText("bigger decision, take your time").isVisible()).toBe(true);
    expect(await next.getByText("as today", { exact: true }).count()).toBe(0);
    expect(await next.getByText("No recommendation", { exact: true }).isVisible()).toBe(true);
    await page.evaluate(() => scrollTo(0, 0));
    await capture(page, "30268", "dark");
    await capture(page, "16457-no-recommendation", "dark", 1072);
    const supporting = next.getByRole("img", { name: "How a draft reaches publication" });
    expect(await next.getByRole("list", { name: "Choices" }).getByText("recommended", { exact: true }).count()).toBe(0);
    await supporting.locator("svg").waitFor();
  } finally { await page.close(); }
});

async function assertFigureDialog(page: Page, caption: string) {
  const trigger = page.getByRole("button", { name: `Enlarge figure: ${caption}`, exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: caption });
  await dialog.waitFor();
  expect(await dialog.getByRole("button", { name: "Source", exact: true }).isVisible()).toBe(true);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  expect(await trigger.evaluate(el => el === document.activeElement)).toBe(true);
}

test("the pill opens the oldest question in another Stage, while n stays in a Stage with no questions", async () => {
  const flow = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Route older decisions"]);
  const oldTitle = "Should an older review keep the one draft already approved by the editor, or make the reviewer select the entire release checklist again?";
  const old = seedStoredQuestion(home, flow.flow, flow.stage, {
    title: oldTitle, description: "The stored question has no new Decision brief fields.",
    options: [{ label: "A. Keep the draft", does: "Open the approved draft.", gains: ["Keep the work."], costs: ["Read an earlier draft."] }],
  });
  const competitor = cli(["open", "--status", "Reviewing the change.", "--flow", flow.flow, "--parent", flow.stage, "--skill", "code-review"]);
  const newer = cli(["submit"], [{ kind: "round", now: "The signoff is a newer question.", questions: [{
    ref: "newer", title: "Who should sign off?", description: "Choose a reviewer.",
    needs: [{ kind: "prose", need: "Name the reviewer." }], brief: decisionBrief("the signoff"),
    options: [{ label: "Ask the editor", does: "Send the draft.", gains: ["Get a signoff."], costs: ["Wait for a response."] }],
  }] }]).refs.newer;
  const working = cli(["open", "--status", "Reviewing the change.", "--flow", flow.flow, "--parent", flow.stage, "--skill", "implement"]);
  const older = cli(["submit"], [{ kind: "result", ref: "older", shape: "document", title: "Early review", sections: [{ heading: "Draft", blocks: [{ prose: "An earlier note." }] }] }]);
  const latest = cli(["submit"], [{ kind: "result", ref: "latest", shape: "document", title: "Review update", sections: [{ heading: "Draft", blocks: [{ prose: "The new draft is ready." }] }] }]);
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  try {
    await page.goto(`${flow.live.url}#${working.stage}`);
    const stage = page.getByRole("region", { name: "Implement", exact: true });
    await stage.getByRole("heading", { name: "Review update" }).waitFor();
    expect(await stage.getByRole("heading", { name: "Early review" }).isVisible()).toBe(false);
    expect(await stage.getByText("This Stage has no open questions.").isVisible()).toBe(true);
    await page.keyboard.press("n");
    expect(new URL(page.url()).hash).toBe(`#${working.stage}`);
    await page.getByRole("button", { name: "Needs you · 2" }).click();
    const card = page.getByRole("heading", { name: oldTitle, exact: true });
    await card.waitFor();
    expect(new URL(page.url()).hash).toBe(`#${old}`);
    expect(await page.getByText("as today", { exact: true }).count()).toBe(0);
    expect(await page.getByText("bigger decision, take your time").count()).toBe(0);
    await capture(page, "8566", "dark");
    await capture(page, "16457", "dark", 1072);
    cli(["submit", "--flow", flow.flow, "--stage", flow.stage], [{ kind: "answer", question: old, response: { status: "answered", picks: ["A"] } }]);
    const answer = page.locator(`#${old}`).getByRole("button", { name: /You: .*Keep the draft/, expanded: false });
    await answer.click();
    expect(await page.getByText("your pick", { exact: true }).isVisible()).toBe(true);
    expect(await page.getByText("The stored question has no new Decision brief fields.").isVisible()).toBe(true);
    await page.getByRole("button", { name: "Needs you · 1" }).waitFor();
    cli(["submit", "--flow", flow.flow, "--stage", competitor.stage], [
      { kind: "answer", question: newer, response: { status: "answered", picks: ["A"] } },
      { kind: "stage", state: "finished", result: "Review complete.", meaning: ["Keep the draft."] },
    ]);
    await page.getByRole("button", { name: /Needs you/ }).waitFor({ state: "hidden" });
    expect(await page.getByRole("button", { name: /Needs you/ }).count()).toBe(0);
    expect(await page.getByLabel("Catch-up").getByText("Nothing is waiting on you.").isVisible()).toBe(true);
    cli(["submit", "--flow", flow.flow, "--stage", working.stage], [{ kind: "stage", state: "finished", result: "Review complete." }]);
    cli(["submit", "--flow", flow.flow, "--stage", flow.stage], [
      { kind: "result", shape: "document", title: "Legacy decision archived", sections: [{ heading: "Outcome", blocks: [{ prose: "The approved draft remains." }] }] },
      { kind: "stage", state: "finished", result: "Review complete.", meaning: ["The approved draft remains."] },
    ]);
    await page.getByLabel("Catch-up").getByText("Nothing is waiting on you.", { exact: true }).waitFor();
    await page.goto(`${flow.live.url}#${flow.stage}`);
    await page.getByRole("button", { name: /^Legacy decision archived/ }).waitFor();
    expect(await page.getByRole("button", { name: /Earlier in this Stage/ }).count()).toBe(0);
    const row = page.getByRole("button", { name: new RegExp(oldTitle.replace(/\?$/, "\\?")) });
    await row.waitFor();
    const rowBox = (await row.boundingBox())!;
    await row.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    expect(await row.locator(".fold-label").evaluate(title =>
      title.scrollWidth <= title.clientWidth && title.scrollHeight <= title.clientHeight)).toBe(true);
    expect(await row.evaluate(el => {
      const style = getComputedStyle(el);
      return [el === document.activeElement, style.outlineWidth, style.outlineOffset, style.borderRadius];
    })).toEqual([true, "2px", "0px", "4px"]);
    expect(await row.boundingBox()).toEqual(rowBox);
    await capture(page, "16457", "dark", 1072);
    expect(older.refs.older).not.toBe(latest.refs.latest);
  } finally { await page.close(); }
});
