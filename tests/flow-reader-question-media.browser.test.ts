import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { attachment, contribution, option, PNG, question, round } from "./support/flow-page-fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";

const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");

test("question pictures and selectable measurements reflow above choices, each preview stays with its option", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "question-media-")));
  const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = listener.port;
  listener.stop(true);
  function cli(args: string[], ...items: object[]) {
    const child = Bun.spawnSync([process.execPath, script, ...args, "--home", join(root, "home"), "--session", "media", "--agent", "reader"], {
      cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
      stdin: items.length ? Buffer.from(JSON.stringify(contribution(...items))) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (child.exitCode) throw Error(child.stderr.toString());
    return JSON.parse(child.stdout.toString());
  }
  const browser = await chromium.launch();
  try {
    const title = "One Flow page link in every session, also after an omp update";
    const flow = cli(["open", "--skill", "implement", "--title", title, "--goal", "Shorter prompts", "--status", "Comparing prompts."]);
    writeFileSync(join(root, "prompt.png"), PNG);
    const preview = "Keep <Enter>\nUse this link\n\nEsc to cancel";
    const pictures = ["Before", "After"].map(caption => attachment(caption.toLowerCase(), "image", { caption, path: "prompt.png", description: `${caption} the edit.` }));
    const sent = cli(["submit"], ...pictures, round(question("prompt", {
      needs: ["before-after", "comparison-table", "option-preview"].map(kind => ({ kind, need: `Compare ${kind}.` })),
      figures: pictures.map(p => ({ attachment: p.ref, kind: "before-after" })),
      table: { columns: ["Group", "Time", "Speedup"], rows: [{ cells: ["First run", "23 ms", "10%"] }, { cells: ["Second run", "20 ms", "15%"] }] },
      options: [option("Short", { recommended: "Saves time.", preview: { kind: "option-preview", text: preview } }), option("Keep", { preview: { kind: "option-preview", attachment: "before" } })],
    })));
    const url = `${flow.live.url}#${sent.refs.prompt}`;
    const page = await browser.newPage({ viewport: { width: 880, height: 1200 } });
    const server = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 880, height: 1200 } });
    await server.goto(url);
    const measured = server.locator("table", { hasText: "Speedup" });
    expect(await measured.locator("thead").getByRole("columnheader", { includeHidden: true }).allTextContents()).toEqual(["Group", "Time", "Speedup"]);
    expect(await measured.locator("tbody").getByRole("row", { includeHidden: true }).evaluateAll(rows => rows.map(row => [...(row as HTMLTableRowElement).cells].map(cell => cell.lastChild!.textContent)))).toEqual([["First run", "23 ms", "10%"], ["Second run", "20 ms", "15%"]]);
    await server.close();
    await page.goto(url);
    await page.waitForFunction(() => "flowReaderAgent" in window);
    const choices = page.getByRole("list", { name: "Choices" });
    const before = page.getByRole("img", { name: "Before", exact: true }).first();
    const after = page.getByRole("img", { name: "After", exact: true });
    const table = page.getByRole("table");
    const caption = table.locator("caption");
    expect(await caption.isVisible()).toBe(false);
    const time = table.getByText("23 ms", { exact: true });
    expect(await time.evaluate(el => getComputedStyle(el).userSelect)).not.toBe("none");
    expect((await before.boundingBox())!.y).toBe((await after.boundingBox())!.y);
    expect((await before.boundingBox())!.x).toBeLessThan((await after.boundingBox())!.x);
    expect((await after.boundingBox())!.y).toBeLessThan((await table.boundingBox())!.y);
    expect((await table.boundingBox())!.y).toBeLessThan((await choices.boundingBox())!.y);
    expect(await choices.getByRole("listitem").first().locator("pre").textContent()).toBe(preview);
    expect(await choices.getByRole("listitem").last().getByRole("img", { name: "Before" }).isVisible()).toBe(true);
    expect(await page.getByText(/^Enlarge/).count()).toBe(0);
    await page.setViewportSize({ width: 400, height: 1200 });
    expect((await before.boundingBox())!.y).toBeLessThan((await after.boundingBox())!.y);
    expect((await before.boundingBox())!.x).toBe((await after.boundingBox())!.x);
    expect(await caption.isVisible()).toBe(true);
    expect(await caption.innerText()).toBe("Group");
    for (const row of ["First run", "Second run"]) {
      const block = table.getByRole("row").filter({ hasText: row });
      expect(await block.getByText("Time", { exact: true }).isVisible()).toBe(true);
      expect(await block.getByText("Speedup", { exact: true }).isVisible()).toBe(true);
    }
    expect(await time.evaluate(el => getComputedStyle(el).fontSize)).toBe("14px");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
    await after.click();
    const dialog = page.getByRole("dialog", { name: "After" });
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await actThroughReader(page, "Enlarge figure: After", "setOpen", true);
    await dialog.getByText("After the edit.").waitFor();
    await actThroughReader(page, "After", "setOpen", false);
    await dialog.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 400, height: 420 });
    const bar = page.getByRole("navigation", { name: "Flow navigation" });
    expect(await bar.getByRole("link", { name: title }).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect((await bar.boundingBox())!.height).toBeGreaterThan(36);
    await page.goto(`${url}-choices`);
    expect((await choices.boundingBox())!.y).toBeGreaterThanOrEqual((await bar.boundingBox())!.height);
    await bar.getByRole("button", { name: /Needs you/ }).click();
    const heading = page.getByRole("heading", { name: "Which prompt?" });
    await page.waitForFunction(() => window.scrollY < 200);
    expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual((await bar.boundingBox())!.height);
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
}, 15_000);
