import { afterAll, beforeAll, expect, test } from "bun:test";
import { decisionBrief } from "./support/decision-brief.ts";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { ENV, git } from "./support/fixture.ts";
import { setReaderTheme, contentsButton, stagesButton, useWideReaderFont, waitForReaderLayout } from "./support/reader-layout.ts";

const SCRIPT = join(import.meta.dir, "..", "plugin", "skills", "flow-page", "scripts", "flow-page.ts");
const SETUP = "./node_modules/.bin/playwright-core install --only-shell chromium (CI: the \"Install Chromium\" step in .github/workflows/check-register.yml)";

const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-tabs-")));
const home = join(root, "home");
mkdirSync(home);
const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const port = socket.port;
socket.stop(true);

function cli(args: string[], input?: object, cwd = root) {
  const p = Bun.spawnSync([process.execPath, SCRIPT, ...args, "--home", home, "--session", "tabs", "--agent", "main"], {
    cwd, env: { ...ENV, VSTACK_FLOW_PORT: String(port), HOME: join(root, "default-home") },
    stdin: input ? new TextEncoder().encode(JSON.stringify(input)) : "ignore", stdout: "pipe", stderr: "pipe",
  });
  if (p.exitCode !== 0) throw new Error(`flow-page ${args.join(" ")} exited ${p.exitCode}: ${p.stderr.toString()}`);
  const receipt = JSON.parse(p.stdout.toString());
  if (receipt.live && receipt.live.state !== "serving") {
    const log = join(home, ".vstack", "host", "host.log");
    throw new Error(`flow-page ${args.join(" ")} got live ${JSON.stringify(receipt.live)} on port ${port}; stderr: ${p.stderr.toString()}; host.log: ${existsSync(log) ? readFileSync(log, "utf8").slice(-2000) : "absent"}`);
  }
  return receipt;
}

const submit = (flow: string, stage: string, items: object[], cwd = root) => cli(["submit", "--flow", flow, "--stage", stage], { version: 1, items }, cwd);
const question = (ref: string, title: string, again?: string) => ({
  short_name: ref,
  ref, title, description: `Choose the ${title} route.`, needs: [{ need: `Understand the ${title} consequence.`, kind: "prose" }],
  brief: decisionBrief(title, { again: again ? "The earlier attempt did not settle this route." : undefined }),
  ...(again ? { again } : {}),
  options: [{ label: "Keep", does: `${title}: keeps it`, gains: [`${title}: stability`], costs: [`${title}: no new behavior`] }, { label: "Change", does: `${title}: changes it`, gains: [`${title}: new behavior`], costs: [`${title}: work`] }],
});
const doc = (ref: string, title: string, sections = 1) => ({ kind: "result", ref, shape: "document", title, sections: Array.from({ length: sections }, (_, i) => ({ heading: `Finding ${i + 1}`, blocks: [{ prose: "One finding." }] })) });

let browser: Browser;
beforeAll(async () => {
  try {
    browser = await chromium.launch({ headless: true });
  } catch (e) {
    throw new Error(`Headless Chromium for playwright-core is not installed. Run: ${SETUP}\n${(e as Error).message}`);
  }
});
afterAll(async () => {
  await browser?.close();
  try { cli(["host", "stop"]); } catch {}
  rmSync(root, { recursive: true, force: true });
});

