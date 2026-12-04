import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import type { createAgent } from "@ui-sdk/vue/agent";
import type { Learning } from "../plugin/skills/flow-page/scripts/host-api.ts";
import { ENV } from "./support/fixture.ts";

test("a refused quiz check never syncs; an approved check saves the chosen answer once", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "quiz-agent-")));
  const home = join(root, "flow-home");
  mkdirSync(home);
  const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = socket.port;
  socket.stop(true);
  const cli = (args: string[], items?: object[]) => {
    const p = Bun.spawnSync([process.execPath, join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts"), ...args, "--home", home, "--session", "verify-quiz-agent"], {
      cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
      stdin: items ? new TextEncoder().encode(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (p.exitCode) throw new Error(p.stderr.toString());
    return JSON.parse(p.stdout.toString());
  };
  const browser = await chromium.launch();
  try {
    const opened = cli(["open", "--skill", "implement", "--title", "Learning"]);
    const seeded = cli(["submit"], [{ kind: "result", ref: "quiz", shape: "quiz", title: "Practice", questions: [{ ref: "sum", prompt: "Two plus two?", answer: { number: 4 }, explanation: "Four." }] }]);
    const page = await browser.newPage();
    const url = new URL("learning", opened.live.url).href;
    const attempts = async () => (await (await page.request.get(url)).json() as Learning).attempts;
    await page.goto(`${opened.live.url}#${seeded.refs.quiz}`);
    await page.getByRole("textbox").waitFor();
    const act = (approve: boolean) => {
      let asked = false;
      page.once("dialog", async dialog => { asked = true; expect(dialog.message()).toMatch(/quiz|progress/i); await (approve ? dialog.accept() : dialog.dismiss()); });
      return page.evaluate(async () => {
        const agent = (window as unknown as { flowReaderAgent: ReturnType<typeof createAgent> }).flowReaderAgent;
        const entries = agent.snapshot().filter(entry => !entry.offPage);
        const field = entries.find(entry => entry.actions.includes("setValue") && /answer|two plus two/i.test(entry.label ?? ""));
        const check = entries.find(entry => entry.actions.includes("press") && /check answer/i.test(entry.label ?? ""));
        if (!field || !check) throw new Error(`Missing quiz controls: ${JSON.stringify(entries)}`);
        return agent.act({ steps: [{ ref: field.ref, action: "setValue", args: ["4"] }, { ref: check.ref, action: "press" }] });
      }).then(result => { expect(asked).toBe(true); return result; });
    };
    expect((await act(false)).ok).toBe(false);
    const refresh = page.waitForResponse(r => r.url() === url);
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await refresh;
    expect(await attempts()).toEqual([]);
    await page.reload();
    await page.getByRole("textbox").waitFor();
    expect((await act(true)).ok).toBe(true);
    await page.getByText("Progress saved with the Flow.", { exact: true }).waitFor();
    expect((await attempts()).map(a => [a.question, a.answer])).toEqual([["sum", "4"]]);

    const action = async (label: string, action: string, ...args: (string | boolean)[]) => {
      const result = await page.evaluate(async ({ label, action, args }) => {
        const agent = (window as unknown as { flowReaderAgent: ReturnType<typeof createAgent> }).flowReaderAgent;
        const entry = agent.snapshot().find(e => !e.offPage && (e.label === label || e.label?.startsWith(`${label} ·`)) && e.actions.includes(action));
        if (!entry) throw new Error(`Missing ${label}: ${JSON.stringify(agent.snapshot())}`);
        return agent.act({ steps: [{ ref: entry.ref, action, args }] });
      }, { label, action, args });
      expect(result.ok, result.error?.message).toBe(true);
    };
    const table = { kind: "result", ref: "times", shape: "table", title: "Build times", columns: ["Job", { label: "Status", type: "status" }], rows: [{ cells: ["Ship", "Done"] }, { cells: ["Build", "Open"] }] };
    const docs = { kind: "result", ref: "notes", shape: "document", title: "Release notes", sections: [{ heading: "Release", blocks: [{ prose: "First draft." }] }], sources: ["Build manifest"] };
    const first = cli(["submit"], [table, docs, { kind: "result", ref: "demo", shape: "prototype", title: "Try a release", demo: { states: [{ name: "ready", label: "Ready" }, { name: "done", label: "Finished" }], start: "ready", actions: [{ name: "ship", label: "Try shipping", transitions: [{ from: ["ready"], to: "done" }] }] } },
      { kind: "result", ref: "radio", shape: "quiz", title: "Release practice", questions: [{ ref: "safe", prompt: "Choose a build", choices: [{ ref: "green", label: "Green build" }, { ref: "red", label: "Red build" }], answer: { choice: "green" }, explanation: "Choose a passing build." }] }]);
    cli(["submit"], [{ ...docs, ref: undefined, revises: first.refs.notes, summary: "Second draft." }]);
    cli(["submit"], [{ ...docs, ref: undefined, revises: first.refs.notes, summary: "Third draft." }]);
    await page.locator(`#${first.refs.times}`).waitFor({ state: "attached" });
    const open = async (ref: string) => {
      await page.goto(`${opened.live.url}#${first.refs[ref]}`);
      await page.locator(`#${first.refs[ref]}`).waitFor();
    };
    await open("times");
    await action("Sort by Job", "press");
    const rows = page.getByRole("table", { name: "Build times" }).locator("tbody tr");
    expect(await rows.first().innerText()).toContain("Build");
    await action("Filters", "press");
    await action("Filter rows", "setValue", "Ship");
    expect(await rows.allTextContents()).toEqual(["ShipDone"]);
    await action("Filter Status", "setValue", "Open");
    expect(await rows.innerText()).toContain("No matching rows");
    await action("Clear", "press");
    expect(await rows.count()).toBe(2);
    await open("notes");
    await action("Release", "setOpen", true);
    await action("Sources", "setOpen", true);
    expect(await page.getByText("Build manifest", { exact: true }).isVisible()).toBe(true);
    await action("Compare revisions", "setOpen", true);
    await action("Earlier snapshot", "setValue", "Revision 1");
    await action("Open revision 1 →", "press");
    await page.locator(`#${first.refs.notes}-r1`).waitFor();
    await open("demo");
    await action("Try shipping", "press");
    expect(await page.locator(`#${first.refs.demo} strong`).innerText()).toBe("Finished");
    await action("Reset", "press");
    expect(await page.locator(`#${first.refs.demo} strong`).innerText()).toBe("Ready");
    await open("radio");
    await action("Choose a build", "setValue", "Green build");
    expect(await page.getByRole("radio", { name: "Green build" }).getAttribute("aria-checked")).toBe("true");
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
});
