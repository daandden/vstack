import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";
import { setReaderTheme } from "./support/reader-layout.ts";
import { change } from "./support/flow-page-fixture.ts";

async function reader(run: (page: Page, url: string, send: (...items: object[]) => any) => Promise<void>) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-tables-")));
  const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = String(socket.port);
  socket.stop(true);
  const cli = (args: string[], items?: object[]) => {
    const p = Bun.spawnSync([process.execPath, join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts"), ...args, "--home", join(root, "home"), "--session", "test", "--agent", "author"], {
      cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: port },
      stdin: items ? Buffer.from(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (p.exitCode) throw Error(p.stderr.toString());
    return JSON.parse(p.stdout.toString());
  };
  const browser = await chromium.launch();
  try {
    const opened = cli(["open", "--status", "Checking the changes.", "--goal", "Ship the release.", "--skill", "implement", "--title", "Release"]);
    if (!opened.live.url) throw Error(JSON.stringify(opened.live));
    const page = await browser.newPage({ viewport: { width: 880, height: 800 } });
    page.setDefaultTimeout(5000);
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => { if (r.method() !== "GET") errors.push(r.url()); });
    await run(page, opened.live.url, (...items) => cli(["submit"], items));
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
}

test("tables keep published order, links and labels without controls, even for long values and empty rows", () => reader(async (page, url, send) => {
  const long = "worker-startup-trace.json".repeat(6);
  const { refs } = send(
    { kind: "result", ref: "times", shape: "table", label: "Timings", title: "Build times", columns: ["Job", { label: "Latency", type: "number" }, { label: "State", type: "status" }],
      rows: [{ cells: ["Zebra", "10", "Failed"] }, { ref: "nine", cells: ["Alpha", "9", "Passed"] }, { cells: [long, "-2.5", "Not failed"] }] },
    { kind: "result", ref: "legacy", shape: "table", title: "Untyped", columns: ["Notes"], rows: [{ ref: "empty", cells: [""] }] },
  );
  const row = refs["times/nine"].replace("/", "-");
  const empty = refs["legacy/empty"].replace("/", "-");
  const doc = send({ kind: "result", shape: "document", title: "Row links", ref: "doc", sections: [{ heading: "References", blocks: [{ prose: `[Find Alpha](#${row}). [Find empty](#${empty}).` }] }] });
  await page.goto(`${url}#${doc.refs.doc}`);
  await page.getByRole("link", { name: "Find Alpha" }).click();
  await page.locator(`#${row}`).waitFor();
  expect(new URL(page.url()).hash).toBe(`#${row}`);
  const region = page.getByRole("region", { name: "Build times" });
  expect(await region.locator("button, input, select, [aria-sort]").count()).toBe(0);
  const table = region.getByRole("table");
  const rows = table.locator("tbody tr");
  expect(await rows.locator("td:first-child").allInnerTexts()).toEqual(["Zebra", "Alpha", long]);
  expect(await rows.nth(1).getByRole("cell", { name: "9" }).evaluate(el => getComputedStyle(el).textAlign)).toBe("end");
  for (const theme of ["Light", "Dark"]) {
    await setReaderTheme(page, theme);
    const marks = await rows.locator(".state-dot").evaluateAll(dots => dots.map(dot => getComputedStyle(dot).backgroundColor));
    expect(marks).toHaveLength(2);
    expect(marks[0]).not.toBe(marks[1]);
    for (const width of [880, 400, 320]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      if (width <= 400) {
        expect(await rows.nth(1).innerText()).toMatch(/Alpha\s+Latency\s*9\s+State\s*Passed/);
        expect(await rows.nth(1).locator("td").nth(1).evaluate(el => getComputedStyle(el).fontSize)).toBe("14px");
      }
      if (process.env.FLOW_TABLE_EVIDENCE) {
        mkdirSync(process.env.FLOW_TABLE_EVIDENCE, { recursive: true });
        const name = join(process.env.FLOW_TABLE_EVIDENCE, `${theme}-${width}`);
        await table.screenshot({ path: `${name}.png` });
        writeFileSync(`${name}.aria.txt`, await table.ariaSnapshot());
      }
    }
  }
  await page.getByRole("link", { name: "Find empty" }).click();
  await page.locator(`#${empty}`).waitFor();
}));

const comparison = {
  kind: "result", shape: "comparison", ref: "plans", title: "Release plans", max_score: 5,
  alternatives: [{ ref: "a", name: "Careful" }, { ref: "b", name: "Fast" }],
  criteria: [{ ref: "time", name: "Time" }, { ref: "safety", name: "Safety" }],
  assessments: [
    { alternative: "a", criterion: "time", finding: "A manual check takes time.", score: 0 },
    { alternative: "b", criterion: "time", finding: "No wait.", score: 5 },
    { alternative: "a", criterion: "safety", finding: "Checks every file.", score: 4 },
    { alternative: "b", criterion: "safety", finding: "Checks the archive.", score: 4, evidence: "[Log](https://example.org/log)" },
  ],
  verdict: { outcome: "chosen", alternative: "a", reason: "A manual check matters." },
};

test("a verdict can choose the lower total, tie or stay open; shared scores count, gaps never do", () => reader(async (page, url, send) => {
  const { refs } = send({ ...comparison, method: "Two runs.", limits: "One host." });
  const response = await page.goto(`${url}#${refs.plans}`);
  expect(await response!.text()).toContain("4 of 10");
  const result = page.getByRole("region", { name: comparison.title, exact: true });
  const table = result.getByRole("table");
  await table.getByRole("columnheader", { name: "Careful · 4 of 10, chosen" }).waitFor();
  expect(await table.innerText()).toContain("Fast · 9 of 10");
  expect(await table.innerText()).not.toContain("Safety");
  expect(await result.innerText()).toMatch(/Safety.*Checks every file.*Checks the archive/);
  expect(await result.getByRole("link", { name: "Log" }).getAttribute("href")).toBe("https://example.org/log");
  expect(await result.innerText()).toContain("Two runs. One host.");
  await page.setViewportSize({ width: 400, height: 800 });
  expect(await result.innerText()).toContain("Careful, chosen, 4");
  expect(await table.innerText()).toMatch(/Careful\s*0 of 5 · A manual check takes time/);
  expect(await table.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  for (const outcome of ["tie", "inconclusive"]) {
    const assessments = outcome === "tie" ? comparison.assessments : comparison.assessments.slice(1);
    send({ ...comparison, revises: refs.plans, change: change(), assessments, verdict: { outcome, reason: "Only a local run." } });
    await result.getByText(outcome, { exact: true }).waitFor();
    const text = await table.innerText();
    expect(text).not.toContain("chosen");
    expect(await result.innerText()).not.toContain("Two runs.");
    if (outcome === "inconclusive") {
      expect(text).toContain("not assessed");
      expect(await result.innerText()).not.toContain("Out of 10");
    }
  }
}));

test("timeline details open by bridge and row links, keep their place on a live update and preserve clock reversals", () => reader(async (page, url, send) => {
  const { refs, revision } = send({ kind: "result", ref: "steps", shape: "timeline", title: "Checks", entries: [
    { title: "First check", time: "2026-11-10T10:00:00Z", outcome: "failed", detail: "Tests stopped." },
    { ref: "second", title: "Second check", time: "2026-11-10T09:45:00Z", outcome: "blocked", detail: "The agent retried.", evidence: "[Proof](https://example.org/report)" },
    ...Array.from({ length: 6 }, (_, i) => ({ title: `Upload ${i}`, ref: `upload-${i}`, outcome: "noted", detail: `Upload report ${i}` })),
  ] });
  await page.goto(`${url}#${refs.steps}`);
  await page.waitForFunction(() => "flowReaderAgent" in window);
  const result = page.getByRole("region", { name: "Checks", exact: true });
  expect(await result.innerText()).toMatch(/10:00\s*First check[\s\S]*09:45\s*Second check/);
  await actThroughReader(page, "09:45", "setOpen", true);
  await result.getByRole("link", { name: "Proof" }).waitFor();
  const row = result.getByRole("button", { name: /Second check/, expanded: true });
  await row.focus();
  const top = (await row.boundingBox())!.y;
  send({ kind: "revise", result: refs["steps/second"], change: change(), base: revision, set: { outcome: { state: "succeeded", text: "fixed on retry" } } });
  await result.getByRole("button", { name: /fixed on retry/, expanded: true }).waitFor();
  expect(await row.evaluate(el => document.activeElement === el)).toBe(true);
  expect((await row.boundingBox())!.y).toBe(top);
  expect(await result.innerText()).toContain("The agent retried.");
  await actThroughReader(page, "Show all 8 steps", "press");
  await result.getByRole("button", { name: /Upload 3/ }).waitFor();
  await actThroughReader(page, "Show fewer steps", "press");
  expect(await result.getByRole("button", { name: /Upload 3/ }).isVisible()).toBe(false);
  await page.goto(`${url}#${refs["steps/upload-3"].replace("/", "-")}`);
  await result.getByText("Upload report 3").waitFor();
  expect(await result.innerText()).toMatch(/Upload 0[\s\S]*Upload 5/);
}));