const barOf = (page: Page) => page.getByRole("navigation", { name: "Flow navigation", exact: true });
const selected = (page: Page) => page.locator("main > section[data-tab]:visible").getAttribute("data-tab");
const shown = (page: Page, id: string) => page.locator(`main > section[id="${id}"]`).waitFor();
const goViaMap = async (page: Page, id: string) => {
  await stagesButton(page).click();
  await page.getByRole("dialog", { name: "Stages", exact: true }).locator(`a[href="#${id}"]`).click();
  await shown(page, id);
};
const shownBlocks = (page: Page) => page.locator("[data-block]").evaluateAll((els) => els.filter((el) => el.getClientRects().length).map((el) => (el as HTMLElement).dataset.reading));
const openJump = async (page: Page) => {
  await page.keyboard.press("g");
  const panel = page.getByRole("dialog", { name: "Contents", exact: true });
  await panel.waitFor();
  return panel;
};
const jumpIds = (panel: Awaited<ReturnType<typeof openJump>>) => panel.getByRole("link").evaluateAll(as => as.map(a => a.getAttribute("href")!.slice(1)));
async function capture(page: Page, name: string, fullPage = false) {
  const dir = process.env.FLOW_NAV_EVIDENCE;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.aria.txt`), await page.locator("body").ariaSnapshot());
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage });
}
const hash = (page: Page) => page.evaluate(() => location.hash.slice(1));

test("a 34-Stage Flow keeps one needs-you pill and working menus beside a wrapping title", async () => {
  const title = "Regional rollout for the European production environment and the service catalogue";
  const work = "Decide the production rollout order for the European availability zones";
  const project = join(root, "regional-service-catalogue");
  mkdirSync(project);
  git(project, "init", "-q");
  const openStage = (args: string[]) => cli(["open", "--status", "Reviewing the change.", ...args], undefined, project);
  const send = (s: { flow: string; stage: string }, items: object[]) => submit(s.flow, s.stage, items, project);
  const opened = openStage(["--skill", "implement", "--title", title, "--goal", "Check the release before shipping.", "--ticket", "571"]);
  send(opened, [{
    kind: "wayfinder",
    tickets: [{ id: "571", title: work, url: "https://tracker.example.test/issues/571", state: "claimed", blockers: [] }],
  }]);
  const first = send(opened, [{ kind: "round", now: "The pilot rollout is ready to review.", questions: [question("prior", "Reuse the pilot rollout?")] }]).refs;
  send(opened, [{
    kind: "answer", question: first.prior, response: { status: "answered", text: "What if the oldest zone is unavailable?" },
    reading: { outcome: "concern", unresolved: "Check whether the oldest zone is required." },
  }]);
  const open = send(opened, [{
    kind: "round",
    now: "The pilot review raised a concern about the oldest availability zone.",
    questions: [
      question("retry", "How should the rollout handle an unavailable zone?", first.prior),
      ...Array.from({ length: 20 }, (_, i) => question(`zone-${i}`, `Keep the fallback for zone ${i + 1}?`)),
    ],
  }]).refs;
  send(opened, [{
    kind: "answer", question: open["zone-0"], response: { status: "answered", text: "Will the fallback be safe during maintenance?" },
    reading: { outcome: "concern", unresolved: "Check the maintenance policy." },
  }]);
  const other = Array.from({ length: 33 }, (_, i) => {
    const ticket = i < 4 ? String(572 + i) : i % 2 === 0 ? "577" : undefined;
    const st = openStage(["--skill", "research", "--flow", opened.flow, "--parent", opened.stage, ...(ticket ? ["--ticket", ticket] : [])]);
    if (i < 4) send(st, [{ kind: "round", now: `The rollout in zone ${i + 1} needs a dependency decision.`, questions: [question("pending", `Keep the dependency for zone ${i + 1}?`)] }]);
    if (i >= 5) send(st, [{ kind: "stage", state: "finished", result: "Review complete.", meaning: ["The recorded decisions apply."] }]);
    return st;
  });
  const page = await browser.newPage({ viewport: { width: 800, height: 768 } });
  try {
    await page.goto(`${opened.live.url}#${open.retry}`);
    await page.locator(`#${open.retry}`).waitFor();
    const bar = page.getByRole("navigation", { name: "Flow navigation", exact: true });
    await waitForReaderLayout(page);
    const overview = bar.getByRole("link", { name: title, exact: true });
    const pill = bar.getByRole("button", { name: /^Needs you · 25$/ });
    const stages = stagesButton(page);
    const jump = contentsButton(page);
    expect(await overview.getAttribute("href")).toBe("#overview");
    const assertFits = async (target: typeof stages) => {
      const box = await target.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThanOrEqual(12);
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      expect(box!.y + box!.height).toBeLessThanOrEqual((await bar.boundingBox())!.height);
    };
    const assertBarFits = async () => {
      expect(await overview.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect((await pill.boundingBox())!.y).toBeLessThan(16);
      for (const target of [overview, pill, stages, jump, bar.getByRole("button", { name: "Reader", exact: true })]) await assertFits(target);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    };
    expect(await bar.getByText(work, { exact: true }).isVisible()).toBe(true);
    expect(await page.locator(`#${open.retry}`).getByRole("list", { name: "Choices" }).isVisible()).toBe(true);
    await assertBarFits();
    await page.emulateMedia({ colorScheme: "dark" });
    await capture(page, "bar-800-dark");
    await jump.click();
    const queuePanel = page.getByRole("dialog", { name: "Contents", exact: true });
    await queuePanel.waitFor();
    expect(await queuePanel.getByRole("link").count()).toBe(21);
    await capture(page, "contents-800-dark");
    await page.keyboard.press("Escape");
    await queuePanel.waitFor({ state: "hidden" });

    const wideFont = await useWideReaderFont(page);
    for (const width of [800, 360, 320]) {
      await page.setViewportSize({ width, height: 768 });
      await waitForReaderLayout(page);
      await assertBarFits();
      expect(await bar.getByText(work, { exact: true }).isVisible()).toBe(width >= 520);
    }
    await wideFont.evaluate(el => { el.parentNode?.removeChild(el); });
    await stages.click();
    const map = page.getByRole("dialog", { name: "Stages", exact: true });
    const mapStages = map;
    await mapStages.waitFor();
    expect(await mapStages.getByRole("region", { name: "Needs you" }).getByRole("link").count()).toBe(5);
    await capture(page, "stages-320-dark");
    await page.keyboard.press("Escape");
    await map.waitFor({ state: "hidden" });
    await page.emulateMedia({ colorScheme: "light" });
    await capture(page, "bar-320-light");
    await pill.click();
    await page.getByRole("heading", { name: "How should the rollout handle an unavailable zone?", exact: true }).waitFor();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    expect(await bar.evaluate(el => el.getBoundingClientRect().top)).toBe(0);
  } finally {
    await page.close();
  }
}, 120_000);

test("Stages lists this task, waiting work, and finished Stages by ticket", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Separate finished rollout work"]);
  const start = (ticket?: string) => cli(["open", "--status", "Reviewing the change.", "--skill", "research", "--flow", opened.flow, ...(ticket ? ["--ticket", ticket] : [])]);
  const closed = start("501");
  const closedAgain = cli(["open", "--status", "Reviewing the change.", "--skill", "implement", "--flow", opened.flow, "--ticket", "501"]);
  const ticketless = start();
  const ticketTitle = "Verify rollout readiness";
  submit(opened.flow, opened.stage, [{
    kind: "wayfinder",
    tickets: [{ id: "501", title: ticketTitle, url: "https://tracker.example.test/issues/501", state: "resolved", blockers: [] }],
  }]);
  for (const s of [closed, closedAgain, ticketless]) submit(s.flow, s.stage, [{ kind: "stage", state: "finished", result: "Review complete.", meaning: ["The recorded decisions apply."] }]);
  const waiting = start("502");
  submit(waiting.flow, waiting.stage, [{ kind: "round", now: "The pilot route is ready to review.", questions: [question("ask", "Keep the pilot route?")] }]);
  const page = await browser.newPage();
  try {
    await page.goto(`${opened.live.url}#${opened.stage}`);
    await page.locator(`#${opened.stage}`).waitFor();
    await page.keyboard.press("m");
    const map = page.getByRole("dialog", { name: "Stages" });
    await map.waitFor();
    const pane = map;
    const groups = pane.getByRole("region");
    expect(await groups.evaluateAll(groups => groups.map(g => g.getAttribute("aria-label")))).toEqual(["This task", "Needs you", "Agent working", `Finished · #501 ${ticketTitle}`, "Finished · no ticket"]);
    expect(await pane.getByRole("region", { name: "Needs you" }).getByRole("link").getAttribute("href")).toBe(`#${waiting.stage}`);
    expect(await pane.getByRole("region", { name: `Finished · #501 ${ticketTitle}` }).getByRole("link").evaluateAll(rows => rows.map(r => r.getAttribute("href")))).toEqual([`#${closed.stage}`, `#${closedAgain.stage}`]);
    await pane.locator(`a[href="#${closedAgain.stage}"]`).click();
    await map.waitFor({ state: "hidden" });
    expect(await hash(page)).toBe(closedAgain.stage);
    expect(await page.locator(`#${closedAgain.stage}`).evaluate(el => document.activeElement === el)).toBe(true);
  } finally {
    await page.close();
  }
}, 120_000);

