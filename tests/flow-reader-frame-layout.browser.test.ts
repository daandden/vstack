import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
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
  ref, title: "How should we publish the notes?", description: `Read the ${ref} publication evidence.`,
  brief: decisionBrief(ref, again ? { again: "The earlier publication route needed more evidence." } : {}),
  ...(again ? { again } : {}), needs: [{ need: `Review the ${ref} evidence`, kind: "prose" }],
  options: [{ label: `${ref} publication route`, does: `Uses the ${ref} route.`, gains: ["Traceable notes"], costs: ["One review"] }],
});
const viewport = { width: 880, height: 1100 };
const id = (value: string) => `[id="${value}"]`;

for (const colorScheme of ["dark", "light"] as const) {
  test(`The question footer aligns its next action with the frame in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const flow = f.cli(["open", "--skill", "grill-me", "--title", "Publish the release notes"]);
      const asked = f.cli(["submit"], [{ kind: "round", now: "The draft is ready.", questions: [question("draft")] }]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      await page.goto(`${flow.live.url}#${asked.refs.draft}`);
      const next = page.getByText(/^· Then /).filter({ visible: true });
      await next.waitFor();
      expect(await next.evaluate(el => {
        const undo = el.previousElementSibling!.getBoundingClientRect();
        return Math.round(el.getBoundingClientRect().left - undo.right);
      })).toBe(12);
    } finally { await f.close(); }
  });

  test(`Changed rows disclose in Overview in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const flow = f.cli(["open", "--skill", "research", "--title", "Publish the release notes"]);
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
      const flow = f.cli(["open", "--skill", "implement", "--title", "Publish the release notes"]);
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
      const flow = f.cli(["open", "--skill", "research", "--title", "Publish the release notes"]);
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
      const flow = f.cli(["open", "--skill", "research", "--title", "Publish the release notes"]);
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
      const opened = f.cli(["open", "--skill", "research", "--title", "Publish the release notes"]);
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
      const opened = f.cli(["open", "--skill", "research", "--title", "Publish the release notes"]);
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
      const opened = f.cli(["open", "--skill", "research", "--title", "Publish the release notes"]);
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
      for (const [column, offset] of [["Status", 216], ["Token scope", 372]] as const) {
        const header = table.getByRole("button", { name: `Sort by ${column}` });
        expect(Math.abs((await header.boundingBox())!.x - left - offset)).toBeLessThanOrEqual(2);
      }
      expect(await page.getByRole("combobox", { name: "Filter Status" }).textContent()).toBe("Status: all values");
    } finally { await f.close(); }
  });

  test(`Answered and waiting questions keep their record times in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const opened = f.cli(["open", "--skill", "grill-me", "--title", "Publish the release notes"]);
      const asked = f.cli(["submit"], [{ kind: "round", now: "The draft is ready.", questions: [question("draft")] }]);
      f.cli(["submit"], [{ kind: "round", now: "The final version is ready.", questions: [question("final")] }]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      await page.goto(`${opened.live.url}#${asked.refs.draft}`);
      f.cli(["submit"], [{ kind: "answer", question: asked.refs.draft, response: { status: "answered", picks: ["A"] } }]);
      const outcome = page.getByRole("region", { name: "Current outcome" }).filter({ hasText: "You: draft publication route" });
      await outcome.getByText("just now", { exact: true }).waitFor({ timeout: 4000 });
      await page.getByRole("button", { name: /^Later in this Stage/ }).click();
      const later = page.getByRole("button", { name: /Q2 How should we publish the notes\?/ });
      expect(await later.innerText()).toContain("waiting just now");
      const laterTitle = page.getByRole("button", { name: /^Later in this Stage/ }).getByText("Later in this Stage", { exact: true });
      expect(Number(await laterTitle.evaluate(el => getComputedStyle(el).fontWeight))).toBeGreaterThan(400);
    } finally { await f.close(); }
  });

  test(`Timeline names each date and offset only when it changes in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const opened = f.cli(["open", "--skill", "research", "--title", "Publish the release notes"]);
      const times = ["2026-11-23T06:10:00Z", "2026-11-23T06:12:00Z", "2026-11-23T06:14:00+02:00", "2026-11-24T06:16:00+02:00"];
      const result = f.cli(["submit"], [{
        kind: "result", shape: "timeline", ref: "timeline", title: "Publication timeline",
        entries: times.map((time, index) => ({ title: `Check ${index + 1}`, time, outcome: "noted" })),
      }]);
      const page = await f.browser.newPage({ viewport, colorScheme });
      await page.goto(`${opened.live.url}#${result.refs.timeline}`);
      const timeline = page.getByRole("region", { name: "Publication timeline" });
      expect(await timeline.getByRole("button", { name: /Check 1 · 23 Nov 2026, 06:10 UTC/ }).isVisible()).toBe(true);
      expect(await timeline.getByRole("button", { name: /Check 2 · 06:12/ }).isVisible()).toBe(true);
      expect(await timeline.getByRole("button", { name: /Check 3 · 23 Nov 2026, 06:14 \+02:00/ }).isVisible()).toBe(true);
      expect(await timeline.getByRole("button", { name: /Check 4 · 24 Nov 2026, 06:16 \+02:00/ }).isVisible()).toBe(true);
    } finally { await f.close(); }
  });

  test(`Revision comparison puts removed and added lines under the section in ${colorScheme}`, async () => {
    const f = await fixture();
    try {
      const flow = f.cli(["open", "--skill", "research", "--title", "Publish the release notes"]);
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
      const ordinaryInk = await heading.evaluate(el => getComputedStyle(el.closest("main") ?? document.body).color);
      expect(await open.evaluate(el => getComputedStyle(el).color)).toBe(ordinaryInk);
      const selectBox = (await select.boundingBox())!;
      const paint = await select.evaluate(el => getComputedStyle(el).borderTopColor);
      const reference = await select.evaluate(el => {
        const sample = document.createElement("span");
        sample.style.color = "var(--color-surface1)";
        el.append(sample);
        const color = getComputedStyle(sample).color;
        sample.remove();
        return color;
      });
      expect(paint).toBe(reference);
      expect((await note.boundingBox())!.y - selectBox.y - selectBox.height).toBeLessThanOrEqual(4);
      const sign = edit.getByText("−", { exact: true });
      expect(Math.round((await sign.boundingBox())!.x - (await heading.boundingBox())!.x)).toBe(112);
      await comparison.getByRole("link", { name: "Open revision 1 →" }).click();
      await page.locator(id(`${first.refs.doc}-r1-s1`)).click();
      await page.locator(id(`${first.refs.doc}-r1`)).getByText("Publish the older draft.", { exact: true }).waitFor();
    } finally { await f.close(); }
  });
}
