import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { card, change, picked, question, round } from "./support/flow-page-fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";

test("a review keeps the verdict, live repairs, evidence and proof outcomes separate at 400 px", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-review-")));
  const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = String(socket.port);
  socket.stop(true);
  const cli = (args: string[], ...items: object[]) => {
    const child = Bun.spawnSync([process.execPath, join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts"), ...args, "--home", join(root, "home"), "--session", "review", "--agent", "author"], {
      cwd: root, env: { ...ENV, HOME: join(root, "default"), VSTACK_FLOW_PORT: port },
      stdin: items.length ? Buffer.from(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (child.exitCode) throw Error(child.stderr.toString());
    return JSON.parse(child.stdout.toString());
  };
  const browser = await chromium.launch();
  try {
    const opened = cli(["open", "--skill", "code-review", "--title", "Review", "--goal", "Save edits.", "--status", "The save can fail.", "--verdict", "Do not merge yet."]);
    const suggestion = { ...card("save"), location: "save.ts", axis: "standards", blocking: false };
    const review = { kind: "result", shape: "review", ref: "review", title: "Save can lose work",
      axes: [{ axis: "standards", status: "findings" }, { axis: "spec", status: "clean", reason: "Covered." }, { axis: "blast-radius", status: "skipped", reason: "No callers." }],
      entries: [{ ...suggestion, blocking: true, repair: "being-fixed", evidence: "[Reproduction](https://example.org/save)", diff: "@@ -1 +1 @@\n-old()\n+save()" },
        ...Array.from({ length: 5 }, (_, i) => ({ ...suggestion, ref: `optional-${i}`, title: `Optional test ${i}` }))],
      proofs: { title: "Other checks", entries: [{ tested: "Close without saving", outcome: "failed", failure: "A draft could disappear." }] },
    };
    const code = cli(["submit"], { kind: "result", shape: "code", ref: "code", title: "Cause of lost edits", entries: [
      { file: "save.ts", code: "save()\nclose()", line: 7, mark: 8 },
      { file: "test.ts", code: "save()" },
    ] });
    const saved = cli(["submit"], review);
    const page = await browser.newPage({ viewport: { width: 400, height: 800 } });
    page.setDefaultTimeout(5000);
    const response = await page.goto(`${opened.live.url}#${saved.refs.review}`);
    expect(await response!.text()).toContain("Show 3 more");
    await page.waitForFunction(() => "flowReaderAgent" in window);
    const status = page.getByRole("status").filter({ hasText: "Do not merge yet." });
    expect(await status.innerText()).toContain("The save can fail.");
    expect(await status.getAttribute("data-state")).toBe("failed");
    await actThroughReader(page, "Finding save", "setOpen", true);
    await actThroughReader(page, "Close without saving", "setOpen", true);
    await actThroughReader(page, "Show 3 more", "setOpen", true);
    const row = page.getByRole("button", { name: "Optional test 4", exact: true });
    await row.press("Enter");
    expect(await row.getAttribute("aria-expanded")).toBe("true");
    const top = (await row.boundingBox())!.y;
    cli(["submit"], { kind: "revise", result: saved.refs["review/save"], change: change(), base: saved.revision, set: { repair: "fixed" } });
    await page.getByRole("button", { name: /Finding save.*fixed/, expanded: true }).waitFor();
    expect(await row.evaluate(el => document.activeElement === el)).toBe(true);
    expect((await row.boundingBox())!.y).toBeCloseTo(top, 0);
    expect(await row.getAttribute("aria-expanded")).toBe("true");
    const proofs = { title: "Other checks", entries: [{ tested: "Close without saving", outcome: "passed", failure: "A draft could disappear." }] };
    cli(["submit"], { kind: "revise", result: saved.refs.review, change: change(), base: saved.revision + 1, set: { proofs } });
    await page.getByRole("button", { name: /Close without saving.*passed/ }).waitFor();
    await page.goto(`${opened.live.url}#${saved.refs.review}-changes-${saved.revision}`);
    const compared = page.getByRole("region", { name: "Changes to Save can lose work" });
    await compared.getByText(/^Only changed parts/).waitFor();
    expect(await compared.locator("del").allTextContents()).toContain("failed");
    expect(await compared.locator("ins").allTextContents()).toContain("passed");
    expect(await page.getByRole("link", { name: "Reproduction" }).getAttribute("href")).toBe("https://example.org/save");
    expect(await page.getByRole("button", { name: /Close without saving.*passed/, expanded: true }).isVisible()).toBe(true);
    expect(await page.getByText("A draft could disappear.").isVisible()).toBe(true);
    expect(await page.locator("main").innerText()).toMatch(/Fix: Fix it\.[\s\S]*-\s*old\(\)[\s\S]*\+\s*save\(\)/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
    const second = cli(["open", "--flow", opened.flow, "--skill", "code-review", "--status", "The edit is under review.", "--verdict", "Do not merge yet."]);
    const next = cli(["submit"], { ...review, entries: [suggestion], proofs: undefined });
    await page.locator(`#${next.refs.review}`).waitFor({ state: "attached" });
    await page.goto(`${second.live.url}#${next.refs.review}`);
    const first = page.getByRole("link", { name: "first review" });
    expect(await first.getAttribute("href")).toBe(`#${saved.refs.review}`);
    const asked = cli(["submit"], round(question("repair", { results: [next.refs["review/save"]] })));
    await page.getByRole("heading", { name: "Which repair?", exact: true }).waitFor();
    const waiting = page.getByRole("status").filter({ hasText: "You decide." });
    await waiting.waitFor();
    expect(await waiting.innerText()).toBe("You decide. The options are ready for the reader to compare.");
    await page.goto(`${second.live.url}#${next.refs["review/save"].replace("/", "-")}`);
    await page.getByRole("link", { name: /Q1/ }).first().waitFor();
    cli(["submit"], picked(asked.refs.repair, "A"));
    await status.filter({ hasText: "The edit is under review." }).waitFor();
    await first.click();
    await page.locator(`#${saved.refs.review}`).waitFor();
    await page.goto(`${opened.live.url}#${code.refs.code}`);
    const excerpt = page.locator(`#${code.refs.code}`);
    await excerpt.waitFor();
    expect(await excerpt.locator("mark").allTextContents()).toEqual(["close()"]);
    expect(await excerpt.getByText("test.ts", { exact: true }).isVisible()).toBe(true);
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