test("Stage tabs lead with the open question and answers while Contents keeps publication order", async () => {
  const a = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Reading by Stage"]);
  const first = submit(a.flow, a.stage, [
    { kind: "background", title: "Why tabs", summary: "Context.", sections: [{ heading: "Today", body: "One page." }], sources: ["GLOSSARY.md"] },
    { kind: "round", now: "The routing options are ready for review.", questions: [question("q1", "Keep the first choice?")] },
  ]);
  submit(a.flow, a.stage, [{ kind: "answer", question: first.refs.q1, response: { status: "answered", picks: ["A"] } }]);
  const b = cli(["open", "--status", "Reviewing the change.", "--skill", "research", "--flow", a.flow, "--parent", a.stage]);
  const research = submit(b.flow, b.stage, [doc("doc", "Research findings", 20)]);
  const second = submit(a.flow, a.stage, [{ kind: "round", now: "The routing options are ready for review.", questions: [question("q2", "Keep the second choice?")] }]);
  const stageA = a.stage, stageB = b.stage;
  const background = (cli(["show", "--flow", a.flow]).reading.publications as { id: string; kind: string }[]).find((p) => p.kind === "background")!.id;

  const context = await browser.newContext({ viewport: { width: 1280, height: 700 } });
  try {
    const page = await context.newPage();
    await page.goto(`${a.live.url}#${stageA}`);
    await shown(page, stageA);
    const continuation = page.getByRole("link", { name: "Research", exact: true }).filter({ visible: true });
    expect(await continuation.getAttribute("href", { timeout: 4000 })).toBe(`#${stageB}`);
    await continuation.click();
    await shown(page, stageB);
    const parent = page.getByRole("link", { name: "Grill me", exact: true }).filter({ visible: true });
    expect(await parent.getAttribute("href", { timeout: 4000 })).toBe(`#${stageA}`);
    await parent.click();
    await shown(page, stageA);
    expect(await selected(page)).toBe(stageA);
    const fragments = [second.refs.q2, first.refs.q1, background];
    const bodies = page.locator(fragments.map(id => `#${id}`).join(", "));
    expect(await bodies.evaluateAll(els => els.map(el => el.id))).toEqual(fragments);
    const stageJump = await openJump(page);
    expect(await jumpIds(stageJump)).toEqual([background, first.refs.q1, second.refs.q2]);
    await page.keyboard.press("Escape");
    await stageJump.waitFor({ state: "hidden" });

    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const bar = await barOf(page).evaluate((el) => el.getBoundingClientRect().top);
    expect(bar).toBe(0);

    await page.keyboard.press("l");
    expect(await selected(page)).toBe(stageB);
    expect(await shownBlocks(page)).toEqual([research.refs.doc]);
    await page.keyboard.press("l");
    expect(await selected(page)).toBe("topics");
    await page.keyboard.press("h");
    await page.keyboard.press("h");
    await page.keyboard.press("h");
    expect(await selected(page)).toBe("overview");
    expect(await shownBlocks(page)).toEqual([]);
    await page.keyboard.press("h");
    expect(await selected(page)).toBe("overview");

    const overviewIndex = await openJump(page);
    expect(await jumpIds(overviewIndex)).toEqual(["overview:decisions", "overview:visit-row", "overview:progress-row", "overview:decided"]);
    await overviewIndex.getByRole("link", { name: "Needs you 1", exact: true }).click();
    await overviewIndex.waitFor({ state: "hidden" });
    expect(await selected(page)).toBe("overview");
    await page.getByRole("button", { name: /Keep the second choice.*waiting/ }).click();
    expect(await page.getByRole("link", { name: /^Open Q2 in/ }).isVisible()).toBe(true);
    const reopened = await openJump(page);
    await reopened.getByRole("link", { name: "Progress", exact: true }).click();
    await reopened.waitFor({ state: "hidden" });
    await page.getByRole("region", { name: "Delivery observations and reports", exact: true }).waitFor();

    const clearance = () => barOf(page).evaluate((bar, id) =>
      document.getElementById(id)!.getBoundingClientRect().top - bar.getBoundingClientRect().bottom, research.refs.doc);
    await page.goto(`${a.live.url}#${research.refs.doc}`);
    await page.locator(`#${research.refs.doc}`).waitFor();
    expect(await selected(page)).toBe(stageB);
    expect(await clearance()).toBeGreaterThanOrEqual(0);
    if (process.env.FLOW_READER_EVIDENCE) {
      const dir = process.env.FLOW_READER_EVIDENCE;
      mkdirSync(dir, { recursive: true });
      for (const theme of ["Light", "Dark"]) {
        await setReaderTheme(page, theme);
        await page.evaluate(() => scrollTo(0, 0));
        const name = join(dir, `${theme.toLowerCase()}-research`);
        await page.screenshot({ path: `${name}.png`, fullPage: true });
        writeFileSync(`${name}.aria.txt`, await page.locator("body").ariaSnapshot());
      }
    }
    for (let i = 0; i < 3; i++) {
      await page.reload();
      await page.locator(`#${research.refs.doc}`).waitFor();
      expect(await selected(page)).toBe(stageB);
      expect(await clearance()).toBeGreaterThanOrEqual(0);
    }

    await page.goto(`${a.live.url}#${second.refs.q2}`);
    await page.locator(`#${second.refs.q2}`).waitFor();
    await page.keyboard.press("j");
    const ring = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const css = getComputedStyle(el);
      return { stop: el.closest("[data-stop]")?.id, width: css.outlineWidth, offset: css.outlineOffset };
    });
    expect(ring.stop).toBe(first.refs.q1);
    expect([ring.width, ring.offset]).toEqual(["2px", "0px"]);
    await page.keyboard.press("Enter");
    await page.locator(`#${first.refs.q1}`).getByRole("list", { name: "Choices" }).waitFor();
  } finally {
    await context.close();
  }
}, 120_000);

