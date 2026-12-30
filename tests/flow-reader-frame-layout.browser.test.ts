import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { decisionBrief } from "./support/decision-brief.ts";
import { ENV, git } from "./support/fixture.ts";

const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");
type Receipt = { flow: string; stage: string; refs: Record<string, string>; live: { url: string } };

async function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-frame-layout-")));
  const home = join(root, "home");
  mkdirSync(home);
  const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = socket.port;
  socket.stop(true);
  function cli(args: string[], items?: object[]): Receipt {
    const child = Bun.spawnSync([process.execPath, script, ...args, "--home", home, "--session", "01a25990-1b34-7693-8f7d-674bfc2ea269", "--agent", "RepairVerdict1b"], {
      cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
      stdin: items ? Buffer.from(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (child.exitCode !== 0) throw Error(`${args.join(" ")}: ${child.stderr}`);
    return JSON.parse(child.stdout.toString()) as Receipt;
  }
  const browser = await chromium.launch({ headless: true });
  return { root, browser, cli, async close() { await browser.close(); cli(["host", "stop"]); rmSync(root, { recursive: true, force: true }); } };
}

const doc = (prose: string) => ({ kind: "result", shape: "document", title: "Release notes", sections: [{ heading: "Delivery", blocks: [{ prose }] }] });
const question = (ref: string, again?: string) => ({
  short_name: ref,
  ref, title: "How should we publish the notes?", description: `Read the ${ref} publication evidence.`,
  brief: decisionBrief(ref, again ? { again: "The earlier publication route needed more evidence." } : {}),
  ...(again ? { again } : {}), needs: [{ need: `Review the ${ref} evidence`, kind: "prose" }],
  options: [{ label: `${ref} publication route`, does: `Uses the ${ref} route.`, gains: ["Traceable notes"], costs: ["One review"] }],
});
const viewport = { width: 880, height: 1100 };
const id = (value: string) => `[id="${value}"]`;
const token = (page: Page, name: string) => page.locator("body").evaluate((body, name) => {
  const sample = document.createElement("span");
  sample.style.color = `var(${name})`;
  body.append(sample);
  const color = getComputedStyle(sample).color;
  sample.remove();
  return color;
}, name);

for (const colorScheme of ["dark", "light"] as const) {
  test(`The question gives wrapped pros and cons the same space and type in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const flow = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Publish the release notes"]);
      const draft = question("draft");
      const long = "The writer can review the complete set of notes before the release goes live.";
      draft.options[0]!.gains.push(long);
      draft.options[0]!.costs.push(long);
      const asked = f.cli(["submit"], [{ kind: "round", now: "The draft is ready.", questions: [draft] }]);
      const page = await f.browser.newPage({ viewport: { width: 400, height: 900 }, colorScheme });
      await page.goto(`${flow.live.url}#${asked.refs.draft}`);
      const points = page.getByRole("list", { name: "Choices" }).getByText(long, { exact: true });
      await points.first().waitFor();
      const sizes = await points.evaluateAll(rows => rows.map(el => {
        const { fontSize, lineHeight, fontWeight } = getComputedStyle(el);
        return { fontSize, lineHeight, fontWeight, width: el.clientWidth, height: el.clientHeight, clipped: el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth };
      }));
      expect(sizes).toHaveLength(2);
      expect(sizes[0]).toEqual(sizes[1]);
      expect(sizes[0]).toMatchObject({ fontSize: "14px", lineHeight: "20px", clipped: false });
      expect(sizes[0]!.height).toBeGreaterThan(20);
    } finally { await f.close(); }
  });

  test(`Changed rows disclose in Overview in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const flow = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Publish the release notes"]);
      f.cli(["submit"], [{ ...doc("Publish the older draft."), ref: "doc" }]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      page.setDefaultTimeout(4000);
      const changes = page.getByRole("navigation", { name: "Changed since you last looked" });
      await page.goto(flow.live.url);
      await changes.getByText(/First visit in this browser/).waitFor();
      f.cli(["submit"], [{ kind: "topic", ref: "notes", title: "Release checklist", summary: "Check before release.", body: "Check the publish window first.", sources: ["Local release notes"] }]);
      await page.reload();
      const row = changes.getByRole("button", { name: /^Topic note · Release checklist.*new/ });
      await row.waitFor();
      const url = page.url();
      const chevron = row.locator('[aria-hidden="true"]').first();
      expect(await chevron.evaluate(el => getComputedStyle(el).rotate)).toBe("none");
      await row.press("Enter");
      await changes.getByText("Check the publish window first.", { exact: true }).waitFor();
      expect(await row.getAttribute("aria-expanded")).toBe("true");
      expect(await chevron.evaluate(el => getComputedStyle(el).rotate)).toBe("90deg");
      expect(page.url()).toBe(url);
      await row.press("Enter");
      expect(await changes.getByText("Check the publish window first.", { exact: true }).isVisible()).toBe(false);
    } finally { await f.close(); }
  });

  test(`Progress shows observed and reported rows together in ${colorScheme}`, async () => {
    const f = await fixture();
    git(f.root, "init", "-q", "-b", "reader-work");
    git(f.root, "commit", "-q", "--allow-empty", "-m", "Seed reader work");
    const provider = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => Response.json({ observed_at: new Date().toISOString(), records: [{ name: "Lint", state: "passed" }] }) });
    try {
      mkdirSync(join(f.root, "docs", "vstack"), { recursive: true });
      writeFileSync(join(f.root, "docs", "vstack", "ci.md"), `- Flow observation: ${JSON.stringify({ adapter: "http-json", url: provider.url.origin, poll_seconds: 0.1 })}\n`);
      const flow = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Publish the release notes"]);
      const { refs } = f.cli(["submit"], [
        { kind: "task", ref: "publish", title: "Publish notes" },
        { kind: "blocker", ref: "window", text: "Wait for the publish window.", tasks: ["publish"] },
        { kind: "check", ref: "e2e", name: "End to end", outcome: "pending" },
      ]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      page.setDefaultTimeout(4000);
      await page.goto(flow.live.url);
      await page.getByRole("button", { name: /^Progress/ }).click();
      const list = page.getByRole("list", { name: "Pull requests and checks" });
      const observed = list.getByRole("listitem").filter({ hasText: "Lint" });
      const reported = list.getByRole("listitem").filter({ hasText: "End to end" });
      await observed.waitFor();
      expect(await observed.innerText()).toMatch(/Lint\s+passed$/i);
      expect(await reported.innerText()).toMatch(/End to end\s+pending · reported by the agent$/i);
      expect(await observed.locator(".state-dot").isVisible()).toBe(true);
      expect(await reported.locator(".state-dot").isVisible()).toBe(true);
      const notSetUp = list.getByRole("button", { name: "Code host not set up", exact: true });
      await notSetUp.waitFor({ timeout: 2000 });
      expect(await notSetUp.locator(".state-dot").isVisible()).toBe(true);
      await page.getByRole("button", { name: /Publish notes.*blocked: Wait for the publish window/ }).waitFor();
      await page.goto(`${flow.live.url}#${refs.e2e}-evidence`);
      await page.locator(id(`${refs.e2e}-evidence`)).waitFor();
      expect(new URL(page.url()).hash).toBe(`#${refs.e2e}-evidence`);
    } finally { provider.stop(true); await f.close(); }
  });

  test(`Finished Stage presents its rounds and the folded attempt chain in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const flow = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Publish the release notes"]);
      const earlier = f.cli(["submit"], [{ kind: "round", now: "The earlier notes are ready for review.", questions: [question("earlier")] }]).refs.earlier!;
      const latest = f.cli(["submit"], [{ kind: "round", now: "The replacement notes are ready for review.", questions: [question("latest", earlier)] }]).refs.latest!;
      f.cli(["submit"], [{ kind: "answer", question: latest, response: { status: "answered", picks: ["A"] } }, { ...doc("Publish the final notes."), ref: "report" }, { kind: "stage", state: "finished" }]);
      const context = await f.browser.newContext({ viewport, colorScheme, timezoneId: "UTC" });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(4000);
        await page.goto(`${flow.live.url}#${flow.stage}`);
        const stage = page.getByRole("region", { name: "Research", exact: true });
        await stage.getByRole("heading", { name: /^Rounds 1 to 2 · \d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}$/ }).waitFor();
        expect(await stage.getByRole("button", { name: /Earlier in this Stage/ }).count()).toBe(0);
        expect(await stage.getByRole("button", { name: /^Q1 How should we publish the notes/ }).count()).toBe(1);
        expect(await stage.getByRole("heading", { name: "Release notes", exact: true }).count()).toBe(0);
      } finally { await context.close(); }
    } finally { await f.close(); }
  });

  test(`Finished Stage deep links keep each question attempt and nested target in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const flow = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Publish the release notes"]);
      const earlier = f.cli(["submit"], [{ kind: "round", now: "The earlier notes are ready for review.", questions: [question("earlier")] }]).refs.earlier!;
      const latest = f.cli(["submit"], [{ kind: "round", now: "The replacement notes are ready for review.", questions: [question("latest", earlier)] }]).refs.latest!;
      f.cli(["submit"], [{ kind: "answer", question: latest, response: { status: "answered", picks: ["A"] } }, { kind: "stage", state: "finished" }]);
      for (const [fragment, active, other] of [[earlier, "earlier", "latest"], [latest, "latest", "earlier"], [`${earlier}-choices`, "earlier", "latest"]] as const) {
        const page = await f.browser.newPage({ viewport, colorScheme });
        try {
          page.setDefaultTimeout(4000);
          await page.goto(`${flow.live.url}#${fragment}`);
          const stage = page.getByRole("region", { name: "Research", exact: true });
          await stage.locator(id(fragment)).waitFor();
          await stage.getByRole("list", { name: "Choices" }).getByText(`${active} publication route`, { exact: true }).waitFor();
          expect(await stage.getByRole("button", { name: /^Q1 How should we publish the notes/ }).getAttribute("aria-expanded")).toBe("true");
          expect(await stage.getByRole("list", { name: "Choices" }).getByText(`${other} publication route`, { exact: true }).isVisible()).toBe(false);
          expect(new URL(page.url()).hash).toBe(`#${fragment}`);
        } finally { await page.context().close(); }
      }
    } finally { await f.close(); }
  });

  test(`An expanded blocker keeps its labels aligned and names the reporting agent in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Publish the release notes"]);
      f.cli(["submit"], [{
        kind: "task", ref: "release", title: "Publish release notes",
      }, {
        kind: "blocker", ref: "approval", text: "confirm the release window", tasks: ["release"],
      }]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      await page.goto(opened.live.url);
      const needs = page.getByRole("region", { name: "Needs you · 1" });
      await needs.getByRole("button", { name: /^Publish release notes.*blocked/ }).click();
      const waiting = needs.getByText("Waiting for", { exact: true });
      const action = needs.getByText("confirm the release window", { exact: true });
      expect(Math.abs((await action.boundingBox())!.x - (await waiting.boundingBox())!.x - 112)).toBeLessThanOrEqual(2);
      const task = needs.getByRole("link", { name: "Publish release notes", exact: true });
      expect(Math.abs((await task.boundingBox())!.x - (await action.boundingBox())!.x)).toBeLessThanOrEqual(2);
      expect(await needs.getByText("By the agent,", { exact: false }).first().isVisible()).toBe(true);
    } finally { await f.close(); }
  });

  test(`Scalar labels follow their bars and tabular values share the heading unit in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Publish the release notes"]);
      const result = f.cli(["submit"], [{
        kind: "result", shape: "metrics", title: "Test run metrics", ref: "metrics", workload: "Three test runs", outcome: "Serial is slower.",
        series: [{ ref: "parallel", label: "Parallel", baseline: true }, { ref: "serial", label: "Serial" }],
        measurements: [{ ref: "wall", name: "Wall time, seconds", unit: "s", values: [{ series: "parallel", value: 42 }, { series: "serial", value: 70 }] }],
      }]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      await page.goto(`${opened.live.url}#${result.refs.metrics}`);
      const title = page.getByRole("heading", { name: "Wall time, seconds", exact: true });
      expect(await title.isVisible()).toBe(true);
      const sample = page.getByRole("row", { name: /^Serial/ });
      expect(await sample.getByRole("cell", { name: "70", exact: true }).isVisible()).toBe(true);
      expect(await sample.getByRole("cell", { name: "+28 (+67%)", exact: true }).isVisible()).toBe(true);
      const early = page.getByText("42 s", { exact: true });
      const later = page.getByText("70 s", { exact: true });
      const separation = (await later.boundingBox())!.x - (await early.boundingBox())!.x;
      expect(Math.abs(separation - 120)).toBeLessThanOrEqual(2);
    } finally { await f.close(); }
  });

  test(`Status table headers and visible filter share the frame layout in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Publish the release notes"]);
      const asked = f.cli(["submit"], [{ kind: "round", now: "Three ways are ready to compare.", questions: [question("draft")] }]);
      const result = f.cli(["submit"], [{
        kind: "result", shape: "table", ref: "table", title: "Ways to publish", columns: ["Way", { label: "Status", type: "status" }, "Token scope"],
        rows: [{ ref: "cli", cells: ["Official CLI", "works", "read or read-write"] }, { cells: ["rclone", "works", "full account"] }, { cells: ["WebDAV", "blocked", "not reported"] }],
      }]);
      f.cli(["submit"], [{ kind: "answer", question: asked.refs.draft, response: { status: "answered", picks: ["A"] } }]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      await page.goto(`${opened.live.url}#${result.refs.table}`);
      const table = page.getByRole("table", { name: "Ways to publish" });
      await page.getByRole("button", { name: "Filters" }).click();
      const first = table.getByRole("button", { name: "Sort by Way" });
      await first.click();
      const left = (await first.boundingBox())!.x;
      for (const [column, offset] of [["Status", 220], ["Token scope", 380]] as const) {
        const header = table.getByRole("button", { name: `Sort by ${column}` });
        expect(Math.abs((await header.boundingBox())!.x - left - offset)).toBeLessThanOrEqual(2);
      }
      expect(await page.getByRole("combobox", { name: "Filter Status" }).textContent()).toBe("Status: all values");
    } finally { await f.close(); }
  });

  test(`Only answers show their record times in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Publish the release notes"]);
      const asked = f.cli(["submit"], [{ kind: "round", now: "The draft is ready.", questions: [question("draft")] }]);
      f.cli(["submit"], [{ kind: "round", now: "The final version is ready.", questions: [question("final")] }]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      await page.goto(`${opened.live.url}#${asked.refs.draft}`);
      f.cli(["submit"], [{ kind: "answer", question: asked.refs.draft, response: { status: "answered", picks: ["A"] } }]);
      const outcome = page.getByRole("region", { name: "Current outcome" }).filter({ hasText: "You: draft publication route" });
      await outcome.getByText("just now", { exact: true }).waitFor({ timeout: 4000 });
      await page.getByRole("button", { name: /^Later in this Stage/ }).click();
      const later = page.getByRole("button", { name: /Q2 How should we publish the notes\?/ });
      expect(await later.innerText()).toContain("waiting");
      expect(await later.innerText()).not.toContain("just now");
      const laterTitle = page.getByRole("button", { name: /^Later in this Stage/ }).getByText("Later in this Stage", { exact: true });
      expect(Number(await laterTitle.evaluate(el => getComputedStyle(el).fontWeight))).toBeGreaterThan(400);
    } finally { await f.close(); }
  });

  test(`Timeline names each date and offset only when it changes in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Publish the release notes"]);
      const times = ["2026-11-23T06:10:00Z", "2026-11-23T06:12:00Z", "2026-11-23T06:14:00+02:00", "2026-11-24T06:16:00+02:00"];
      const result = f.cli(["submit"], [{
        kind: "result", shape: "timeline", ref: "timeline", title: "Publication timeline",
        entries: times.map((time, index) => ({ title: `Check ${index + 1}`, time, outcome: "noted" })),
      }]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      await page.goto(`${opened.live.url}#${result.refs.timeline}`);
      const timeline = page.getByRole("region", { name: "Publication timeline" });
      expect(await timeline.getByRole("button", { name: /Check 1 · 23 Nov 06:10(?! UTC)/ }).isVisible()).toBe(true);
      expect(await timeline.getByRole("button", { name: /Check 2 · 06:12/ }).isVisible()).toBe(true);
      expect(await timeline.getByRole("button", { name: /Check 3 · 23 Nov 06:14 \+02:00/ }).isVisible()).toBe(true);
      expect(await timeline.getByRole("button", { name: /Check 4 · 24 Nov 06:16 \+02:00/ }).isVisible()).toBe(true);
    } finally { await f.close(); }
  });

  test(`Revision comparison puts removed and added lines under the section in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const flow = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Publish the release notes"]);
      const first = f.cli(["submit"], [{ ...doc("Publish the older draft."), ref: "doc" }]);
      f.cli(["submit"], [{ ...doc("Publish the approved copy."), revises: first.refs.doc }]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      page.setDefaultTimeout(4000);
      await page.goto(`${flow.live.url}#${first.refs.doc}`);
      const comparison = page.getByRole("region", { name: "Changes to Release notes" });
      await comparison.getByRole("button", { name: "Compare revisions · 2", exact: true }).click();
      const heading = comparison.getByText("Delivery", { exact: true });
      await heading.waitFor();
      const edit = comparison.getByRole("listitem").filter({ has: page.getByText("Delivery", { exact: true }) });
      const lines = (await edit.locator("p").allInnerTexts()).map(line => line.replace(/\s+/g, " ").trim());
      expect(lines).toEqual(["Delivery", "− Publish the older draft.", "+ Publish the approved copy."]);
      const select = comparison.getByRole("combobox", { name: "Earlier snapshot" });
      expect(await select.evaluate(el => getComputedStyle(el).fontSize)).toBe("14px");
      const note = comparison.getByText(/^Only changed parts/);
      const open = comparison.getByRole("link", { name: /^Open revision 1/ });
      const secondaryInk = await token(page, "--color-subtext1");
      expect(await open.evaluate(el => getComputedStyle(el).color)).toBe(secondaryInk);
      const selectBox = (await select.boundingBox())!;
      const paint = await select.evaluate(el => getComputedStyle(el).borderTopColor);
      expect(paint).toBe(await token(page, "--color-surface1"));
      expect((await note.boundingBox())!.y - selectBox.y - selectBox.height).toBeLessThanOrEqual(4);
      const sign = edit.getByText("−", { exact: true });
      expect(Math.round((await sign.boundingBox())!.x - (await heading.boundingBox())!.x)).toBe(112);
      await comparison.getByRole("link", { name: "Open revision 1 →" }).click();
      await page.locator(id(`${first.refs.doc}-r1-s1`)).click();
      await page.locator(id(`${first.refs.doc}-r1`)).getByText("Publish the older draft.", { exact: true }).waitFor();
    } finally { await f.close(); }
  });

  test(`Result entry rows keep the tag column and the frame's spacing in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Publish the release notes"]);
      const { refs } = f.cli(["submit"], [
        { kind: "result", shape: "ledger", ref: "ledger", title: "What is proven", entries: [
          { claim: "A read-only token cannot upload", status: "confirmed", evidence: "Upload refused.", missing_proof: "None.", consequence: "Build can use it." },
          { claim: "A read-only token cannot delete", status: "unproven", evidence: "Nothing observed.", missing_proof: "No delete was tried.", consequence: "Leave unproven." },
        ] },
        { kind: "result", shape: "timeline", ref: "timeline", title: "Upload test", entries: [
          { title: "Upload with the read-only token", outcome: "failed", time: "2026-11-26T06:12:00Z", detail: "The tool refused.", evidence: "pikpak upload exited 1" },
          { title: "Upload with the read-write token", outcome: "succeeded", time: "2026-11-26T06:14:00Z" },
        ] },
        { kind: "result", shape: "code", ref: "code", title: "Where the queue is built", entries: [{ file: "reader/queue.ts", line: 12, language: "TypeScript", code: "export function queue() {\n}", note: "The queue is built from the Flow." }] },
      ]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      page.setDefaultTimeout(4000);
      const open = async (row: ReturnType<typeof page.getByRole>) => { if (await row.getAttribute("aria-expanded") !== "true") await row.click(); };
      const bottom = async (target: ReturnType<typeof page.getByText>) => { const box = (await target.boundingBox())!; return box.y + box.height; };
      await page.goto(`${opened.live.url}#${refs.ledger}`);
      const ledger = page.locator(id(refs.ledger!));
      const first = ledger.getByRole("button", { name: /^L1 A read-only token cannot upload/ });
      const tagged = await first.evaluate(button => {
        const tag = [...button.querySelectorAll("span")].find(span => span.textContent === "L1");
        if (!tag?.nextSibling) return "no separate tag";
        const range = document.createRange();
        range.setStart(tag.nextSibling, 1);
        range.setEnd(tag.nextSibling, 2);
        const style = getComputedStyle(tag);
        return [style.fontSize, style.fontWeight, Math.round(range.getBoundingClientRect().left - tag.getBoundingClientRect().left)];
      });
      expect(tagged).toEqual(["12px", "400", expect.any(Number)]);
      expect(Math.abs(Number(tagged[2]) - 28)).toBeLessThanOrEqual(2);
      await open(first);
      const second = ledger.getByRole("button", { name: /^L2 A read-only token cannot delete/ });
      expect(Math.round((await second.boundingBox())!.y - await bottom(ledger.getByText("Build can use it.", { exact: true })))).toBe(8);
      await page.goto(`${opened.live.url}#${refs.timeline}`);
      const timeline = page.locator(id(refs.timeline!));
      await open(timeline.getByRole("button", { name: /Upload with the read-only token/ }));
      const evidence = timeline.getByText("Evidence", { exact: true });
      expect(Math.round((await evidence.boundingBox())!.y - await bottom(timeline.getByText("The tool refused.", { exact: true })))).toBe(4);
      expect(Math.round((await timeline.getByRole("button", { name: /Upload with the read-write token/ }).boundingBox())!.y - await bottom(evidence))).toBe(8);
      await page.goto(`${opened.live.url}#${refs.code}`);
      const code = page.locator(id(refs.code!));
      const header = code.getByText("reader/queue.ts", { exact: true }).locator("xpath=..");
      const note = code.getByText("The queue is built from the Flow.", { exact: true });
      expect(await header.locator("pre").innerText()).toContain("export function queue()");
      expect(Math.round((await note.boundingBox())!.y - await bottom(header))).toBe(10);
    } finally { await f.close(); }
  });

  test(`Document sections, tables and Metrics keep the frame's spacing and type in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Publish the release notes"]);
      const { refs } = f.cli(["submit"], [
        { kind: "result", shape: "document", ref: "doc", title: "Release notes", sources: ["Release guide"], sections: [
          { heading: "What changes", blocks: [{ prose: "New work uses the guide." }, { list: ["The recipe names the guide.", "A skill reads designs."] }] },
          { heading: "Steps", blocks: [{ prose: "Agree, then build." }] },
        ] },
        { kind: "result", shape: "table", ref: "table", title: "Ways to publish", columns: ["Way", { label: "Status", type: "status" }],
          rows: [{ cells: ["Official CLI", "works"] }, { cells: ["rclone", "blocked"] }] },
        { kind: "result", shape: "metrics", ref: "metrics", title: "Test run metrics", workload: "Three test runs", outcome: "Serial is slower.",
          series: [{ ref: "parallel", label: "Parallel", baseline: true }, { ref: "serial", label: "Serial" }],
          measurements: [{ ref: "wall", name: "Wall time, seconds", unit: "s", better: "lower", values: [{ series: "parallel", value: 42 }, { series: "serial", value: 70 }] }] },
        { kind: "result", ref: "comparison", shape: "comparison", title: "Two ways to publish", alternatives: [{ ref: "keep", name: "Keep" }, { ref: "drop", name: "Drop" }], criteria: [{ ref: "durability", name: "Durability" }], assessments: [{ alternative: "keep", criterion: "durability", finding: "Survives reconnect." }], verdict: { outcome: "chosen", alternative: "keep", reason: "Readers keep their work." } },
        { kind: "result", ref: "diff", shape: "code", title: "The changed line", entries: [{ ref: "change", file: "answers.ts", language: "ts", diff: "--- a/answers.ts\n+++ b/answers.ts\n@@ -1 +1 @@\n-const saved = false;\n+const saved = true;\n" }] },
      ]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      page.setDefaultTimeout(4000);
      const bottom = async (target: ReturnType<typeof page.getByText>) => { const box = (await target.boundingBox())!; return box.y + box.height; };
      await page.goto(`${opened.live.url}#${refs.doc}`);
      const doc = page.locator(id(refs.doc!));
      const sources = doc.getByRole("button", { name: "Sources · 1", exact: true });
      expect(Math.round((await sources.boundingBox())!.y - await bottom(doc.getByRole("button", { name: "Steps", exact: true })))).toBe(8);
      const section = doc.getByRole("button", { name: "What changes", exact: true });
      expect(await section.getAttribute("aria-expanded")).toBe("false");
      const closedInk = await section.evaluate(el => getComputedStyle(el).color);
      if (await section.getAttribute("aria-expanded") !== "true") await section.click();
      await page.mouse.move(0, 0);
      const ink = (target: ReturnType<typeof page.getByText>) => target.evaluate(el => getComputedStyle(el).color);
      expect(await ink(section)).toBe(await ink(doc.getByText("New work uses the guide.", { exact: true })));
      expect(closedInk).toBe(await ink(doc.getByRole("heading", { name: "Release notes" })));
      expect(Math.round((await section.boundingBox())!.y - await bottom(doc.getByRole("heading", { name: "Release notes" })))).toBe(12);
      const list = doc.getByText("A skill reads designs.", { exact: true });
      expect(Math.round((await list.boundingBox())!.y - await bottom(doc.getByText("The recipe names the guide.", { exact: true })))).toBe(0);
      expect(Math.round((await doc.getByText("The recipe names the guide.", { exact: true }).boundingBox())!.y - await bottom(doc.getByText("New work uses the guide.", { exact: true })))).toBe(4);
      expect(Math.round((await doc.getByRole("button", { name: "Steps", exact: true }).boundingBox())!.y - await bottom(list))).toBe(8);
      await page.goto(`${opened.live.url}#${refs.table}`);
      const table = page.getByRole("table", { name: "Ways to publish" });
      await page.getByRole("button", { name: "Filters" }).click();
      const search = page.getByRole("textbox", { name: "Filter rows" });
      expect(Math.round((await search.boundingBox())!.y - await bottom(page.getByRole("button", { name: "Filters" })))).toBe(4);
      const rows = table.getByRole("row");
      expect(Math.round((await table.boundingBox())!.y - await bottom(search))).toBe(12);
      expect(Math.abs((await rows.nth(0).boundingBox())!.height - 24)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((await rows.nth(1).boundingBox())!.height - 28)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((await rows.nth(2).boundingBox())!.height - 28)).toBeLessThanOrEqual(0.5);
      expect(await table.getByRole("columnheader").first().evaluate(el => getComputedStyle(el).fontWeight)).toBe("400");
      await page.goto(`${opened.live.url}#${refs.metrics}`);
      const heading = page.getByRole("heading", { name: /^Wall time, seconds/ });
      expect(await heading.evaluate(el => [getComputedStyle(el).fontWeight, getComputedStyle(el).fontFamily.startsWith('"IosevkaTerm Nerd Font Mono"'), Math.round(el.getBoundingClientRect().height)])).toEqual(["600", true, 20]);
      const metrics = page.locator(id(refs.metrics!));
      const outcome = metrics.getByText("Serial is slower.", { exact: true });
      expect((await heading.boundingBox())!.y).toBeGreaterThan(await bottom(outcome));
      const bars = metrics.getByText("Parallel (baseline)", { exact: true }).first();
      expect(Math.round((await bars.boundingBox())!.y - await bottom(heading))).toBe(4);
      const series = metrics.getByRole("columnheader", { name: "Series" });
      expect(await series.evaluate(el => getComputedStyle(el).fontWeight)).toBe("400");
      expect(Math.abs((await series.boundingBox())!.height - 24)).toBeLessThanOrEqual(0.5);
      await page.goto(`${opened.live.url}#${refs.comparison}`);
      const comparison = page.locator(id(refs.comparison!));
      expect(Math.round((await comparison.getByRole("table").boundingBox())!.y - await bottom(comparison.getByText("Verdict", { exact: true })))).toBe(12);
      await page.goto(`${opened.live.url}#${refs.diff}`);
      const panel = page.locator(id(refs.diff!)).locator("pre");
      const signs = panel.getByText(/^[+-]$/, { exact: true });
      expect(await signs.allTextContents()).toEqual(["-", "+"]);
      const panelX = (await panel.boundingBox())!.x;
      for (const sign of await signs.all()) {
        expect(Math.round((await sign.boundingBox())!.x - panelX)).toBe(10);
        expect(Math.abs(await sign.evaluate(el => {
          const walker = document.createTreeWalker(el.parentElement!, NodeFilter.SHOW_TEXT);
          let body = walker.nextNode();
          while (body && el.contains(body)) body = walker.nextNode();
          const range = document.createRange();
          range.setStart(body!, 0);
          range.setEnd(body!, 1);
          return Math.round(range.getBoundingClientRect().left - el.getBoundingClientRect().right);
        }) - 7)).toBeLessThanOrEqual(2);
      }
      expect(await panel.locator("code").allTextContents()).toEqual(["const saved = false;", "const saved = true;"]);
      expect(await panel.locator("[data-old], [data-new]").evaluateAll(lines => lines.map(line => [line.getAttribute("data-old"), line.getAttribute("data-new")]))).toEqual([["1", null], [null, "1"]]);
      expect(await panel.locator(`[id="${refs.diff}-e1-R1"]`).innerText()).toContain("const saved = true;");
    } finally { await f.close(); }
  });

  test(`Quiz and Demo keep the frame's leads, labels and controls in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Publish the release notes"]);
      const { refs } = f.cli(["submit"], [
        { kind: "result", shape: "quiz", ref: "quiz", title: "Check the release", questions: [
          { ref: "who", prompt: "1. Who reads the live design?", choices: [{ ref: "one", label: "One skill" }, { ref: "every", label: "Every step" }], answer: { choice: "one" }, explanation: "The other steps use the copy." },
          { ref: "how", prompt: "2. How many tokens does the upload use?", answer: { number: 1 }, explanation: "One token." },
        ] },
        { kind: "result", shape: "prototype", ref: "demo", title: "Try it: how a row folds", demo: {
          values: [{ name: "content", label: "Has content", initial: true }],
          states: [{ name: "folded", label: "Folded", description: "The row shows one line." }, { name: "open", label: "Open" }], start: "folded",
          actions: [{ name: "unfold", label: "Unfold", transitions: [{ from: ["folded"], when: { value: "content", eq: true }, to: "open" }] }],
        } },
      ]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      page.setDefaultTimeout(4000);
      const bottom = async (target: ReturnType<typeof page.getByText>) => { const box = (await target.boundingBox())!; return box.y + box.height; };
      await page.goto(`${opened.live.url}#${refs.quiz}`);
      const quiz = page.locator(id(refs.quiz!));
      await quiz.getByText(/ · lesson in progress$/).waitFor();
      const lead = quiz.getByText(/^Practice only\./);
      expect(Math.round((await lead.boundingBox())!.y - await bottom(quiz.getByRole("heading", { name: "Check the release" })))).toBe(4);
      expect(await quiz.getByText("1. Who reads the live design?", { exact: true }).evaluate(el => getComputedStyle(el).fontWeight)).toBe("400");
      expect((await quiz.locator("label").filter({ hasText: "One skill" }).boundingBox())!.height).toBe(24);
      const numeric = quiz.locator('form[data-question="how"]');
      await numeric.getByRole("textbox").fill("two");
      await numeric.getByRole("button", { name: /^Check answer/ }).click();
      await numeric.getByText("enter a number, such as 5 or 2.5", { exact: true }).waitFor();
      await page.goto(`${opened.live.url}#${refs.demo}`);
      const demo = page.locator(id(refs.demo!));
      const demoLead = demo.getByText(/^Runs in this browser only\./);
      expect(Math.round((await demoLead.boundingBox())!.y - await bottom(demo.getByRole("heading", { name: "Try it: how a row folds" })))).toBe(4);
      const label = demo.getByText("Has content", { exact: true });
      expect(Math.round((await demo.getByText("yes", { exact: true }).boundingBox())!.x - (await label.boundingBox())!.x)).toBe(112);
    } finally { await f.close(); }
  });

  test(`Overview blocker, host notice and Topics align with the frame in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "research", "--title", "Publish the release notes"]);
      f.cli(["submit"], [{ kind: "task", ref: "release", title: "Publish release notes" }, { kind: "blocker", ref: "approval", text: "confirm the release window", tasks: ["release"] }]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      page.setDefaultTimeout(4000);
      await page.goto(opened.live.url);
      await page.getByRole("region", { name: "Needs you · 1" }).getByRole("button", { name: /blocked/ }).waitFor();
      await page.route(new URL("versions", opened.live.url).href, route => route.abort());
      const notice = page.getByRole("status").filter({ hasText: "The page server stopped." });
      await notice.waitFor({ timeout: 8000 });
      const goal = page.getByLabel("Catch-up").getByText(/^Goal:/);
      expect(Math.round((await notice.locator('[aria-hidden="true"]').first().boundingBox())!.x - (await goal.boundingBox())!.x)).toBe(0);
      await page.unroute(new URL("versions", opened.live.url).href);
      f.cli(["submit"], [{ kind: "topic", ref: "notes", title: "Release checklist", summary: "Check before release.", body: "Check the publish window first.", sources: ["Local release notes"] }]);
      await page.goto(`${opened.live.url}#topics`);
      const topics = page.getByRole("region", { name: "Topic notes" });
      const notes = topics.getByRole("heading", { name: "Release checklist" });
      await notes.waitFor();
      const crumb = page.getByRole("navigation", { name: "Flow navigation" }).getByRole("link");
      expect(Math.round((await notes.boundingBox())!.x - (await crumb.boundingBox())!.x)).toBe(16);
    } finally { await f.close(); }
  });

  test(`Provenance links, question references, downloads and agent-decision origins use the frame's ink in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      writeFileSync(join(f.root, "evidence.txt"), "Captured capacity evidence\n");
      const opened = f.cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "grill-me", "--title", "Publish the release notes"]);
      const { refs } = f.cli(["submit"], [
        { kind: "topic", ref: "notes", title: "Release checklist", summary: "Check before release.", body: "Check the publish window first.", sources: ["Local release notes"] },
        { kind: "attachment", ref: "capture", type: "file", path: "evidence.txt", caption: "Capacity evidence", origin: "Owned fixture" },
        { kind: "result", ref: "doc", shape: "document", title: "Release notes", attachments: ["capture"], sections: [{ heading: "Delivery", blocks: [{ prose: "Publish the approved copy." }] }] },
        { kind: "assumed", ref: "pick", decision: "Keep the same route", pick: "Use the existing route.", why: "The route already works." },
        { kind: "round", now: "The draft is ready.", questions: [
          { ...question("draft"), topics: ["notes"], results: ["doc"], today: [{ text: "The guide names the agent step.", source: "UI SDK guide, the agent step · SKILL.md, lines 33 to 35" }] },
          { ...question("window"), title: "When should the notes go out?", options: [{ label: "After review", does: "Waits for the review.", gains: ["Checked notes"], costs: ["A day of delay"] }], results: ["doc"] },
        ] },
      ]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      page.setDefaultTimeout(4000);
      const ink = (target: ReturnType<typeof page.getByText>) => target.evaluate(el => getComputedStyle(el).color);
      await page.goto(`${opened.live.url}#${refs.doc}`);
      const asked = page.locator(id(refs.doc!)).locator(":scope > header").getByText("Asked in", { exact: true }).locator("..");
      const links = asked.getByRole("link");
      await links.first().waitFor();
      await page.mouse.move(0, 0);
      expect(await links.allTextContents()).toEqual(["Q1 →", "Q2 →"]);
      const [secondary, meta, overlay] = [await token(page, "--color-subtext1"), await token(page, "--color-subtext0"), await token(page, "--color-overlay0")];
      expect(new Set([secondary, meta, overlay]).size).toBe(3);
      const seen: Record<string, unknown> = {
        askedLabel: await ink(asked.getByText("Asked in", { exact: true })),
        askedLinks: await links.evaluateAll(els => els.map(el => getComputedStyle(el).color)),
        askedSeparator: await ink(asked.getByText("·", { exact: true })),
      };
      const download = page.locator(id(refs.doc!)).getByRole("link", { name: /Download/ });
      seen.download = await ink(download);
      seen.downloadSeparator = await ink(download.getByText("·", { exact: true }));
      await page.goto(`${opened.live.url}#${refs.notes}`);
      const topicLink = page.locator(id(refs.notes!)).getByRole("link", { name: "Q1", exact: true });
      await topicLink.waitFor();
      seen.topicLink = await ink(topicLink);
      await page.goto(`${opened.live.url}#${refs.draft}`);
      const draft = page.locator(id(refs.draft!));
      expect(await draft.getByText("The guide names the agent step.").isVisible()).toBe(true);
      expect(await draft.getByText(/SKILL.md, lines 33 to 35/).count()).toBe(0);
      seen.topicReference = await ink(draft.getByRole("link", { name: /^Topic · Release checklist/ }));
      await page.goto(`${opened.live.url}#overview:decided`);
      await page.getByRole("button", { name: /^1 decision the agent made/ }).click();
      const decision = page.getByRole("link", { name: "Keep the same route", exact: true });
      await decision.waitFor();
      seen.decision = await ink(decision);
      seen.decisionOrigin = await ink(decision.locator("..").getByText("Grill me", { exact: true }));
      expect(seen).toEqual({
        askedLabel: meta, askedLinks: [secondary, secondary], askedSeparator: overlay, download: secondary, downloadSeparator: overlay,
        topicLink: await token(page, "--color-blue"), topicReference: await token(page, "--color-blue"), decision: secondary, decisionOrigin: meta,
      });
    } finally { await f.close(); }
  });
}
