import { expect, test } from "bun:test";
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { copyTree } from "./support/copy-tree.ts";
import { ENV, git } from "./support/fixture.ts";
import { decisionBrief } from "./support/decision-brief.ts";
import { installFlowRuntimePackage } from "./support/flow-runtime-package.ts";
import { openProgress } from "./support/reader-layout.ts";

type Receipt = { flow: string; stage: string; revision: number; live: { state: string; url?: string; error?: string }; refs: Record<string, string> };
type Versions = { revision: number; hostGeneration: string; readerGeneration: string };

test("generation swaps refresh unchanged content and restore the reading position and disclosures without writes", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-reload-")));
  const home = join(root, "home"), project = join(root, "project"), skills = join(root, "plugin/skills");
  mkdirSync(project, { recursive: true });
  for (const name of ["flow-page", "vstack-tmp", "vstack-figures"]) copyTree(join(import.meta.dir, "../plugin/skills", name), join(skills, name));
  if (process.env.FLOW_READER_ASSETS) {
    rmSync(join(skills, "flow-page/reader"), { recursive: true });
    copyTree(process.env.FLOW_READER_ASSETS, join(skills, "flow-page/reader"));
  }
  if (process.env.FLOW_READER_SERVER) {
    mkdirSync(join(skills, "flow-page/reader/server"), { recursive: true });
    copyFileSync(process.env.FLOW_READER_SERVER, join(skills, "flow-page/reader/server/index.mjs"));
  }
  installFlowRuntimePackage(join(root, "plugin"));
  const installed = join(home, ".omp/plugins/node_modules");
  mkdirSync(installed, { recursive: true });
  symlinkSync(join(root, "plugin"), join(installed, "vstack"));
  const bin = join(root, "bin");
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, "bun"));
  git(project, "init", "-q");
  git(project, "commit", "-q", "--allow-empty", "-m", "seed");
  const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = listener.port;
  listener.stop(true);
  const { FLOW_READER_ASSETS: _candidateAssets, FLOW_READER_SERVER: _candidateServer, ...envWithoutCandidateReader } = ENV;
  const cli = (args: string[], input?: object): Receipt => {
    const child = Bun.spawnSync([process.execPath, join(skills, "flow-page/scripts/flow-page.ts"), ...args, "--session", "reload-fixture", "--agent", "fixture"], {
      cwd: project, env: { ...envWithoutCandidateReader, HOME: home, PATH: `${bin}:${ENV.PATH}`, VSTACK_FLOW_PORT: String(port) },
      stdin: input ? new TextEncoder().encode(JSON.stringify(input)) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (child.exitCode) throw new Error(child.stderr.toString());
    return JSON.parse(child.stdout.toString()) as Receipt;
  };
  const seal = () => {
    const child = Bun.spawnSync([process.execPath, join(skills, "flow-page/scripts/generation.ts"), "seal"], { stdout: "pipe", stderr: "pipe" });
    if (child.exitCode) throw new Error(child.stderr.toString());
  };
  const browser = await chromium.launch({ headless: true });
  try {
    seal();
    const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Automatic reader replacement"]);
    const table = { kind: "result", ref: "evidence", shape: "table", title: "Restart evidence", columns: ["Check"], rows: [{ ref: "restart", cells: ["Host restart"] }] };
    const seed = cli(["submit"], { version: 1, items: [
      table,
      { kind: "result", ref: "context", shape: "document", title: "Long reading context", sections: [{ heading: "Evidence", blocks: [{ prose: "Keep reading the captured evidence. ".repeat(1000) }] }] },
      { kind: "round", now: "The saved draft is ready for review.", questions: [{
        title: "Retain the draft after replacement?",
        ref: "prior",
        description: "Compare the retained draft with the original.",
        brief: decisionBrief("the draft"),
        needs: [{ need: "Know which draft the reader retains.", kind: "prose" }],
        options: [{ label: "Retain", does: "Keeps the unsent text.", gains: ["Continuity"], costs: ["Local browser state"] }],
      }] },
    ] });
    const retry = cli(["submit"], { version: 1, items: [{ kind: "round", now: "The draft still needs a decision.", questions: [{
      ref: "retry", again: seed.refs.prior, title: "Keep the original draft?",
      brief: decisionBrief("the original draft", { again: "The first attempt went unanswered." }),
      description: "Choose which draft to keep.",
      needs: [{ need: "Know which draft each choice keeps.", kind: "prose" }],
      options: [{ label: "Retain", does: "Keeps the original draft.", gains: ["Continuity"], costs: ["No change"] }],
    }] }] }).refs.retry!;
    expect(opened.live).toMatchObject({ state: "serving" });
    const url = opened.live.url;
    if (!url) throw new Error("serving receipt lacks live.url");
    const versions = async () => (await (await fetch(new URL("versions", url))).json()) as Versions;
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    let navigations = 0, contentLoads = 0, readerWrites = 0;
    page.on("request", request => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations++;
      if (request.url() === new URL("content", url).href) contentLoads++;
      if (request.method() === "POST") readerWrites++;
    });
    const bare = await browser.newPage({ viewport: { width: 360, height: 500 } });
    await bare.goto(url);
    const overview = bare.getByRole("region", { name: "Overview", exact: true });
    const question = bare.getByRole("link", { name: /^Open .* Q1$/ });
    await question.waitFor();
    const progress = bare.getByRole("region", { name: "Authored progress", exact: true });
    const progressRow = overview.getByRole("button", { name: /^Progress/ });
    await openProgress(bare);
    await progress.waitFor();
    await progressRow.focus();
    expect(new URL(bare.url()).hash).toBe("#overview:progress-row");
    const attempts = await browser.newPage();
    await attempts.goto(`${url}#${retry}`);
    const retryCard = attempts.locator(`#${retry}`);
    const priorAttempt = retryCard.locator(`a[href="#${seed.refs.prior}"]`);
    await priorAttempt.focus();
    const closedEvidence = await browser.newPage();
    await closedEvidence.goto(`${url}#${retry}-evidence`);
    const explanation = closedEvidence.locator(`#${retry}-context`);
    await explanation.waitFor();
    const closedChoices = await browser.newPage();
    await closedChoices.goto(`${url}#${seed.refs.prior}-choices`);
    const choices = closedChoices.locator(`#${seed.refs.prior}-choices`);
    await choices.waitFor();
    await closedChoices.locator(`#${seed.refs.prior}`).getByRole("button", { name: /^Q1 Retain the draft after replacement\?/ }).click();
    await choices.waitFor({ state: "hidden" });
    await page.goto(`${url}#${seed.refs.evidence}`);
    cli(["submit"], { version: 1, items: [{ ...table, revises: seed.refs.evidence, summary: "A later captured revision." }] });
    await page.getByRole("paragraph").filter({ hasText: /^A later captured revision\.$/ }).waitFor();
    await page.getByRole("button", { name: /^Compare revisions/ }).click();
    await page.getByRole("link", { name: "Open revision 1 →" }).click();
    const historical = page.locator(`#${seed.refs.evidence}-r1`).getByRole("heading", { name: "Restart evidence" });
    await historical.waitFor();
    const earlier = page.getByRole("button", { name: /^Earlier in this Stage/ });
    if (await earlier.getAttribute("aria-expanded") === "false") await earlier.click();
    const context = page.getByRole("button", { name: /^Long reading context/ });
    await context.click();
    const longResult = page.locator(`#${seed.refs.context}`);
    const evidenceSection = longResult.getByRole("button", { name: "Evidence", exact: true });
    await evidenceSection.click();
    await page.evaluate(() => scrollTo(0, 1200));
    const position = await page.evaluate(() => ({ hash: location.hash, y: scrollY }));
    expect(position.y).toBe(1200);
    expect(await longResult.getByText(/^Keep reading the captured evidence/).isVisible()).toBe(true);
    const before = await versions(), loads = contentLoads;
    appendFileSync(join(skills, "flow-page/scripts/fields.ts"), "\n;\n");
    seal();
    for (const end = Date.now() + 15_000; Date.now() < end && (await versions()).hostGeneration === before.hostGeneration;) await Bun.sleep(100);
    expect((await versions()).hostGeneration).not.toBe(before.hostGeneration);
    expect((await versions()).readerGeneration).toBe(before.readerGeneration);
    await page.waitForFunction(() => !document.body.textContent?.includes("The page server stopped."));
    for (const end = Date.now() + 5000; Date.now() < end && contentLoads <= loads;) await Bun.sleep(100);
    expect(contentLoads).toBeGreaterThan(loads);
    expect(navigations).toBe(1);
    expect(await historical.isVisible()).toBe(true);
    const linkedQuestion = seed.refs.prior;
    const legacyQuestion = async (anchor: string, saved: { focus: string; details: number[]; folds: string[] } | { focusKey: string; openDetails: string[] }) => {
      const legacy = await browser.newPage();
      await legacy.addInitScript(place => {
        sessionStorage.setItem(`flow-reader:reload:${location.pathname}`, JSON.stringify({ place }));
      }, { hash: `#${anchor}`, tab: opened.stage, current: linkedQuestion, y: 0, anchor, ...saved });
      await legacy.goto(`${url}#${anchor}`);
      await legacy.waitForFunction(() => sessionStorage.getItem(`flow-reader:reload:${location.pathname}`) === null);
      const restored = [
        await legacy.locator(`#${linkedQuestion}-choices`).isVisible(),
        await legacy.locator(`#${linkedQuestion}-context`).isVisible(),
        await legacy.locator(`#${linkedQuestion}-context`).evaluate(el => el === document.activeElement),
      ];
      await legacy.close();
      return restored;
    };
    const evidence = `${linkedQuestion}-evidence`;
    expect(await legacyQuestion(linkedQuestion, { details: [0], folds: [], focus: "v-6" })).toEqual([true, true, false]);
    expect(await legacyQuestion(evidence, { details: [0], folds: [], focus: evidence })).toEqual([true, true, true]);
    const questionFold = `${linkedQuestion}-fold`;
    expect(await legacyQuestion(evidence, { openDetails: [questionFold], focusKey: `id:${evidence}` })).toEqual([true, true, true]);
    expect(await legacyQuestion(evidence, { openDetails: [questionFold, `${linkedQuestion}-sources-context`], focusKey: `id:${evidence}` })).toEqual([true, true, true]);
    await attempts.evaluate(() => document.fonts.ready.then(() => undefined));
    const attemptPosition = await attempts.evaluate(() => ({ hash: location.hash, y: scrollY }));
    const waitingPages = await Promise.all((["dark", "light"] as const).map(async colorScheme => {
      const waiting = await browser.newPage({ colorScheme, viewport: { width: 880, height: 720 } });
      await waiting.goto(`${url}#${retry}`);
      await waiting.getByRole("heading", { name: "Keep the original draft?", exact: true }).waitFor({ timeout: 5000 });
      await waiting.evaluate(() => {
        let accepted = 0, rejected = 6 * 1024 * 1024;
        while (accepted + 1 < rejected) {
          const length = Math.floor((accepted + rejected) / 2);
          try {
            sessionStorage.setItem("reader-fixture-quota", "x".repeat(length));
            accepted = length;
          } catch (error) {
            if (!(error instanceof DOMException) || error.name !== "QuotaExceededError") throw error;
            rejected = length;
          }
        }
      });
      return { waiting, colorScheme };
    }));
    const stable = await versions();
    const reader = join(skills, "flow-page/reader/index.html"), good = readFileSync(reader, "utf8");
    writeFileSync(reader, good + "\n<!-- incomplete update -->\n");
    await Bun.sleep(2000);
    expect(await versions()).toEqual(stable);
    expect(navigations).toBe(1);
    writeFileSync(reader, good + "\n<!-- complete replacement -->\n");
    seal();
    const generationChanged = (old: string) => {
      const loaded = document.querySelector<HTMLMetaElement>('meta[name="flow-reader-generation"]')?.content;
      return loaded && loaded !== old;
    };
    const proof = process.env.FLOW_READER_EVIDENCE;
    const notice = "A newer version of this page loads when you move to another entry or reload.";
    const reading = [page, bare, attempts, closedEvidence, closedChoices];
    await Promise.all(reading.map(tab => tab.getByRole("status").filter({ hasText: notice }).waitFor({ timeout: 10_000 })));
    expect(navigations).toBe(1);
    expect(await historical.isVisible()).toBe(true);
    expect(await evidenceSection.getAttribute("aria-expanded")).toBe("true");
    await Promise.all(waitingPages.map(async ({ waiting, colorScheme }) => {
      await waiting.getByRole("status").filter({ hasText: notice }).waitFor();
      await waiting.keyboard.press("h");
      await waiting.getByRole("status").filter({ hasText: "A reader update is waiting until this page can save where you were." }).waitFor({ timeout: 10_000 });
      expect(await waiting.locator('meta[name="flow-reader-generation"]').getAttribute("content")).toBe(before.readerGeneration);
      expect(new URL(waiting.url()).hash).toBe("#overview");
      expect(await waiting.getByRole("region", { name: "Overview", exact: true }).isVisible()).toBe(true);
      if (proof) {
        mkdirSync(proof, { recursive: true });
        await waiting.evaluate(() => scrollTo(0, 0));
        const png = await waiting.screenshot();
        await Bun.write(join(proof, `update-waiting-${colorScheme}.webp`), await new Bun.Image(png).webp({ lossless: true }).bytes());
        writeFileSync(join(proof, `update-waiting-${colorScheme}.aria.txt`), await waiting.locator("body").ariaSnapshot());
      }
      await waiting.evaluate(() => sessionStorage.removeItem("reader-fixture-quota"));
      await waiting.keyboard.press("l");
    }));
    await Promise.all(reading.map(tab => tab.reload()));
    await Promise.all([page, bare, attempts, closedEvidence, closedChoices, ...waitingPages.map(({ waiting }) => waiting)].map(async tab => {
      await tab.waitForFunction(generationChanged, before.readerGeneration, { timeout: 20_000 });
      await tab.waitForFunction(() => sessionStorage.getItem(`flow-reader:reload:${location.pathname}`) === null);
    }));
    for (const { waiting } of waitingPages) {
      expect(new URL(waiting.url()).hash).toBe(`#${opened.stage}`);
      expect(await waiting.getByRole("heading", { name: "Keep the original draft?", exact: true }).isVisible()).toBe(true);
      expect(await waiting.evaluate(() => document.activeElement?.id)).toBe(opened.stage);
    }
    expect({
      attempt: [await priorAttempt.isVisible(), await priorAttempt.evaluate(el => document.activeElement === el)],
      explanation: await explanation.isVisible(),
      closedChoices: !(await choices.isVisible()),
    }).toEqual({
      attempt: [true, true],
      explanation: true,
      closedChoices: true,
    });
    expect(await attempts.evaluate(() => location.hash)).toBe(attemptPosition.hash);
    expect(Math.abs(await attempts.evaluate(() => scrollY) - attemptPosition.y)).toBeLessThan(4);
    await progress.waitFor();
    expect(new URL(bare.url()).hash).toBe("#overview:progress-row");
    expect(await question.isVisible()).toBe(true);
    await bare.waitForFunction(() => document.activeElement?.id === "overview:progress-row", undefined, { timeout: 4000 });
    if (proof) {
      mkdirSync(proof, { recursive: true });
      writeFileSync(join(proof, "overview-generation-restored.aria.txt"), await bare.locator("body").ariaSnapshot());
      await bare.screenshot({ path: join(proof, "overview-generation-restored.png"), fullPage: true });
    }
    expect(navigations).toBe(2);
    expect((await versions()).revision).toBe(before.revision);
    expect((await versions()).readerGeneration).not.toBe(before.readerGeneration);
    expect(errors).toEqual([]);
    expect(await historical.isVisible()).toBe(true);
    expect(await longResult.getByText(/^Keep reading the captured evidence/).isVisible()).toBe(true);
    expect(await page.evaluate(() => location.hash)).toBe(position.hash);
    expect(Math.abs(await page.evaluate(() => scrollY) - position.y)).toBeLessThan(4);
    expect(readerWrites).toBe(0);
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
}, 90_000);