test("Jump lists the latest attempts, one Assumed-picks entry, and exact reading destinations", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Long decision history"]);
  const assumed = (ref: string, decision: string) => ({ kind: "assumed", ref, decision, pick: "Keep the existing choice", why: "The agreed behavior stays unchanged." });
  const first = submit(opened.flow, opened.stage, [
    { kind: "background", ref: "context", title: "Deployment context", summary: "Context.", sections: [{ heading: "Today", body: "One route." }], sources: ["GLOSSARY.md"] },
    assumed("first-pick", "Keep captured evidence"),
    assumed("second-pick", "Preserve Đặng Thị Ngọc Hân's review notes"),
    doc("long", "Decision [`evidence`](https://example.test/evidence)", 30),
    assumed("third-pick", "Retain the European production environment"),
    { kind: "round", now: "The routing options are ready for review.", questions: [question("original", "Keep the deployment route?"), question("cross", "Keep the fallback?")] },
  ]).refs;
  const second = submit(opened.flow, opened.stage, [{ kind: "round", now: "The deployment route remains undecided.", questions: [question("retry", "Revisit the deployment route?", first.original)] }]).refs;
  submit(opened.flow, opened.stage, [
    { kind: "answer", question: second.retry, response: { status: "answered", picks: ["A"] } },
    { kind: "stage", state: "finished", result: "Review complete.", meaning: ["The recorded decisions apply."], retire: [{ question: first.cross, reason: "Continue in a later Stage." }] },
  ]);
  const later = cli(["open", "--status", "Reviewing the change.", "--flow", opened.flow, "--skill", "research", "--parent", opened.stage]);
  const third = submit(later.flow, later.stage, [{ kind: "round", now: "The deployment route is settled and the fallback still needs a decision.", questions: [question("retry", "Revisit the fallback?", first.cross)] }]).refs;
  const page = await browser.newPage({ viewport: { width: 800, height: 900 } });
  try {
    await page.goto(`${opened.live.url}#${first.long}`);
    await page.locator(`#${first.long}`).waitFor();
    const jump = page.getByRole("dialog", { name: "Contents" });
    const trigger = contentsButton(page);
    expect(await jump.isVisible()).toBe(false);
    await page.keyboard.press("g");
    await jump.waitFor({ timeout: 3000 });
    const links = jump.getByRole("link");
    expect(await links.evaluateAll(as => as.map(a => a.getAttribute("href")))).toEqual(
      [first.long, first.cross, second.retry, first["first-pick"], first.context].map(id => `#${id}`),
    );
    expect(await jump.getByRole("link", { name: /Revisit the deployment route/ }).isVisible()).toBe(true);
    expect(await jump.getByRole("link", { name: "Decision evidence", exact: true }).getAttribute("aria-current")).toBe("location");
    const formatted = jump.getByRole("link", { name: "Decision evidence", exact: true });
    expect(await formatted.locator("code").innerText()).toBe("evidence");
    expect(await formatted.locator("a").count()).toBe(0);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    for (const link of [formatted, jump.getByRole("link", { name: "Agent decisions", exact: true })]) {
      const { height, padding } = await link.evaluate(el => {
        const { paddingInlineStart, paddingInlineEnd } = getComputedStyle(el);
        return { height: el.getBoundingClientRect().height, padding: [paddingInlineStart, paddingInlineEnd] };
      });
      expect(height, `Hit height of ${await link.textContent()}`).toBeGreaterThanOrEqual(28);
      expect(padding).toEqual(["8px", "8px"]);
    }
    const gap = await formatted.locator("code").evaluate(code => {
      const prose = code.previousSibling as Text;
      const range = document.createRange();
      range.setStart(prose, 0);
      range.setEnd(prose, prose.data.trimEnd().length);
      return code.getBoundingClientRect().left - range.getBoundingClientRect().right;
    });
    expect(gap, "Rendered space between Decision and the inline code").toBeGreaterThan(1);
    await jump.getByRole("link", { name: "Agent decisions", exact: true }).click();
    await jump.waitFor({ state: "hidden" });
    expect(await hash(page)).toBe(first["first-pick"]);
    expect(await page.getByRole("button", { name: /D1 Keep captured evidence/, expanded: true }).isVisible()).toBe(true);
    await trigger.click();
    await page.keyboard.press("Escape");
    await jump.waitFor({ state: "hidden" });
    expect(await trigger.evaluate(el => el === document.activeElement)).toBe(true);
    await page.goto(`${opened.live.url}#${first.cross}`);
    await page.locator(`#${first.cross}`).waitFor();
    await page.locator(`#${first.cross}`).locator(`a[href="#${third.retry}"]`).first().click();
    await page.locator(`#${third.retry}`).waitFor();
    await trigger.click();
    expect(await jump.getByRole("link", { name: /Revisit the fallback.*waiting/ }).getAttribute("href")).toBe(`#${third.retry}`);
  } finally {
    await page.close();
  }
}, 120_000);

