import { setReaderTheme } from "./support/reader-layout.ts";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import type { Learning } from "../plugin/skills/flow-page/scripts/host-api.ts";

const SCRIPT = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");
const proof = process.env.FLOW_READER_EVIDENCE;
async function capture(page: Page, name: string) {
  if (!proof) return;
  mkdirSync(proof, { recursive: true });
  await page.evaluate(async () => { await Promise.all(document.getAnimations().map((a) => a.finished)); });
  await page.screenshot({ path: join(proof, `${name}.png`), fullPage: true });
  writeFileSync(join(proof, `${name}.aria.txt`), await page.locator("body").ariaSnapshot());
}
const finding = { ref: "finding", title: "Keep saved answers", label: "Finding", blocking: true, impact: "A reader loses an answer.", action: "Keep it after reconnecting.", evidence: "Reconnect proof.", location: "answers.ts:42" };

test("all Results retain compact themed rendering, learning progress and isolated prototypes", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-results-")));
  const home = join(root, "home");
  mkdirSync(home);
  const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = socket.port;
  socket.stop(true);
  function cli(args: string[], items?: object[]): any {
    const p = Bun.spawnSync([process.execPath, SCRIPT, ...args, "--home", home, "--session", "01a1c243-9218-7214-af2f-363af599ca19", "--agent", "impl-434"], {
      cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
      stdin: items ? new TextEncoder().encode(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (p.exitCode !== 0) throw new Error(`flow-page ${args.join(" ")}: ${p.stderr}`);
    return JSON.parse(p.stdout.toString());
  }
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "light" });
  try {
    const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Every Result"]);
    writeFileSync(join(root, "artifact.html"), '<!doctype html><button>Try prototype</button><script src="app.js"></script>');
    writeFileSync(join(root, "app.js"), 'document.querySelector("button").onclick = e => e.target.textContent = "Prototype works";');
    const seeded = cli(["submit"], [
      { kind: "attachment", ref: "app", type: "artifact", caption: "Captured prototype", origin: "Browser fixture", revision: "fixture-1", launch: "Open the captured viewer", runtime: "html", bundle: { entry: "index.html", files: [{ path: "index.html", source: "artifact.html" }, { path: "app.js", source: "app.js" }] } },
      { kind: "result", ref: "cards", shape: "cards", title: "Cards", entries: [{ ...finding, location: undefined }] },
      { kind: "result", ref: "review", shape: "review", title: "Review", axes: [{ axis: "standards", status: "findings" }, { axis: "spec", status: "clean", reason: "Covered." }, { axis: "blast-radius", status: "unavailable", reason: "No external caller." }], entries: [{ ...finding, axis: "standards" }] },
      { kind: "result", ref: "ledger", shape: "ledger", title: "Ledger", entries: [
        { ref: "claim", claim: "Reconnect keeps answers.", status: "unproven", evidence: "One local run.", missing_proof: "Restart evidence.", consequence: "Do not claim persistence yet." },
        { ref: "confirmed", claim: "Drafts remain during polling.", status: "confirmed", evidence: "Two candidate poll cycles.", missing_proof: "None for polling.", consequence: "Keep the draft on the current page." },
      ] },
      { kind: "result", ref: "table", shape: "table", title: "Table", columns: ["Target", "Status"], rows: [{ ref: "row", cells: ["reader/app/components/QuizBody.vue", "Covered"] }, { cells: ["Reader link", "Pending"] }] },
      { kind: "result", ref: "document", shape: "document", title: "Document", sections: [{ heading: "Procedure", blocks: [{ prose: "Keep the answer [@source]." }, { list: ["Reconnect", "Read again"], ordered: true }, { code: "const saved = true;\n", language: "ts" }] }], citations: [{ ref: "source", source: "answers.ts:42" }], limitations: ["Local run only."], sources: ["GLOSSARY.md"] },
      { kind: "result", ref: "code", shape: "code", title: "Code and diff", entries: [{ ref: "source", file: "answers.ts", line: 10, language: "ts", code: "const saved = true;\n" }, { ref: "diff", file: "answers.ts", language: "ts", diff: "--- a/answers.ts\n+++ b/answers.ts\n@@ -1 +1 @@\n-const saved = false;\n+const saved = true;\n" }] },
      { kind: "result", ref: "timeline", shape: "timeline", title: "Timeline", entries: [{ ref: "red", title: "Missing persistence", outcome: "failed", time: "2026-11-10T10:00:00Z", detail: "The answer disappeared.", evidence: "Reconnect run." }, { ref: "green", title: "Answer retained", outcome: "succeeded" }] },
      { kind: "result", ref: "comparison", shape: "comparison", title: "Comparison", alternatives: [{ ref: "keep", name: "Keep" }, { ref: "drop", name: "Drop" }], criteria: [{ ref: "durability", name: "Durability" }], assessments: [{ alternative: "keep", criterion: "durability", finding: "Survives reconnect.", evidence: "Browser run." }], verdict: { outcome: "chosen", alternative: "keep", reason: "Readers keep their work." } },
      { kind: "result", ref: "metrics", shape: "metrics", title: "Metrics", workload: "30 reconnects", outcome: "No regression", series: [{ ref: "main", label: "main", baseline: true }, { ref: "branch", label: "branch" }, { ref: "missing", label: "missing" }], measurements: [{ ref: "latency", name: "Latency", unit: "ms", better: "lower", verdict: "better", values: [{ series: "main", value: 10, samples: 30, uncertainty: { plusminus: 1, of: "95% CI" } }, { series: "branch", value: 8, samples: 30 }, { series: "missing", missing: "Not measured" }] }] },
      { kind: "result", ref: "quiz", shape: "quiz", title: "Quiz", questions: [{ ref: "authority", prompt: "What authorizes work?", choices: [{ ref: "ask", label: "A real ask" }, { ref: "quiz", label: "A quiz click" }], answer: { choice: "ask" }, explanation: "A quiz grants no consent." }, { ref: "sum", prompt: "Two plus three?", answer: { number: 5 }, explanation: "Five." }, { ref: "word", prompt: "Type Flow", answer: { text: ["Flow"] }, explanation: "A learning answer." }] },
      { kind: "result", ref: "demo", shape: "prototype", title: "Declarative demo", demo: { values: [{ name: "items", label: "Items", initial: 0 }], states: [{ name: "ready", label: "Ready", description: "You can add an item." }, { name: "full", label: "Full" }], start: "ready", actions: [{ name: "add", label: "Add item", transitions: [{ from: ["ready"], to: "full", set: { items: { add: 1 } } }] }] } },
      { kind: "result", ref: "artifact", shape: "prototype", title: "Isolated artifact", artifact: "app" },
    ]);
    cli(["submit"], [{ kind: "result", revises: seeded.refs.cards, shape: "cards", title: "Cards", entries: [{ ...finding, location: undefined, impact: "Returning readers keep their answers." }] }]);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${opened.live.url}#${seeded.refs.cards}`);
    const openEarlierResult = (title: RegExp) => page.getByRole("button", { name: title, expanded: false }).click();
    for (const title of [/^Review\b/, /^Ledger\b/, /^Table\b/, /^Document\b/, /^Code and diff\b/, /^Timeline\b/, /^Comparison\b/, /^Metrics\b/, /^Quiz\b/, /^Declarative demo\b/]) {
      await openEarlierResult(title);
    }
    await page.locator(`#${seeded.refs.artifact} iframe`).waitFor();
    const review = page.locator(`#${seeded.refs.review}`);
    await review.getByRole("button", { name: /Keep saved answers/ }).click();
    const design = [];
    for (const theme of ["Light", "Dark"]) {
      await setReaderTheme(page, theme);
      const demo = page.locator(`#${seeded.refs.demo}`);
      const reset = demo.getByRole("button", { name: "Reset", exact: true });
      const action = demo.getByRole("button", { name: "Add item", exact: true });
      const stateName = demo.getByText("State", { exact: true });
      const stateText = demo.getByText("You can add an item.", { exact: true });
      const code = page.locator(`#${seeded.refs.code}`);
      const codeBlocks = code.locator("pre");
      const paint = (el: Element) => getComputedStyle(el).backgroundColor;
      const table = page.locator(`#${seeded.refs.table}`).getByRole("table");
      design.push({ theme,
        quietReset: await reset.evaluate(paint) !== await action.evaluate(paint),
        oneStateLine: Math.abs((await stateName.boundingBox())!.y - (await stateText.boundingBox())!.y) < 8,
        filledCode: await codeBlocks.first().evaluate(el => getComputedStyle(el).backgroundColor === getComputedStyle(document.body).backgroundColor),
        uniformDiff: await codeBlocks.last().locator(".add").evaluate(paint) === "rgba(0, 0, 0, 0)",
        unsortedMarks: (await table.getByRole("columnheader").allTextContents()).join().includes("↕"),
        rowDividers: await table.locator("tbody tr").first().evaluate(el => getComputedStyle(el.nextElementSibling ?? el).borderTopWidth !== "0px"),
        duplicateFindingLabel: (await review.innerText()).includes("Finding (blocking)"),
        standaloneSource: await page.locator(`#${seeded.refs.artifact}`).getByRole("button", { name: /^Source\b/ }).isVisible(),
      });
      const confirmed = page.getByRole("region", { name: "Ledger", exact: true }).getByRole("button", { name: /Drafts remain during polling.*Confirmed/i });
      expect(await confirmed.isVisible()).toBe(true);
      for (const width of [360, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await capture(page, `${theme.toLowerCase()}-${width}-results`);
        if (proof) {
          for (const ref of ["cards", "review", "ledger", "table", "document", "code", "timeline", "comparison", "metrics", "quiz", "demo", "artifact"]) {
            await page.locator(`#${seeded.refs[ref]}`).screenshot({ path: join(proof, `${theme.toLowerCase()}-${width}-${ref}.png`) });
          }
        }
      }
    }
    expect(design).toEqual(["Light", "Dark"].map(theme => ({ theme, quietReset: true, oneStateLine: true, filledCode: true, uniformDiff: true, unsortedMarks: false, rowDividers: false, duplicateFindingLabel: false, standaloneSource: false })));
    const quizRegion = page.getByRole("region", { name: "Quiz", exact: true });
    expect(await quizRegion.getByRole("radio", { name: "A real ask" }).isVisible()).toBe(true);
    for (const ref of ["cards", "review", "ledger", "table", "document", "code", "timeline", "comparison", "metrics", "quiz", "demo", "artifact"]) expect(await page.locator(`#${seeded.refs[ref]}`).isVisible()).toBe(true);
    expect(await page.getByRole("table", { name: "Review summary" }).innerText()).toContain("Keep saved answers");
    const comparison = page.locator(`#${seeded.refs.comparison}`);
    expect(await comparison.innerText()).toContain("not assessed");
    expect(await comparison.innerText()).toMatch(/chosen:\s*Keep/);
    expect(await comparison.getByRole("columnheader", { name: "Keep · chosen", exact: true }).count()).toBe(1);
    expect(await page.locator(`#${seeded.refs.metrics}`).getByRole("cell", { name: /^-2 \(/ }).isVisible()).toBe(true);
    expect(await page.locator(`#${seeded.refs.metrics}`).innerText()).toMatch(/reported better[\s\S]*missing\s+Not measured/);
    expect(await page.locator(`#${seeded.refs.ledger}`).innerText()).toMatch(/L1\s+Reconnect keeps answers\.\s+unproven/);
    expect(await page.locator(`#${seeded.refs.timeline}`).innerText()).toMatch(/Missing persistence · 10 Nov 10:00\s+failed/);
    expect(await page.getByRole("table", { name: "Review summary" }).innerText()).toMatch(/Standards\s+findings[\s\S]*blocking[\s\S]*Spec\s+clean[\s\S]*does not apply\s+does not apply/);
    expect(await page.locator(`#${seeded.refs.review}`).innerText()).toMatch(/F1\s+Keep saved answers/);
    const code = await page.locator(`#${seeded.refs.code}`).innerText();
    expect(code).toMatch(/C1\s+answers\.ts\s+line 10\s+· ts/);
    expect(code).toMatch(/C2\s+answers\.ts\s+diff · 1 change at line 1\s+--- a\/answers\.ts/);
    for (const ref of ["comparison", "metrics", "review"] as const) {
      const card = page.locator(`[data-reading="${seeded.refs[ref]}"]`);
      const table = card.getByRole("table");
      const cardBox = (await card.boundingBox())!;
      const tableBox = (await table.boundingBox())!;
      expect(tableBox.x - cardBox.x).toBe(16);
      expect(cardBox.x + cardBox.width - tableBox.x - tableBox.width).toBe(16);
    }
    expect(await page.locator(`#${seeded.refs.code} pre`).first().textContent()).toBe("const saved = true;\n");
    expect(await page.locator(`#${seeded.refs["code/source"].replace("/", "-")}-L10`).count()).toBe(1);
    const card = page.locator(`#${seeded.refs.cards}`);
    await card.getByRole("button", { name: /^Compare revisions/ }).press("Enter");
    await card.getByRole("link", { name: "Open revision 1 →" }).click();
    const earlier = card.getByRole("article");
    await earlier.getByRole("button", { name: /Keep saved answers/ }).click();
    expect(await earlier.innerText()).toContain("A reader loses an answer.");
    const demo = page.locator(`#${seeded.refs.demo}`);
    expect(await demo.getByRole("button", { name: "Add item" }).isEnabled()).toBe(true);
    await demo.getByRole("button", { name: "Add item", exact: true }).click();
    expect(await demo.locator("strong").innerText()).toBe("Full");
    expect(await demo.getByRole("button", { name: "Add item", exact: true }).isDisabled()).toBe(true);
    const iframe = page.locator(`#${seeded.refs.artifact} iframe`);
    expect(new URL((await iframe.getAttribute("src"))!).origin).not.toBe(new URL(opened.live.url).origin);
    expect(await iframe.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin");
    await page.frameLocator(`#${seeded.refs.artifact} iframe`).getByRole("button", { name: "Try prototype" }).click();
    expect(await page.frameLocator(`#${seeded.refs.artifact} iframe`).getByRole("button", { name: "Prototype works" }).isVisible()).toBe(true);
    const quiz = page.locator(`#${seeded.refs.quiz}`);
    for (const [colorScheme, text, correct, incorrect] of [
      ["light", "oklch(0.492 0.038 279.3)", "oklch(0.625 0.177 140.4)", "oklch(0.692 0.20405 42.43)"],
      ["dark", "oklch(0.817 0.04 272.9)", "oklch(0.858 0.109 142.7)", "oklch(0.824 0.101 52.6)"],
    ] as const) {
      const themed = await browser.newContext({ colorScheme });
      try {
        await themed.route("**/learning", (route) => route.request().method() === "POST" ? route.abort() : route.continue());
        const quizPage = await themed.newPage();
        await quizPage.goto(`${seeded.live.url}#${seeded.refs.quiz}`);
        await quizPage.waitForFunction(theme => document.documentElement.dataset.theme === theme, colorScheme);
        const question = quizPage.getByRole("radio", { name: "A real ask" }).locator("xpath=ancestor::form");
        for (const [option, feedback, color] of [
          ["A quiz click", /^not yet\b/, incorrect],
          ["A real ask", /^correct\b/, correct],
        ] as const) {
          await question.getByRole("radio", { name: option }).click();
          await question.getByRole("button", { name: "Check answer" }).click();
          const status = question.getByRole("status").filter({ hasText: feedback });
          expect(await status.evaluate(el => getComputedStyle(el).color)).toBe(text);
          expect(await status.locator(".state-dot").evaluate(el => getComputedStyle(el).backgroundColor)).toBe(color);
        }
        expect(await quizPage.getByRole("status").filter({ hasText: "lesson in progress" }).isVisible()).toBe(true);
      } finally { await themed.close(); }
    }
    await page.route("**/learning", (route) => route.request().method() === "POST" ? route.abort() : route.continue());
    const choice = quiz.locator('form[data-question="authority"]');
    const numeric = quiz.locator('form[data-question="sum"]');
    const written = quiz.locator('form[data-question="word"]');
    const radio = choice.getByRole("radio", { name: "A real ask" });
    const numberAnswer = numeric.getByRole("textbox", { name: "Answer" });
    const textAnswer = written.getByRole("textbox", { name: "Answer" });
    for (const [question, message] of [
      [choice, "choose an answer"],
      [written, "enter an answer"],
      [numeric, "enter a number, such as 5 or 2.5"],
    ] as const) {
      const error = question.getByText(message, { exact: true });
      if (question === numeric) await numberAnswer.fill("about 5");
      expect(await error.isVisible()).toBe(false);
      await question.getByRole("button", { name: "Check answer" }).click();
      await error.waitFor({ timeout: 5000 });
      const fields = question.getByRole(question === choice ? "radio" : "textbox");
      for (const field of await fields.all()) {
        expect(await field.getAttribute("aria-invalid")).toBe("true");
        expect(await field.getAttribute("aria-describedby")).toBe(await error.evaluate(el => el.closest("[role=alert]")?.id ?? null));
        expect(await field.getAttribute("aria-describedby")).not.toBeNull();
      }
    }
    expect(await numberAnswer.getAttribute("inputmode")).toBe("decimal");
    expect(await numberAnswer.inputValue()).toBe("about 5");
    expect(await quiz.getByText(/Attempts:/).count()).toBe(0);
    if (proof) {
      for (const theme of ["Dark", "Light"]) {
        await setReaderTheme(page, theme);
        await numberAnswer.focus();
        const name = `quiz-invalid-${theme.toLowerCase()}`;
        await quiz.screenshot({ path: join(proof, `${name}.png`) });
        writeFileSync(join(proof, `${name}.aria.txt`), await quiz.ariaSnapshot());
      }
    }
    await radio.focus();
    await radio.press("Space");
    await choice.getByText("choose an answer", { exact: true }).waitFor({ state: "hidden" });
    expect(await radio.getAttribute("aria-invalid")).not.toBe("true");
    await radio.press("Enter");
    await choice.getByRole("status").getByText("correct", { exact: true }).waitFor();
    await numberAnswer.fill("05.0");
    await numeric.getByText("enter a number, such as 5 or 2.5", { exact: true }).waitFor({ state: "hidden" });
    expect(await numberAnswer.getAttribute("aria-describedby")).toBeNull();
    await numberAnswer.press("Enter");
    await numeric.getByRole("status").getByText("correct", { exact: true }).waitFor();
    await textAnswer.fill("Flow");
    await written.getByText("enter an answer", { exact: true }).waitFor({ state: "hidden" });
    expect(await textAnswer.getAttribute("aria-invalid")).not.toBe("true");
    await textAnswer.press("Enter");
    await written.getByRole("status").getByText("correct", { exact: true }).waitFor();
    await page.waitForFunction((id) => document.getElementById(id)!.textContent!.includes("3 attempt(s) saved"), seeded.refs.quiz);
    expect(await quiz.innerText()).toContain("lesson complete");
    await page.goto(`${opened.live.url}#${seeded.refs.quiz}`);
    await page.reload();
    await quiz.waitFor();
    expect(await quiz.innerText()).toContain("lesson complete");
    await openEarlierResult(/^Declarative demo\b/);
    expect(await demo.locator("strong").innerText()).toBe("Full");
    await page.unroute("**/learning");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForFunction((id) => document.getElementById(id)!.textContent!.includes("Progress saved with the Flow."), seeded.refs.quiz);
    cli(["host", "stop"]);
    const resumed = cli(["show", "--flow", opened.flow]);
    await page.reload();
    await quiz.waitFor();
    expect(await quiz.innerText()).toContain("lesson complete");
    expect(resumed.revision).toBe(seeded.revision + 1);
    const fresh = await browser.newContext();
    try {
      const restored = await fresh.newPage();
      await restored.goto(`${opened.live.url}#${seeded.refs.quiz}`);
      await restored.waitForFunction((id) => document.getElementById(id)?.textContent?.includes("lesson complete"), seeded.refs.quiz);
      expect(await restored.locator(`#${seeded.refs.quiz}`).innerText()).toContain("Attempts: 1.");
      const response = await restored.request.get(new URL("learning", opened.live.url).href);
      expect(response.ok()).toBe(true);
      const { attempts } = await response.json() as Learning;
      expect(attempts.find(attempt => attempt.question === "sum")?.answer).toBe("5");
    } finally { await fresh.close(); }
    await openEarlierResult(/^Declarative demo\b/);
    await demo.getByRole("button", { name: "Reset", exact: true }).click();
    expect(await demo.locator("strong").innerText()).toBe("Ready");
    for (const width of [320, 360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await capture(page, `dark-${width}`);
    }
    const stress = cli(["open", "--status", "Reviewing the change.", "--flow", opened.flow, "--skill", "code-review"]);
    const adverse = cli(["submit"], [
      { kind: "result", ref: "empty", shape: "review", title: "No findings", axes: [{ axis: "standards", status: "clean", reason: "No standards findings." }, { axis: "spec", status: "skipped", reason: "No acceptance changes." }, { axis: "blast-radius", status: "unavailable", reason: "No external caller." }], entries: [] },
      { kind: "result", ref: "large", shape: "table", title: "Long source paths", columns: ["Source", "Status"], rows: Array.from({ length: 1000 }, (_, i) => ({ ref: `row-${i}`, cells: [`reader/app/components/recorded-review-of-reconnection-and-durable-learning-progress-${i}.vue`, i % 2 ? "Covered" : "Not yet measured"] })) },
    ]);
    await page.locator(`#${stress.stage}`).waitFor({ state: "attached" });
    await page.goto(`${opened.live.url}#${stress.stage}`);
    const stressStage = page.getByRole("region", { name: "Code review", exact: true });
    const largeRows = stressStage.locator(`#${adverse.refs.large} tbody tr`);
    await largeRows.nth(999).waitFor();
    expect(await largeRows.count()).toBe(1000);
    await stressStage.getByRole("button", { name: /^Earlier in this Stage/ }).click();
    await openEarlierResult(/^No findings\b/);
    expect(await page.locator(`#${adverse.refs.empty}`).getByRole("cell", { name: "none", exact: true }).count()).toBe(3);
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
}, 120_000);
