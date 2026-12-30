import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { attachment, contribution, PNG } from "./support/flow-page-fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";

const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");

test("readers can zoom, drag and pan a captured picture or diagram, then return to its trigger", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "figure-viewer-")));
  const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = socket.port;
  socket.stop(true);
  function cli(args: string[], ...items: object[]) {
    const child = Bun.spawnSync([process.execPath, script, ...args, "--home", join(root, "home"), "--session", "figure", "--agent", "reader"], {
      cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
      stdin: items.length ? Buffer.from(JSON.stringify(contribution(...items))) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (child.exitCode) throw Error(child.stderr.toString());
    return JSON.parse(child.stdout.toString());
  }
  const browser = await chromium.launch();
  try {
    const flow = cli(["open", "--skill", "research", "--title", "Delivery", "--goal", "Save replies", "--status", "Checking delivery."]);
    writeFileSync(join(root, "path.mmd"), "flowchart LR\n a[Read] --> b[Reply] --> c[Save]");
    writeFileSync(join(root, "pane.mmd"), "flowchart TD\n a[Read here] --> b[Write a reply] --> c[Save it]");
    writeFileSync(join(root, "shot.png"), PNG);
    const sent = cli(["submit"], attachment("path", "mermaid", { path: "path.mmd", narrow_path: "pane.mmd" }), attachment("shot", "image", { path: "shot.png" }), {
      kind: "result", shape: "document", ref: "guide", title: "How to reply", sections: [{ heading: "Steps", blocks: [{ figure: "path" }, { figure: "shot" }] }],
    });
    const page = await browser.newPage({ viewport: { width: 680, height: 460 }, reducedMotion: "reduce" });
    page.setDefaultTimeout(3500);
    await page.goto(`${flow.live.url}#${sent.refs.guide}-s1`);
    await page.waitForFunction(() => "flowReaderAgent" in window);
    const path = page.getByRole("img", { name: "Caption of path" });
    await path.getByText("Reply", { exact: true }).waitFor();
    await page.setViewportSize({ width: 400, height: 600 });
    await path.getByText("Write a reply", { exact: true }).waitFor();
    expect(await path.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.setViewportSize({ width: 680, height: 460 });
    await path.getByText("Reply", { exact: true }).waitFor();
    for (const name of ["Caption of path", "Caption of shot"]) {
      const trigger = page.getByRole("button", { name: `Enlarge figure: ${name}` });
      await trigger.click();
      const dialog = page.getByRole("dialog", { name });
      const zoom = dialog.getByRole("button", { name: "Zoom figure" });
      const media = dialog.getByRole("img", { name });
      if (name === "Caption of path") await media.locator("svg").waitFor();
      const width = (await media.boundingBox())!.width;
      await media.click();
      expect(await zoom.getAttribute("aria-pressed")).toBe("true");
      expect((await media.boundingBox())!.width).toBeGreaterThan(width);
      const map = dialog.getByRole("img", { name: "Figure position" });
      await map.waitFor();
      const position = () => map.getAttribute("aria-description");
      const before = await position();
      const box = (await dialog.getByLabel("Figure viewport").boundingBox())!;
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 90, y - 30, { steps: 4 });
      await page.mouse.up();
      await page.waitForFunction(previous => document.querySelector('[aria-label="Figure position"]')?.getAttribute("aria-description") !== previous, before);
      expect(await zoom.getAttribute("aria-pressed")).toBe("true");
      const moved = (await media.boundingBox())!.x;
      await page.keyboard.press("ArrowLeft");
      expect((await media.boundingBox())!.x).toBeGreaterThan(moved);
      await actThroughReader(page, "Zoom figure", "setPressed", false);
      expect(await map.isVisible()).toBe(false);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      expect(await trigger.evaluate(el => el === document.activeElement)).toBe(true);
      await trigger.press("Enter");
      await zoom.waitFor();
      await page.keyboard.press("Enter");
      await map.waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      expect(await trigger.evaluate(el => el === document.activeElement)).toBe(true);
    }
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
});