test("a fresh bare link opens the Flow's current decision queue before choosing a Stage", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Production failover decisions"]);
  const first = submit(opened.flow, opened.stage, [{ kind: "round", now: "The initial failover review is ready.", questions: [
    question("prior", "Keep the existing failover?"),
    question("settled", "Keep the release freeze?"),
  ] }]).refs;
  submit(opened.flow, opened.stage, [
    { kind: "answer", question: first.prior, response: { status: "answered", text: "What if the replica is stale?" }, reading: { outcome: "concern", unresolved: "Check replica lag." } },
    { kind: "answer", question: first.settled, response: { status: "answered", picks: ["A"] } },
  ]);
  const next = submit(opened.flow, opened.stage, [{ kind: "round", now: "Replica lag crossed the failover threshold.", questions: [
    question("retry", "Change the failover threshold?", first.prior),
    question("reply", "Keep the replica alert?"),
    question("fresh", "Add the [follow-up report](#report) for `AvailabilityZoneRecoveryConfigurationWithDelayedReplicaPromotion`?"),
  ] }]).refs;
  submit(opened.flow, opened.stage, [{ kind: "answer", question: next.reply, response: { status: "answered", text: "Who receives the alert?" }, reading: { outcome: "question", unresolved: "Name the on-call team." } }]);
  const research = cli(["open", "--status", "Reviewing the change.", "--flow", opened.flow, "--skill", "research", "--parent", opened.stage]);
  const second = submit(research.flow, research.stage, [{ kind: "round", now: "The retention review needs an owner.", questions: [
    question("retention", "Assign the retention review?"),
  ] }]).refs;
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.goto(opened.live.url);
    const decisions = page.getByRole("region", { name: "Needs you · 4", exact: true });
    await decisions.waitFor({ timeout: 3000 });
    expect(await selected(page)).toBe("overview");
    expect(await hash(page)).toBe("");
    const rows = decisions.getByRole("listitem");
    const [retry, reply, fresh, retention] = await rows.all();
    for (const row of [retry!, reply!, fresh!, retention!]) await row.getByRole("button").click();
    expect(await rows.getByRole("link").evaluateAll(links => links.map(link => link.getAttribute("href")))).toEqual([next.retry, next.reply, next.fresh, second.retention].map(id => `#${id}`));
    expect(await retention!.getByText("The retention review needs an owner.", { exact: true }).isVisible()).toBe(true);
    expect(await retry!.getByText("Replica lag crossed the failover threshold.", { exact: true }).isVisible()).toBe(true);
    expect(await retry!.getByText("Concern", { exact: true }).isVisible()).toBe(true);
    expect(await reply!.getByText("Your words, still open", { exact: true }).isVisible()).toBe(true);
    const report = fresh!.getByRole("link");
    expect(await report.getAttribute("href")).toBe(`#${next.fresh}`);
    expect(await fresh!.getByRole("button").locator("code").textContent()).toBe("AvailabilityZoneRecoveryConfigurationWithDelayedReplicaPromotion");
    expect(await retry!.getByRole("button").innerText()).toContain("waiting");
    expect(await retry!.locator("time").count()).toBe(0);
    await capture(page, "overview-decisions-1280", true);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.emulateMedia({ colorScheme: "dark" });
    const wideFont = await useWideReaderFont(page);
    await waitForReaderLayout(page);
    await barOf(page).getByRole("button", { name: "Needs you · 4", exact: true }).waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await stagesButton(page).click();
    const map = page.getByRole("dialog", { name: "Stages", exact: true });
    const mapStages = map;
    await mapStages.waitFor();
    expect(await mapStages.getByRole("region", { name: "Needs you" }).getByRole("link").count()).toBe(2);
    await page.keyboard.press("Escape");
    await map.waitFor({ state: "hidden" });
    await capture(page, "overview-decisions-320-dark", true);
    await wideFont.evaluate(el => { el.parentNode?.removeChild(el); });
    await retry!.getByRole("link").click();
    await page.locator(`#${next.retry}`).waitFor();
    expect(await selected(page)).toBe(opened.stage);
    expect(await hash(page)).toBe(next.retry);
    await page.keyboard.press("n");
    expect(await hash(page)).toBe(next.reply);
    await page.goBack();
    await decisions.waitFor();
    expect(await hash(page)).toBe("");
    await page.goto(`${opened.live.url}#${research.stage}`);
    await shown(page, research.stage);
    await page.goto(`${opened.live.url}#${first.prior}`);
    await page.locator(`#${first.prior}`).getByRole("button", { name: /^Q1\b/, expanded: true }).waitFor();
    expect(await selected(page)).toBe(opened.stage);
  } finally {
    await page.close();
  }
}, 30_000);

