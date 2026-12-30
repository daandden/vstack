import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { decisionBrief } from "./support/decision-brief.ts";
import { ENV } from "./support/fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";

const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");
const question = (ref: string, title: string, previous?: { id: string; reason: string }) => ({
  short_name: ref,
  ref, title, description: `Read the ${ref} evidence before choosing.`, needs: [{ need: `Review the ${ref} evidence`, kind: "prose" }],
  brief: decisionBrief(ref, { again: previous?.reason }),
  ...(previous ? { again: previous.id } : {}),
  options: [{ label: "Keep the record", does: `Preserves the ${ref} evidence.`, gains: [`Keeps ${ref} traceable`], costs: [`More ${ref} reading`] }],
});
const result = (ref: string, title: string) => ({ kind: "result", ref, shape: "document", title, sections: [{ heading: "Evidence", blocks: [{ prose: "Keep the source record." }] }] });

async function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-folded-rounds-")));
  const home = join(root, "home");
  mkdirSync(home);
  const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = listener.port;
  listener.stop(true);
  function cli(args: string[], items?: object[]) {
    const child = Bun.spawnSync([process.execPath, script, ...args, "--home", home, "--session", "01a20794-d24f-70b8-8eb7-ca9f864d1cf3", "--agent", "Implement569"], {
      cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
      stdin: items ? new TextEncoder().encode(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (child.exitCode !== 0) throw new Error(`flow-page ${args.join(" ")}: ${child.stderr.toString()}`);
    return JSON.parse(child.stdout.toString());
  }
  const browser = await chromium.launch({ headless: true });
  return { home, cli, browser, async close() { await browser.close(); cli(["host", "stop"]); rmSync(root, { recursive: true, force: true }); } };
}

test("finished rows open through the agent bridge and only show recorded facts", async () => {
  const f = await fixture();
  try {
    const flow = f.cli(["open", "--status", "Reading the policy.", "--goal", "Choose the archive.", "--skill", "research", "--title", "Storage policy"]);
    f.cli(["submit"], [{ kind: "stage", state: "finished", result: "The policy is public." }]);
    const page = await f.browser.newPage();
    page.setDefaultTimeout(4000);
    await page.goto(`${flow.live.url}#${flow.stage}`);
    await page.getByLabel("Catch-up").getByText("The policy is public.").waitFor();
    expect(await page.getByText("What it means now").filter({ visible: true }).count()).toBe(0);
    const next = f.cli(["open", "--flow", flow.flow, "--skill", "implement", "--status", "Reviewing policy."]);
    const { first } = f.cli(["submit"], [
      { kind: "background", title: "Privacy policy", summary: "Only owners can write.", sections: [{ heading: "Scope", body: "Every archive." }], sources: ["Signed policy"] },
      { kind: "round", now: "Choose the policy.", questions: [question("first", "Keep the archive?")] },
    ]).refs;
    f.cli(["submit"], [
      { kind: "answer", question: first, response: { status: "answered", text: "Can it be local?" }, reading: { outcome: "question", unresolved: "Check local storage." } },
      { kind: "round", now: "Local storage works.", questions: [question("again", "Keep a local archive?", { id: first, reason: "We checked disk capacity." })] },
      { kind: "answer", question: "again", response: { status: "answered", text: "Yes, keep it local." }, reading: { outcome: "resolved", decision: "Store it locally.", basis: "keep it local" } },
      { kind: "stage", state: "finished", result: "Store it locally.", meaning: ["The owner keeps the files."] },
    ]);
    await page.goto(`${flow.live.url}#${next.stage}`);
    await page.reload();
    await page.getByRole("button", { name: /^Q1 Keep a local archive/ }).waitFor();
    await actThroughReader(page, "Q1 Keep a local archive?", "setOpen", true);
    expect(await page.getByText("We checked disk capacity.", { exact: true }).filter({ visible: true }).count()).toBe(1);
    await actThroughReader(page, "Options at that time", "setOpen", true);
    expect(await page.getByRole("list", { name: "Choices" }).getByText("Preserves the again evidence.").isVisible()).toBe(true);
    await actThroughReader(page, "Background", "setOpen", true);
    expect(await page.getByText("Only owners can write.", { exact: true }).isVisible()).toBe(true);
  } finally { await f.close(); }
}, 120_000);

test("a finished Stage keeps its outcome and links later changes without losing open rows", async () => {
  const f = await fixture();
  try {
    const flow = f.cli(["open", "--status", "Reading the policy.", "--goal", "Choose the archive.", "--skill", "research", "--title", "Retention"]);
    const { store, policy } = f.cli(["submit"], [
      { kind: "assumed", ref: "policy", decision: "Who can read?", pick: "Only the owner", why: "The draft is private." },
      { kind: "round", now: "The policy is ready.", questions: [question("store", "Keep a local copy?")] },
    ]).refs;
    f.cli(["submit"], [
      { kind: "answer", question: store, response: { status: "answered", picks: ["A"] } },
      { kind: "stage", state: "finished", result: "Use a local archive.", meaning: ["Copy the data before moving."] },
    ]);
    const page = await f.browser.newPage({ viewport: { width: 400, height: 800 } });
    page.setDefaultTimeout(3500);
    const response = await page.goto(`${flow.live.url}#${flow.stage}`);
    expect(await response!.text()).toContain("Copy the data before moving.");
    const status = page.getByLabel("Catch-up");
    await status.getByText("Use a local archive.").waitFor();
    const summary = page.getByRole("region", { name: "What it means now" });
    await summary.getByText("Copy the data before moving.").waitFor();
    await actThroughReader(page, "Agent decisions", "setOpen", true);
    await actThroughReader(page, "D1 Who can read?", "setOpen", true);
    const decision = page.getByRole("button", { name: /D1 Who can read.*Only the owner/ });
    await decision.focus();
    const next = f.cli(["open", "--status", "Reviewing ownership.", "--flow", flow.flow, "--skill", "implement"]);
    const { replacement, retry } = f.cli(["submit"], [
      { kind: "assumed", ref: "replacement", decision: "Who can read?", pick: "The team", why: "Shared work." },
      { kind: "corrects", target: policy, replacement: "replacement", reason: "The team needs access." },
      { kind: "round", now: "Check cloud storage.", questions: [question("retry", "Keep a shared copy?", { id: store, reason: "The first copy stays on one Mac." })] },
    ]).refs;
    await summary.locator(`a[href="#${retry}"]`).waitFor();
    expect(await summary.locator(`a[href="#${replacement}"]`).innerText()).toContain("The team needs access.");
    expect(await summary.innerText()).toContain("Copy the data before moving.");
    expect(await page.getByText("Use a local archive.", { exact: true }).filter({ visible: true }).count()).toBe(1);
    expect(await decision.getAttribute("aria-expanded")).toBe("true");
    expect(await decision.evaluate(el => el === document.activeElement)).toBe(true);
    await summary.locator(`a[href="#${retry}"]`).click();
    await page.locator(`#${next.stage} #${retry}`).getByRole("list", { name: "Choices" }).waitFor();
    f.cli(["submit"], [{ kind: "answer", question: retry, response: { status: "answered", picks: ["A"] } }]);
    await page.goto(`${flow.live.url}#${flow.stage}`);
    await status.getByText("Use a local archive.").waitFor();
    expect(await summary.innerText()).toContain("Copy the data before moving.");
    await summary.locator(`a[href="#${replacement}"]`).click();
    await page.locator(`#${replacement}`).getByText("The team", { exact: true }).waitFor();
  } finally { await f.close(); }
}, 120_000);

test("a Stage reads like one block per round with the intervening Result and declared Q order intact", async () => {
  const f = await fixture();
  try {
    const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Choosing a retention route"]);
    const first = f.cli(["submit"], [{ kind: "round", now: "The signed source and its audit copy are ready for review.", questions: [question("retention", "Retain the signed source?"), question("audit", "Keep an audit copy?")] }]);
    const second = f.cli(["submit"], [result("report", "Evidence between the asks"), { kind: "round", now: "The evidence report is available after the first round.", questions: [question("owner", "Wait for the owner?"), question("retry", "Retain the signed source this time?", { id: first.refs.retention, reason: "The first ask preceded the evidence report and has no answer." })] }]);
    const shown = f.cli(["show", "--flow", opened.flow]);
    expect(shown.reading.publications.map((p: { id: string; position: number }) => [p.id, p.position])).toEqual([
      [first.refs.retention, 1], [first.refs.audit, 2], [second.refs.report, 3], [second.refs.owner, 4], [second.refs.retry, 5],
    ]);
    const [round1, round2] = shown.stages[0].rounds;
    const split = await f.browser.newPage();
    await split.goto(`${opened.live.url}#${round2.id}`);
    const activeStage = split.getByRole("region", { name: "Research", exact: true });
    const owner = activeStage.locator(`#${second.refs.owner}`);
    await owner.getByRole("heading", { name: "Wait for the owner?" }).waitFor();
    await owner.getByRole("link", { name: /^Q1/ }).click();
    const card = activeStage.locator(`#${second.refs.retry}`);
    await card.getByRole("link", { name: /^Q3/ }).waitFor();
    expect(await card.getByRole("heading", { name: "Retain the signed source this time?" }).isVisible()).toBe(true);
    expect(await card.getByRole("region", { name: "Current outcome" }).getByText("Q1 · Asked again", { exact: true }).isVisible()).toBe(true);
    await split.close();
    f.cli(["submit"], [
      ...[first.refs.audit, second.refs.owner, second.refs.retry].map(question => ({ kind: "answer", question, response: { status: "answered", picks: ["A"] } })),
      result("closeout", "Retention review complete"),
    ]);
    const page = await f.browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${opened.live.url}#${round2.id}`);
    const stage = page.getByRole("region", { name: "Research", exact: true });
    await stage.waitFor();
    await stage.getByRole("heading", { name: "Retention review complete" }).waitFor();
    expect(await stage.getByRole("button", { name: /^Earlier in this Stage/ }).getAttribute("aria-expanded")).toBe("true");
    const headers = stage.getByRole("heading", { name: /^Round [12] · / });
    expect((await headers.allTextContents()).map(text => text.trim().split(" · ")[0])).toEqual(["Round 1", "Round 2"]);
    const round = page.locator(`#${round2.id}`);
    expect((await round.innerText()).trim()).toMatch(/^Round 2 · \d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}$/);
    expect(await round.locator("time").getAttribute("datetime")).toBe(round2.time);
    expect(await stage.locator(`[id="${round1.id}"], [id="${second.refs.report}"], [id="${round2.id}"]`).evaluateAll(els => els.map(el => el.id))).toEqual([round1.id, second.refs.report, round2.id]);
    const questionIds = [first.refs.retention, first.refs.audit, second.refs.owner, second.refs.retry];
    expect(await stage.locator(questionIds.map(id => `[id="${id}"]`).join(", ")).evaluateAll(els => els.map(el => el.id))).toEqual(questionIds);
    expect(new URL(page.url()).hash).toBe(`#${round2.id}`);
  } finally { await f.close(); }
}, 120_000);

test("folded questions show their own decision provenance and earlier attempts point to the latest ask", async () => {
  const f = await fixture();
  try {
    const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Reviewing decision history"]);
    const q = f.cli(["submit"], [{ kind: "round", now: "The source records and publication route are ready for review.", questions: [
      question("picked", "Keep a copy of the signed source?"),
      question("words", "Keep the audit trail?"),
      question("concern", "Publish the route now?"),
      question("timed", "Use the cached copy?"),
      question("cancelled", "Notify both reviewers?"),
      question("empty", "Retain the rejected draft?"),
      question("headless", "Request another review?"),
      question("retired", "Track a separate follow-up?"),
      question("unsettled", "Send the original note?"),
    ] }]).refs;
    f.cli(["submit"], [
      { kind: "answer", question: q.picked, response: { status: "answered", picks: ["A"] } },
      { kind: "answer", question: q.words, response: { status: "answered", text: "Keep the `full` audit trail.\n  [No redaction](https://example.test/review)." }, reading: { outcome: "resolved", decision: "Retain every audit entry", basis: "The note says to keep all entries." } },
      { kind: "answer", question: q.concern, response: { status: "answered", text: "Will this publish private details?" }, reading: { outcome: "concern", unresolved: "Check which fields would become public." } },
    ]);
    f.cli(["submit"], [
      { kind: "answer", question: q.timed, response: { status: "timed-out", picks: ["A"] } },
      { kind: "answer", question: q.cancelled, response: { status: "cancelled", picks: ["A"] } },
      { kind: "answer", question: q.empty, response: { status: "empty" } },
      { kind: "answer", question: q.headless, response: { status: "headless", picks: ["A"] } },
    ]);
    const first = f.cli(["submit"], [{ kind: "round", now: "The review identified private fields in the original material.", questions: [
      question("retry", "Publish the route with private fields removed?", { id: q.concern, reason: "The reader raised a concern about publishing private details." }),
      question("retry-note", "Send a redacted note?", { id: q.unsettled, reason: "The original note did not receive an answer before redaction." }),
    ] }]).refs;
    f.cli(["submit"], [{ kind: "stage", state: "finished", result: "Review complete.", meaning: ["The recorded decisions apply."], retire: [q.timed, q.cancelled, q.empty, q.headless, q.retired, first.retry, first["retry-note"]].map(question => ({ question, reason: "Deferred to a later Stage." })) }]);
    const later = f.cli(["open", "--status", "Reviewing the change.", "--flow", opened.flow, "--parent", opened.stage, "--skill", "implement"]);
    const latest = f.cli(["submit"], [{ kind: "round", now: "The earlier Stage deferred publication. The privacy check is complete.", questions: [question("latest", "Publish after the privacy review?", { id: first.retry, reason: "The review was still pending when the earlier Stage finished." })] }]).refs.latest;
    const page = await f.browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${opened.live.url}#${opened.stage}`);
    const stage = page.getByRole("region", { name: "Research", exact: true });
    await stage.waitFor();
    for (const [ref, status] of Object.entries({
      picked: "You: Keep the record", words: "Agent read your words: Retain every audit entry",
      timed: "retired · not answered: timed out", cancelled: "retired · not answered: cancelled",
      empty: "retired · not answered: empty", headless: "retired · not answered: nobody was asked", retired: "retired",
    })) {
      const row = stage.locator(`#${q[ref]}`);
      const summary = row.getByRole("button", { name: /^Q\d/ }).first();
      expect(await summary.isVisible()).toBe(true);
      expect(await summary.innerText()).toContain(status);
      expect(await row.getByRole("list", { name: "Choices" }).isVisible()).toBe(false);
      if (ref !== "picked") expect(await summary.innerText()).not.toContain("You:");
    }
    await capture(page, "question-outcomes-folded");
    const picked = stage.locator(`#${q.picked}`);
    const summary = picked.getByRole("button", { name: /^Q1 Keep a copy of the signed source/ });
    await summary.focus();
    await page.keyboard.press("Enter");
    expect(await picked.getByRole("list", { name: "Choices" }).getByRole("heading", { name: /Keep the record.*your pick/ }).isVisible()).toBe(true);
    await page.keyboard.press("Space");
    expect(await picked.getByRole("list", { name: "Choices" }).isVisible()).toBe(false);
    const words = stage.locator(`#${q.words}`);
    await actThroughReader(page, "Q2 Keep the audit trail?", "setOpen", true);
    const rawWords = words.getByText("Keep the `full` audit trail.", { exact: false }).filter({ visible: true });
    expect(await rawWords.textContent()).toBe("Keep the `full` audit trail.\n  [No redaction](https://example.test/review).");
    expect(await stage.getByRole("button", { name: /^Q3 / }).count()).toBe(1);
    const deferred = stage.getByRole("button", { name: /^Q9 Send a redacted note.*asked twice/ });
    await deferred.click();
    await stage.getByRole("link", { name: "Q9 (attempt 1)", exact: true }).click();
    expect(await stage.locator(`#${q.unsettled}`).innerText()).toContain("asked again before an answer was recorded");
    await actThroughReader(page, "Q3 Publish the route with private fields removed?", "setOpen", true);
    await stage.getByRole("link", { name: "Q3 (attempt 1)", exact: true }).click();
    expect(await stage.locator(`#${q.concern}`).innerText()).toContain("Will this publish private details?");
    const link = stage.locator(`#${q.concern}`).getByRole("link", { name: /Latest attempt.*Implement/ });
    expect(await link.getAttribute("href")).toBe(`#${latest}`);
    await link.focus();
    await page.keyboard.press("Enter");
    const openQuestion = page.getByRole("region", { name: "Implement", exact: true }).locator(`#${latest}`);
    await openQuestion.getByRole("list", { name: "Choices" }).waitFor();
    expect(new URL(page.url()).hash).toBe(`#${latest}`);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(latest);
    expect(later.stage).not.toBe(opened.stage);
  } finally { await f.close(); }
}, 120_000);

async function capture(page: Page, name: string) {
  const proof = process.env.FLOW_READER_EVIDENCE;
  if (!proof) return;
  mkdirSync(proof, { recursive: true });
  await page.screenshot({ path: join(proof, `${name}.png`), fullPage: true });
  writeFileSync(join(proof, `${name}.aria.txt`), await page.getByRole("main").ariaSnapshot());
}

test("finished decisions share one list after the rounds and preserve Result, Correction and reopening links", async () => {
  const f = await fixture();
  try {
    const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Testing Stage history links"]);
    const assumed = (ref: string, decision: string) => ({ kind: "assumed", ref, decision, pick: `Keep ${ref} for now`, why: "This provisional choice can be undone." });
    const longTitle = "Retain notes for customer-feedback-from-enterprise-onboarding-and-production-deployment-audits";
    const source = f.cli(["submit"], [
      { kind: "round", now: "Check the archive.", questions: [question("check", "Keep the archive?")] },
      { kind: "answer", question: "check", response: { status: "answered", picks: ["A"] } },
    ]).refs.check;
    const q = f.cli(["submit"], [
      assumed("archive", longTitle), assumed("verification", "Keep Đặng Thị Ngọc Hân's notes"),
      result("proved", "Evidence between the agent decisions"),
      assumed("separate", "Use a second review"),
      { kind: "round", now: "The evidence is available to revisit the verification notes.", questions: [{ ...question("reopen", "Revisit the verification notes?"), reopens: "verification", reopened_by_answer: source, results: ["proved"] }] },
    ]).refs;
    f.cli(["submit"], [
      { kind: "answer", question: q.reopen, response: { status: "answered", picks: ["A"] } },
      { kind: "stage", state: "finished", result: "Review complete.", meaning: ["The recorded decisions apply."] },
    ]);
    f.cli(["open", "--status", "Reviewing the change.", "--flow", opened.flow, "--parent", opened.stage, "--skill", "implement"]);
    const corrected = f.cli(["submit"], [
      assumed("corrected", "Require an archive review"),
      { kind: "corrects", target: q.archive, replacement: "corrected", reason: "The archive needs another review." },
    ]).refs.corrected;
    const page = await f.browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${opened.live.url}#${opened.stage}`);
    const stage = page.getByRole("region", { name: "Research", exact: true });
    await stage.waitFor();
    const decisions = stage.getByRole("button", { name: /^Agent decisions/ });
    expect(await decisions.count()).toBe(1);
    expect(await decisions.innerText()).toContain("3");
    const report = stage.getByRole("button", { name: /^Evidence between the agent decisions/ });
    const reportTop = () => report.evaluate(el => el.getBoundingClientRect().top + scrollY);
    const before = await reportTop();
    expect(await decisions.evaluate(el => el.getBoundingClientRect().top + scrollY)).toBeGreaterThan(before);
    const first = stage.getByRole("button", { name: `D1 ${longTitle}` });
    const second = stage.getByRole("button", { name: "D2 Keep Đặng Thị Ngọc Hân's notes" });
    expect(await first.isVisible()).toBe(false);
    expect(await second.isVisible()).toBe(false);
    await capture(page, "stage-folded-1280");
    await actThroughReader(page, "Agent decisions", "setOpen", true);
    expect(await first.isVisible()).toBe(true);
    expect(await second.isVisible()).toBe(true);
    expect(await reportTop()).toBe(before);
    const third = stage.getByRole("button", { name: /^D3 Use a second review.*Keep separate for now/ });
    await third.press("Enter");
    expect(await third.getAttribute("aria-expanded")).toBe("true");
    await third.press("Escape");
    expect(await third.getAttribute("aria-expanded")).toBe("false");
    expect(await third.evaluate(el => el === document.activeElement)).toBe(true);
    await first.click();
    const warning = stage.locator(`#${q.archive}`).getByRole("complementary", { name: "Correction notice" });
    expect(await warning.innerText()).toContain("Do not rely on this one.");
    await actThroughReader(page, "Show what revision 1 said", "setOpen", true);
    expect(await stage.getByText("Reason: The archive needs another review.", { exact: true }).isVisible()).toBe(true);
    await actThroughReader(page, "Open revision 1, the current one", "press");
    expect(new URL(page.url()).hash).toBe(`#${corrected}`);
    const replacement = page.locator(`#${corrected}`);
    expect(await replacement.getByRole("heading", { name: "Require an archive review" }).isVisible()).toBe(true);
    await replacement.getByRole("link", { name: /^Assumed:/ }).click();
    expect(new URL(page.url()).hash).toBe(`#${q.archive}`);
    expect(await first.isVisible()).toBe(true);
    await stage.locator(`#${q.verification}`).getByRole("link", { name: "Research Q2" }).click();
    expect(new URL(page.url()).hash).toBe(`#${q.reopen}`);
    const reopen = stage.locator(`#${q.reopen}`);
    expect(await reopen.getByRole("list", { name: "Choices" }).isVisible()).toBe(true);
    await reopen.getByRole("link", { name: /Reopens an Assumed pick/ }).click();
    expect(new URL(page.url()).hash).toBe(`#${q.verification}`);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(q.verification);
    const deepLink = await f.browser.newPage({ viewport: { width: 320, height: 900 } });
    await deepLink.goto(`${opened.live.url}#${q.reopen}-choices`);
    const choices = deepLink.getByRole("list", { name: "Choices" });
    await choices.waitFor();
    expect(await choices.getAttribute("id")).toBe(`${q.reopen}-choices`);
    expect(new URL(deepLink.url()).hash).toBe(`#${q.reopen}-choices`);
    const bar = deepLink.getByRole("navigation", { name: "Flow navigation", exact: true });
    expect(await bar.evaluate((el, id) =>
      document.getElementById(id)!.getBoundingClientRect().top - el.getBoundingClientRect().bottom, `${q.reopen}-choices`)).toBeGreaterThanOrEqual(-1);
    await deepLink.reload();
    await choices.waitFor();
    expect(new URL(deepLink.url()).hash).toBe(`#${q.reopen}-choices`);
    await deepLink.goto(`${opened.live.url}#${opened.stage}-assumed`);
    await deepLink.getByRole("button", { name: `D1 ${longTitle}`, expanded: true }).waitFor();
    expect(new URL(deepLink.url()).hash).toBe(`#${opened.stage}-assumed`);
    const noOverflow = () => deepLink.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth <= 0);
    for (const theme of ["light", "dark"] as const) {
      await deepLink.emulateMedia({ colorScheme: theme });
      await deepLink.waitForFunction(theme => document.documentElement.dataset.theme === theme, theme);
      for (const width of [320, 1280, 2560]) {
        await deepLink.setViewportSize({ width, height: 900 });
        expect(await noOverflow()).toBe(true);
        await capture(deepLink, `stage-expanded-${theme.toLowerCase()}-${width}`);
      }
    }
    await deepLink.setViewportSize({ width: 320, height: 900 });
    await deepLink.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
    expect(await noOverflow()).toBe(true);
    await capture(deepLink, "stage-expanded-text-growth-proxy");
    await deepLink.close();
    expect(errors).toEqual([]);
  } finally { await f.close(); }
}, 120_000);

