import { expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { attachment, contribution } from "./support/flow-page-fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";

const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");

async function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "reader-files-")));
  const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = listener.port;
  listener.stop(true);
  function cli(args: string[], ...items: object[]) {
    const child = Bun.spawnSync([process.execPath, script, ...args, "--home", join(root, "home"), "--session", "demo", "--agent", "reader"], {
      cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
      stdin: items.length ? Buffer.from(JSON.stringify(contribution(...items))) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (child.exitCode) throw Error(child.stderr.toString());
    return JSON.parse(child.stdout.toString());
  }
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 400, height: 840 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(3500);
  return { root, page, cli, async close() { await browser.close(); cli(["host", "stop"]); rmSync(root, { recursive: true, force: true }); } };
}

test("trying sample answers changes only this browser, and keeps the open row and focus through updates", async () => {
  const { page, cli, close } = await fixture();
  try {
    const flow = cli(["open", "--skill", "prototype", "--title", "Answers", "--goal", "Compare answers.", "--status", "Try a row."]);
    const rows = [
      { q: 5, title: "Where are the steps?", answer: "In the skills", detail: "The spec keeps the design." },
      { q: 8, title: "What name?", answer: "open-pencil", detail: "Use the same name everywhere." },
    ];
    const sent = cli(["submit"], { kind: "result", ref: "example", shape: "prototype", title: "Try folding", rows });
    const read = () => cli(["show", "--flow", flow.flow]);
    const before = read();
    const response = await page.goto(`${flow.live.url}#${sent.refs.example}`);
    expect(await response!.text()).toContain(rows[0]!.detail);
    await page.waitForFunction(() => "flowReaderAgent" in window);
    const first = page.getByRole("button", { name: /Where are the steps/ });
    const second = page.getByRole("button", { name: /What name/ });
    const details = rows.map(row => page.getByText(row.detail, { exact: true }));
    expect(await details[0]!.isVisible()).toBe(true);
    expect(await details[1]!.isVisible()).toBe(false);
    const top = (await first.boundingBox())!.y;
    await first.click();
    expect(await details[0]!.isVisible()).toBe(false);
    expect((await first.boundingBox())!.y).toBe(top);
    await actThroughReader(page, "Open all", "press");
    for (const detail of details) await detail.waitFor();
    await actThroughReader(page, "Close all", "press");
    for (const detail of details) expect(await detail.isVisible()).toBe(false);
    await second.press("Enter");
    await details[1]!.waitFor();
    expect(read()).toEqual(before);
    cli(["submit"], { kind: "status", sentence: "A new result is coming." });
    await page.getByText("A new result is coming.", { exact: true }).waitFor();
    expect(await second.evaluate(el => el === document.activeElement)).toBe(true);
    expect(await details[1]!.isVisible()).toBe(true);
    await page.reload();
    await details[1]!.waitFor();
    expect(await details[0]!.isVisible()).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
  } finally { await close(); }
});

test("a Result opens pictures and playable videos, downloads captured bytes and names missing files", async () => {
  const { root, page, cli, close } = await fixture();
  try {
    const flow = cli(["open", "--skill", "research", "--title", "Notes", "--goal", "Check the panel.", "--status", "Read the evidence."]);
    for (const name of ["panel.webp", "notes.webm"]) copyFileSync(join(import.meta.dir, "fixtures/flow-reader-files", name), join(root, name));
    writeFileSync(join(root, "prefs.json"), '{"notes":true}');
    const sent = cli(["submit"],
      attachment("shot", "image", { path: "panel.webp", caption: "Original panel" }),
      attachment("clip", "video", { path: "notes.webm", caption: "Panel recording", description: "The panel closes." }),
      attachment("prefs", "file", { path: "prefs.json", caption: "Settings used" }),
      attachment("absent", "image", { unavailable: "The disk was full.", caption: "Narrow panel" }),
      { kind: "result", ref: "proof", title: "Notes differ", shape: "document", attachments: ["clip", "prefs", "absent"],
        sections: [{ heading: "Proof", blocks: [{ prose: "Before the change." }, { figure: "shot" }] }] });
    const response = await page.goto(`${flow.live.url}#${sent.refs.proof}`);
    expect(await response!.text()).toContain("missing: The disk was full.");
    await page.waitForFunction(() => "flowReaderAgent" in window);
    const missing = page.getByRole("button", { name: /Narrow panel/ });
    expect(await missing.innerText()).toContain("missing: The disk was full.");
    await missing.click();
    expect(await page.getByRole("img", { name: "Narrow panel" }).count()).toBe(0);
    expect(await page.getByText("Settings used", { exact: true }).isVisible()).toBe(true);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /prefs.json/ }).click()]);
    expect(download.suggestedFilename()).toBe("prefs.json");
    expect(await Bun.file(await download.path()).text()).toBe('{"notes":true}');
    await page.getByRole("img", { name: "Original panel" }).click();
    const picture = page.getByRole("dialog", { name: "Original panel" });
    await picture.getByRole("button", { name: "Zoom figure" }).click();
    await picture.getByRole("img", { name: "Figure position" }).waitFor();
    await page.keyboard.press("Escape");
    await picture.waitFor({ state: "hidden" });
    const trigger = page.getByRole("button", { name: /Enlarge figure: Panel recording/ });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Panel recording" });
    await dialog.getByText("The panel closes.").waitFor();
    const video = dialog.locator("video");
    await page.waitForFunction(() => (document.querySelector("video[controls]") as HTMLVideoElement)?.currentTime > 0);
    expect(await video.evaluate((v: HTMLVideoElement) => [v.duration, v.paused])).toEqual([42, false]);
    await video.evaluate((v: HTMLVideoElement) => { v.currentTime = 13; v.pause(); });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    expect(await trigger.evaluate(el => el === document.activeElement)).toBe(true);
    await actThroughReader(page, "Enlarge figure: Panel recording", "setOpen", true);
    await page.waitForFunction(() => (document.querySelector("video[controls]") as HTMLVideoElement)?.currentTime >= 13);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
  } finally { await close(); }
});