test("with no open question the page opens on Overview", async () => {
  const a = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Nothing open"]);
  submit(a.flow, a.stage, [doc("doc", "Settled findings")]);
  const context = await browser.newContext({ viewport: { width: 1280, height: 700 } });
  try {
    const page = await context.newPage();
    await page.goto(a.live.url);
    await barOf(page).waitFor();
    expect(await selected(page)).toBe("overview");
    expect(await page.locator("#overview").isVisible()).toBe(true);
    expect(await page.getByRole("heading", { name: /^Needs you ·/ }).count()).toBe(0);
    await page.keyboard.press("g");
    const jump = page.getByRole("dialog", { name: "Contents", exact: true });
    await jump.waitFor();
    for (const name of ["Progress", "Changed since you last looked", "Decided"]) {
      expect(await jump.getByRole("link", { name: new RegExp(`^${name}\\b`) }).isVisible()).toBe(true);
    }
    await jump.getByRole("link", { name: /^Decided\b/ }).click();
    await jump.waitFor({ state: "hidden" });
    expect(await hash(page)).toBe("overview:decided");
    await page.keyboard.press("g");
    expect(await jump.getByRole("link", { name: /^Decided\b/ }).getAttribute("aria-current")).toBe("location");
  } finally {
    await context.close();
  }
}, 120_000);

test("old migrated tab fragments open their Stage's tab", async () => {
  const historical = join(home, ".vstack", "tmp", "_global", "tab-history");
  mkdirSync(historical, { recursive: true });
  writeFileSync(join(historical, "page.jsonl"), [
    { type: "page", id: "page", title: "Historical tabs" },
    { type: "stage", id: "first", skill: "grill-me", state: "in-progress", order: 1 },
    { type: "stage", id: "second", skill: "research", state: "in-progress", order: 2 },
    { type: "round", id: "r1", stage: "first", time: "2026-10-28T20:09:59+07:00", session: 1, round: 1 },
    { type: "question", id: "open-question", round: "r1", q: 1, title: "Still open?", description: "Pick one.",
      options: [{ label: "A. Keep", does: "Keeps it", gains: ["Stable"], costs: ["None"] }] },
  ].map((row) => JSON.stringify(row)).join("\n") + "\n");
  const migrated = cli(["migrate", historical]);
  const context = await browser.newContext({ viewport: { width: 1280, height: 700 } });
  try {
    const page = await context.newPage();
    for (const fragment of ["tab-stage-second", "stage-second", "tab-second"]) {
      await page.goto(`${migrated.live.url}#${fragment}`);
      await page.reload();
      await shown(page, "second");
      expect(await selected(page)).toBe("second");
    }
  } finally {
    await context.close();
  }
}, 120_000);

test("old Topics fragments open the Topics view", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Old Topics link"]);
  const page = await browser.newPage();
  try {
    for (const fragment of ["overview:topics", "overview:topics-row", "tab-topics"]) {
      await page.goto(`${opened.live.url}#${fragment}`);
      await page.getByRole("region", { name: "Topic notes", exact: true }).waitFor({ timeout: 4000 });
      expect(await selected(page)).toBe("topics");
    }
  } finally { await page.close(); }
});

test("n and j keep their place when the preceding question is inside Earlier", async () => {
  const a = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Tab end"]);
  const long = doc("long", "Long findings", 12);
  const round = submit(a.flow, a.stage, [long, { kind: "round", now: "The routing options are ready for review.", questions: [question("q1", "Keep the first choice?"), question("q2", "Keep the second choice?")] }]);
  const { q1, q2 } = round.refs;
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(`${a.live.url}#${a.stage}`);
    await shown(page, a.stage);
    const visits: string[] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("n");
      await Bun.sleep(150);
      visits.push(await page.evaluate(() => location.hash.slice(1)));
    }
    expect(visits).toEqual([q1, q2, q1]);
    await page.keyboard.press("n");
    await page.locator(`#${q2}`).getByRole("heading", { name: "Keep the second choice?", exact: true }).waitFor();
    await page.keyboard.press("j");
    const earlier = page.getByRole("button", { name: /^Earlier in this Stage/ });
    const earlierId = await earlier.evaluate(el => el.id);
    await page.waitForFunction(id => document.activeElement?.id === id, earlierId);
    expect(await hash(page)).toBe(earlierId);
    await page.keyboard.press("n");
    await page.locator(`#${q1}`).getByRole("heading", { name: "Keep the first choice?", exact: true }).waitFor();
    expect(await hash(page)).toBe(q1);
  } finally {
    await context.close();
  }
}, 120_000);

test("n stays in the Focused Stage and wraps after Map links, fragments, h, and l", async () => {
  const a = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "wayfinder", "--ticket", "410", "--title", "Parallel tickets"]);
  const first = submit(a.flow, a.stage, [{ kind: "round", now: "The routing options are ready for review.", questions: [question("q1", "First route?"), question("q2", "Second route?")] }]).refs;
  const b = cli(["open", "--status", "Reviewing the change.", "--skill", "wayfinder", "--ticket", "411", "--flow", a.flow]);
  const second = submit(b.flow, b.stage, [{ kind: "round", now: "The routing options are ready for review.", questions: [question("q1", "Newer first route?"), question("q2", "Newer second route?")] }]).refs;
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.goto(`${a.live.url}#${b.stage}`);
    await shown(page, b.stage);
    expect(await selected(page)).toBe(b.stage);

    await goViaMap(page, a.stage);
    const visits: string[] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("n");
      visits.push(await hash(page));
      expect(await selected(page)).toBe(a.stage);
    }
    expect(visits).toEqual([first.q1, first.q2, first.q1]);

    await page.keyboard.press("l");
    expect(await selected(page)).toBe(b.stage);
    await page.keyboard.press("n");
    expect(await hash(page)).toBe(second.q1);
    await page.keyboard.press("h");
    expect(await selected(page)).toBe(a.stage);
    await page.keyboard.press("n");
    expect(await hash(page)).toBe(first.q1);

    await page.goto(`${a.live.url}#${second.q2}`);
    await page.locator(`#${second.q2}`).waitFor();
    expect(await selected(page)).toBe(b.stage);
    await page.keyboard.press("n");
    expect(await hash(page)).toBe(second.q1);

    await page.evaluate((id) => { location.hash = `#${id}`; }, first.q2);
    await shown(page, a.stage);
    await page.keyboard.press("n");
    expect(await hash(page)).toBe(first.q1);

    const repaint = () => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await page.goto(`${a.live.url}#${second.q2}`);
    await page.locator(`#${second.q2}`).waitFor();
    await repaint();
    await page.keyboard.press("n");
    expect(await hash(page)).toBe(second.q1);
    await repaint();
    expect(await hash(page)).toBe(second.q1);

    const askViaJump = async (id: string) => {
      const panel = await openJump(page);
      await panel.locator(`a[href="#${id}"]`).click();
      await panel.waitFor({ state: "hidden" });
    };
    for (let i = 0; i < 100; i++) {
      await page.goto(`${a.live.url}#${second.q1}`);
      await page.getByRole("heading", { name: "Newer first route?", exact: true }).waitFor();
      await page.keyboard.press("n");
      expect(await hash(page)).toBe(second.q2);
      expect(await selected(page)).toBe(b.stage);
      expect(await page.locator(`#${second.q2}`).evaluate((el) => el === document.activeElement)).toBe(true);
      await repaint();
      expect(await hash(page)).toBe(second.q2);
    }

    await page.keyboard.press("n");
    await askViaJump(second.q2);
    await repaint();
    expect(await hash(page)).toBe(second.q2);
    await askViaJump(second.q1);
    await repaint();
    await page.keyboard.press("n");
    expect(await hash(page)).toBe(second.q2);
  } finally {
    await context.close();
  }
}, 120_000);

