import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";

const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");

test("a failed update keeps an old Topic open, then adds new notes outside the historical boundary", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-states-")));
  const home = join(root, "home");
  const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const env = { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(socket.port) };
  socket.stop(true);
  function cli(args: string[], items?: object[]) {
    const child = Bun.spawnSync([process.execPath, script, ...args, "--home", home, "--session", "states", "--agent", "reader"], {
      cwd: root, env, stdin: items ? Buffer.from(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (child.exitCode) throw Error(child.stderr.toString());
    return JSON.parse(child.stdout.toString());
  }
  const browser = await chromium.launch();
  try {
    const folder = join(home, ".vstack/tmp/_global/legacy");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "page.jsonl"), [
      { type: "page", id: "page", title: "The design" },
      { type: "stage", id: "grill", order: 1, skill: "grill-with-docs", state: "in-progress" },
      { type: "topic", id: "files", title: "Background: design files", summary: "First review.", body: "Use the original files.", sources: ["Initial review"] },
    ].map(row => JSON.stringify(row)).join("\n") + "\n");
    const { flow, live } = cli(["migrate", folder]);
    const submit = ["submit", "--flow", flow, "--stage", "grill"];
    cli(submit, [{ kind: "goal", text: "Agree on a design." }]);
    const page = await browser.newPage();
    page.setDefaultTimeout(4000);
    await page.goto(`${live.url}#topics`);
    const status = page.getByLabel("Catch-up");
    await status.getByText(/their order is unknown/).waitFor();
    expect(await status.innerText()).toContain("Goal: Agree on a design.");
    await actThroughReader(page, "Background: design files", "setOpen", true);
    const body = page.getByText(/Use the original files\./);
    await body.waitFor();
    const content = new URL("content", live.url).href;
    await page.route(content, route => route.fulfill({ status: 500, body: "Cannot read the record" }));
    cli(submit, [{ kind: "topic", ref: "next", title: "New notes", summary: "Second review.", body: "One file changed.", sources: ["New review"] }]);
    await status.getByText(/500.*Cannot read the record/).waitFor();
    expect(await status.innerText()).not.toContain("server stopped");
    expect(await body.isVisible()).toBe(true);
    await page.unroute(content);
    const topics = page.getByRole("region", { name: "Topic notes" });
    await topics.getByRole("heading", { name: "New notes" }).waitFor();
    expect(await topics.innerText()).toMatch(/New notes[\s\S]*Older entries, order not recorded[\s\S]*Background: design files/);
    expect(await body.isVisible()).toBe(true);
    expect(await topics.getByText("Initial review").isVisible()).toBe(true);
    cli(["host", "stop"]);
    await status.getByText("The page server stopped.").waitFor();
    const cold = await browser.newPage();
    await expect(cold.goto(live.url)).rejects.toThrow(/ERR_CONNECTION_REFUSED/);
    expect(await body.isVisible()).toBe(true);
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
}, 20_000);