test("a migrated Stage keeps retained order, one boundary notice, and old round and question fragments", async () => {
  const f = await fixture();
  try {
    const legacy = join(f.home, ".vstack", "tmp", "_global", "round-history");
    const time = "2024-10-28T20:09:59+07:00";
    mkdirSync(legacy, { recursive: true });
    writeFileSync(join(legacy, "page.jsonl"), [
      { type: "page", id: "page", title: "Retained review" },
      { type: "stage", id: "legacy", skill: "research", state: "in-progress", order: 1 },
      { type: "background", id: "legacy-background", stage: "legacy", title: "Old background", summary: "Retained context.", sections: [{ heading: "Finding", body: "Still useful." }], sources: ["archive.md"] },
      { type: "round", id: "legacy-round", stage: "legacy", time, session: 1, round: 1 },
      { type: "question", id: "legacy-q", round: "legacy-round", q: 1, title: "Keep the previous source?", description: "The original evidence is in the archive.", options: [{ label: "A. Keep", does: "Keeps the archive.", gains: ["One record"], costs: ["More reading"] }] },
      { type: "answer", question: "legacy-q", other: "Keep the archive under its old name.", id: "legacy-answer" },
    ].map(record => JSON.stringify(record)).join("\n") + "\n");
    const migrated = f.cli(["migrate", legacy]);
    const modern = f.cli(["submit", "--flow", migrated.flow, "--stage", "legacy"], [{ kind: "status", sentence: "The current evidence is ready." }, result("modern", "Current evidence")]);
    const shown = f.cli(["show", "--flow", migrated.flow]);
    expect(shown.reading.historical.map((block: { id: string }) => block.id)).toEqual(["legacy-background", "legacy-q"]);
    expect(shown.reading.publications[0]).toMatchObject({ id: modern.refs.modern, position: 1 });
    const page = await f.browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${migrated.live.url}#round-legacy-round`);
    const stage = page.getByRole("region", { name: "Research", exact: true });
    await stage.waitFor();
    expect(await stage.getByRole("heading", { name: "Older entries, order not recorded" }).count()).toBe(1);
    expect(await stage.getByRole("heading", { name: "In order of publication" }).count()).toBe(0);
    expect(await stage.locator(`#legacy-background, #legacy-round, #legacy-q, #${modern.refs.modern}`).evaluateAll(els => els.map(el => el.id))).toEqual(["legacy-background", "legacy-round", "legacy-q", modern.refs.modern]);
    const round = stage.locator("#legacy-round");
    expect(await stage.getByRole("heading", { name: /^Round 1/ }).count()).toBe(0);
    expect(await round.evaluate(el => { const box = el.getBoundingClientRect(); return box.top >= 0 && box.top < innerHeight && el.closest("[hidden]") === null; })).toBe(true);
    expect(new URL(page.url()).hash).toBe("#round-legacy-round");
    const question = page.locator("#legacy-q");
    expect(await question.getByRole("button", { name: /^Q1 Keep the previous source/ }).innerText()).toContain("You: Keep the archive under its old name.");
    expect(await question.getByRole("list", { name: "Choices" }).isVisible()).toBe(false);
    await page.goto(`${migrated.live.url}#q-legacy-q`);
    await question.getByRole("list", { name: "Choices" }).waitFor();
    expect(new URL(page.url()).hash).toBe("#q-legacy-q");
    expect(await question.getByRole("region", { name: "Current outcome" }).getByText("Recorded answer: Keep the archive under its old name.", { exact: true }).isVisible()).toBe(true);
    expect(await question.getByText("The original evidence is in the archive.").isVisible()).toBe(true);
    expect(await question.getByText("Keep the archive under its old name.", { exact: true }).isVisible()).toBe(true);
    await capture(page, "stage-historical");
  } finally { await f.close(); }
}, 120_000);