test("n stays put and explains when the Focused Stage has no open questions", async () => {
  const a = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "wayfinder", "--title", "Settled ticket"]);
  const settled = submit(a.flow, a.stage, [doc("doc", "Settled findings"), { kind: "round", now: "The routing options are ready for review.", questions: [question("q", "Settled route?")] }]).refs;
  submit(a.flow, a.stage, [{ kind: "answer", question: settled.q, response: { status: "answered", picks: ["A"] } }]);
  const b = cli(["open", "--status", "Reviewing the change.", "--skill", "wayfinder", "--flow", a.flow]);
  submit(b.flow, b.stage, [{ kind: "round", now: "The routing options are ready for review.", questions: [question("q", "Other ticket route?")] }]);
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  try {
    const page = await context.newPage();
    await page.goto(`${a.live.url}#${settled.doc}`);
    await page.locator(`#${settled.doc}`).waitFor();
    const before = await page.evaluate(() => ({ hash: location.hash, y: scrollY }));
    await page.keyboard.press("n");
    expect(await selected(page)).toBe(a.stage);
    expect(await page.evaluate(() => ({ hash: location.hash, y: scrollY }))).toEqual(before);
    expect(await page.locator(`#${a.stage} [role="status"]`).isVisible()).toBe(true);
  } finally {
    await context.close();
  }
}, 120_000);

test("Overview and Topics use Flow-wide n order while Stage tabs keep the existing eligibility rules", async () => {
  const a = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "wayfinder", "--title", "Eligible ticket questions"]);
  const first = submit(a.flow, a.stage, [{ kind: "round", now: "The routing options are ready for review.", questions: [
    question("open", "First open route?"), question("settled", "Settled route?"), question("stale", "Earlier route?"),
  ] }]).refs;
  const again = submit(a.flow, a.stage, [
    { kind: "answer", question: first.settled, response: { status: "answered", picks: ["A"] } },
    { kind: "round", now: "The routing options are ready for review.", questions: [question("again", "Revised route?", first.stale)] },
  ]).refs.again;
  const b = cli(["open", "--status", "Reviewing the change.", "--skill", "wayfinder", "--flow", a.flow]);
  const newest = submit(b.flow, b.stage, [
    { kind: "topic", title: "Navigation context", summary: "Parallel tickets.", body: "Each ticket has its own Stage.", sources: ["GLOSSARY.md"] },
    { kind: "round", now: "The routing options are ready for review.", questions: [question("q", "Newest route?")] },
  ]).refs.q;
  const finished = cli(["open", "--status", "Reviewing the change.", "--skill", "research", "--flow", a.flow]);
  const retired = submit(finished.flow, finished.stage, [{ kind: "round", now: "The routing options are ready for review.", questions: [question("q", "Deferred route?")] }]).refs.q;
  submit(finished.flow, finished.stage, [
    { kind: "close", decisions: [{ question: retired, text: "Deferred until another ticket." }] },
    { kind: "stage", state: "finished", result: "Review complete.", meaning: ["The recorded decisions apply."], retire: [{ question: retired, reason: "Deferred until another ticket." }] },
  ]);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(`${a.live.url}#${b.stage}`);
    await shown(page, b.stage);
    for (const tab of ["overview", "topics"]) {
      await page.goto(`${a.live.url}#${tab}`);
      await page.reload();
      await page.locator(`#${tab}`).waitFor();
      expect(await selected(page)).toBe(tab);
      await page.keyboard.press("n");
      expect(await hash(page)).toBe(newest);
      expect(await selected(page)).toBe(b.stage);
    }
    for (const tab of ["overview", "topics"]) {
      await page.goto(`${a.live.url}#${newest}`);
      await page.locator(`#${newest}`).waitFor();
      if (tab === "overview") await barOf(page).getByRole("link", { name: "Eligible ticket questions", exact: true }).click();
      else await goViaMap(page, tab);
      await shown(page, tab);
      await page.keyboard.press("n");
      expect(await hash(page)).toBe(first.open);
    }

    await page.goto(`${a.live.url}#${first.open}`);
    await page.locator(`#${first.open}`).waitFor();
    const visits: string[] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("n");
      visits.push(await hash(page));
    }
    expect(visits).toEqual([again, first.open, again]);
    await page.goto(`${a.live.url}#${retired}`);
    await page.locator(`#${retired}`).waitFor();
    await page.keyboard.press("n");
    expect(await hash(page)).toBe(retired);
    expect(await selected(page)).toBe(finished.stage);
  } finally {
    await context.close();
  }
}, 120_000);

test("at 360px the bar stays one row without page overflow and fragments clear it", async () => {
  const a = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Many Stages"]);
  let last = a;
  for (const skill of ["research", "to-spec", "to-tickets", "code-review", "maintain-app-verification", "open-pr", "babysit"]) {
    last = cli(["open", "--status", "Reviewing the change.", "--skill", skill, "--flow", a.flow, "--parent", a.stage]);
    submit(last.flow, last.stage, [doc("doc", `${skill} findings`)]);
  }
  const many = submit(last.flow, last.stage, [doc("long", "Long findings", 20), { kind: "round", now: "The routing options are ready for review.", questions: Array.from({ length: 16 }, (_, i) => question(`q${i}`, `Ship part ${i + 1}?`)) }]).refs;
  const target = many.long;
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  try {
    const page = await context.newPage();
    await page.goto(`${a.live.url}#${target}`);
    await page.locator(`#${target}`).waitFor();
    const bar = barOf(page);
    const geometry = await bar.evaluate((el, id) => {
      const row = el.getBoundingClientRect();
      return {
        height: row.height,
        overflow: document.documentElement.scrollWidth - innerWidth,
        below: document.getElementById(id)!.getBoundingClientRect().top - row.bottom,
      };
    }, target);
    expect(geometry.height).toBe(36);
    expect(geometry.overflow).toBeLessThanOrEqual(0);
    expect(geometry.below).toBeGreaterThanOrEqual(0);

    await page.evaluate(() => { location.hash = "#overview"; });
    await page.locator("#overview").waitFor();
    await page.evaluate((id) => { location.hash = `#${id}`; }, target);
    await Bun.sleep(200);
    expect(await bar.evaluate((el, id) =>
      document.getElementById(id)!.getBoundingClientRect().top - el.getBoundingClientRect().bottom, target)).toBeGreaterThanOrEqual(0);
  } finally {
    await context.close();
  }
}, 120_000);

test("Stages keys move focus without changing the view until the user chooses a row", async () => {
  const a = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Navigate the Stages"]);
  const page = await browser.newPage();
  try {
    await page.goto(a.live.url);
    await barOf(page).waitFor();
    await page.keyboard.press("m");
    const menu = page.getByRole("dialog", { name: "Stages" });
    const links = menu.getByRole("link");
    await links.first().focus();
    const topics = menu.getByRole("link", { name: "Topics", exact: false });
    const rowBox = await topics.boundingBox();
    await page.keyboard.press("j");
    expect(await topics.evaluate(el => {
      const style = getComputedStyle(el);
      return [el === document.activeElement, style.outlineWidth, style.outlineOffset];
    })).toEqual([true, "2px", "0px"]);
    expect(await topics.boundingBox()).toEqual(rowBox);
    await page.keyboard.press("k");
    expect(await links.first().evaluate(el => el === document.activeElement)).toBe(true);
    await page.keyboard.press("j");
    await page.keyboard.press("Enter");
    await shown(page, "topics");
    await menu.waitFor({ state: "hidden" });
    await page.keyboard.press("h");
    await shown(page, a.stage);
    await page.keyboard.press("l");
    await shown(page, "topics");
  } finally { await page.close(); }
});

test("Escape returns focus to the Stages trigger after keyboard opening", async () => {
  const a = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Stages focus return"]);
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(a.live.url);
    const trigger = stagesButton(page);
    const map = page.getByRole("dialog", { name: "Stages", exact: true });
    expect(await trigger.getAttribute("aria-haspopup")).toBe("dialog");
    for (const openWith of ["m", "Enter"] as const) {
      if (openWith === "Enter") await trigger.focus();
      await page.keyboard.press(openWith);
      await map.waitFor();
      await page.keyboard.press("Escape");
      await map.waitFor({ state: "hidden" });
      await trigger.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
      expect(await trigger.evaluate((el) => el === document.activeElement)).toBe(true);
    }
  } finally {
    await context.close();
  }
}, 120_000);


test("Map shortcuts ignore editable controls and modified keys", async () => {
  const a = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Typing with Map"]);
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(a.live.url);
    await barOf(page).waitFor();
    const map = page.getByRole("dialog", { name: "Stages", exact: true });
    for (const inside of [false, true]) {
      if (inside) {
        await page.keyboard.press("m");
        await map.waitFor();
      }
      for (const tag of ["input", "textarea", "select", "div"]) {
        await page.evaluate(({ tag, inside }) => {
          const el = document.createElement(tag);
          el.id = "typing-probe";
          if (tag === "div") el.contentEditable = "true";
          (inside ? document.querySelector('[data-menu="Stages"]')! : document.body).append(el);
          el.focus();
        }, { tag, inside });
        const before = page.url();
        for (const key of ["m", "g", "h", "l", "j", "k", "n", "t", "ArrowDown", "ArrowRight"]) await page.keyboard.press(key);
        expect(await map.isVisible()).toBe(inside);
        expect(page.url()).toBe(before);
        expect(await page.locator("#typing-probe").evaluate((el) => el === document.activeElement)).toBe(true);
        await page.locator("#typing-probe").evaluate((el) => el.remove());
      }
      if (inside) {
        for (const key of ["Control+m", "Meta+m", "Alt+m", "Shift+m", "Control+j", "Alt+l"]) {
          await page.keyboard.press(key);
          expect(await map.isVisible()).toBe(true);
        }
      }
    }
  } finally {
    await context.close();
  }
}, 120_000);
