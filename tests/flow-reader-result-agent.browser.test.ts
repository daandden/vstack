import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import type { createAgent } from "@ui-sdk/vue/agent";
import type { Content, Learning } from "../plugin/skills/flow-page/scripts/host-api.ts";
import { decisionBrief } from "./support/decision-brief.ts";
import { ENV } from "./support/fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";

test("the reader bridge navigates the reading views but only saves Quiz progress after approval", async () => {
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
    page.setDefaultTimeout(4000);
    const url = new URL("learning", opened.live.url).href;
    const attempts = async () => (await (await page.request.get(url)).json() as Learning).attempts;
    await page.goto(`${opened.live.url}#${seeded.refs.quiz}`);
    await page.getByRole("textbox").waitFor();
    const act = (approve: boolean) => {
      let message: string | undefined;
      page.once("dialog", async dialog => { message = dialog.message(); await (approve ? dialog.accept() : dialog.dismiss()); });
      return page.evaluate(async () => {
        const agent = (window as unknown as { flowReaderAgent: ReturnType<typeof createAgent> }).flowReaderAgent;
        const entries = agent.snapshot().filter(entry => !entry.offPage);
        const field = entries.find(entry => entry.actions.includes("setValue") && /answer|two plus two/i.test(entry.label ?? ""));
        const check = entries.find(entry => entry.actions.includes("press") && /check answer/i.test(entry.label ?? ""));
        if (!field || !check) throw new Error(`Missing quiz controls: ${JSON.stringify(entries)}`);
        return agent.act({ steps: [{ ref: field.ref, action: "setValue", args: ["4"] }, { ref: check.ref, action: "press" }] });
      }).then(result => { expect(message).toBe("Save your quiz progress for “Two plus two?” with this Flow?"); return result; });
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
      await page.waitForFunction(() => "flowReaderAgent" in window);
      await actThroughReader(page, label, action, ...args);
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
    const snapshot = page.getByRole("combobox", { name: "Earlier snapshot" });
    await snapshot.click();
    const firstRevision = await page.getByRole("option", { name: /^Revision 1 · / }).innerText();
    await page.keyboard.press("Escape");
    await action("Earlier snapshot", "setValue", firstRevision);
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

    writeFileSync(join(root, "release.mmd"), "flowchart LR\nStart -->|A| Old\nStart -->|B| New\n");
    const title = "Keep the current release path?";
    const question = cli(["submit"], [
      { kind: "topic", ref: "release-topic", title: "Release policy", summary: "Release routes share a rule.", body: "Keep a rollback window.", sources: ["Release plan"] },
      { kind: "attachment", ref: "path", type: "mermaid", caption: "Two release paths", origin: "release.mmd", path: "release.mmd" },
      { kind: "round", now: "Both release paths are ready.", questions: [{
        ref: "release", title, description: "The rollout has two ready paths.", brief: decisionBrief("release"),
        topics: ["release-topic"], needs: [{ need: "Compare the two paths.", kind: "option-diagram" }],
        figures: [{ attachment: "path", kind: "option-diagram" }],
        options: [
          { label: "Keep the current path", does: "Uses the current release route.", gains: ["Keeps the rollback window"], costs: ["Needs an extra shift"] },
          { label: "Use the new path", does: "Uses the new release route.", gains: ["Frees the extra shift"], costs: ["Shorter rollback window"] },
        ],
      }] },
    ]).refs.release;
    await page.goto(`${opened.live.url}#${question}`);
    const card = page.locator(`#${question}`);
    await card.getByRole("heading", { name: title }).waitFor();
    expect(await card.getByText("Answer in the omp picker", { exact: true }).isVisible()).toBe(true);
    const { offered, missingAnswer } = await page.evaluate(async () => {
      const agent = (window as unknown as { flowReaderAgent: ReturnType<typeof createAgent> }).flowReaderAgent;
      return {
        offered: agent.snapshot().filter(entry => !entry.offPage && entry.actions.length),
        missingAnswer: await agent.act({ steps: [{ ref: "Keep the current path", action: "press" }] }),
      };
    });
    expect(offered.every(entry => entry.label)).toBe(true);
    expect(missingAnswer.ok).toBe(false);
    expect(offered.map(entry => entry.label)).not.toContain("Answer in the omp picker");

    await action("Learning", "press");
    const overview = page.getByRole("region", { name: "Overview", exact: true });
    const now = overview.getByLabel("Catch-up", { exact: true }).getByText("Both release paths are ready.", { exact: true });
    await now.waitFor();
    await action("Contents", "setOpen", true);
    await action("Progress", "press");
    await overview.getByRole("region", { name: "Authored progress", exact: true }).waitFor();
    const pill = page.getByRole("button", { name: "Needs you · 1", exact: true });
    await pill.waitFor();
    await action("Needs you · 1", "press");
    await card.getByRole("heading", { name: title }).waitFor();
    await action("Enlarge figure: Two release paths", "setOpen", true);
    const enlarged = page.getByRole("dialog", { name: "Two release paths" });
    await enlarged.waitFor();
    await action("150%", "setPressed", true);
    expect(await enlarged.getByRole("button", { name: "150%", pressed: true }).isVisible()).toBe(true);
    await action("Source", "setOpen", true);
    await enlarged.getByText("Mermaid diagram, drawn by Pele", { exact: true }).waitFor();
    await action("Two release paths", "setOpen", false);
    await enlarged.waitFor({ state: "hidden" });

    await action("Stages", "setOpen", true);
    await action("Topics", "press");
    const topics = page.getByRole("region", { name: "Topic notes" });
    await topics.waitFor();
    await action("Release policy", "setOpen", true);
    expect(await topics.getByText("Keep a rollback window.", { exact: true }).isVisible()).toBe(true);
    await action("Reader", "setOpen", true);
    await action("Light", "press");
    await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
    await action("Reader", "setOpen", false);

    const versions = new URL("versions", opened.live.url).href;
    await page.route(versions, route => route.abort());
    const reconnect = page.getByText(/The Local Flow host stopped answering/);
    await reconnect.waitFor();
    await action("Learning", "press");
    await now.waitFor();
    await overview.getByText(/^Last seen:/).waitFor();
    await page.unroute(versions);
    await reconnect.waitFor({ state: "hidden" });
    const content = await (await page.request.get(new URL("content", opened.live.url).href)).json() as Content;
    const pending = content.questions.find(q => q.id === question);
    expect(pending?.open).toBe(true);
    expect(pending?.answer.id).toBeUndefined();

    const empty = cli(["open", "--flow", opened.flow, "--skill", "to-spec"]);
    await action("Stages", "setOpen", true);
    await page.getByRole("link", { name: "To spec active now", exact: true }).waitFor();
    await action("To spec active now", "press");
    await page.waitForURL(`**/#${empty.stage}`);
    await page.getByRole("region", { name: "To spec", exact: true }).getByText("This Stage has no open questions.", { exact: true }).waitFor();

    const tasks = new URL((await page.getByRole("link", { name: "All tasks", exact: true }).getAttribute("href"))!, opened.live.url).href;
    await Promise.all([
      page.waitForURL(tasks),
      action("All tasks", "press").catch(error => {
        if (!String(error).includes("Execution context was destroyed")) throw error;
      }),
    ]);
    await page.getByRole("heading", { name: "All tasks" }).waitFor();
    await action("Learning", "setOpen", true);
    expect(await page.getByRole("link", { name: "Open the task" }).isVisible()).toBe(true);

    const compatibility = await browser.newPage();
    try {
      const assets = process.env.FLOW_READER_ASSETS ?? join(import.meta.dir, "../plugin/skills/flow-page/reader");
      await compatibility.route(opened.live.url, route => route.fulfill({ path: join(assets, "index.html"), contentType: "text/html" }));
      const release = Promise.withResolvers<void>();
      await compatibility.route(versions, async route => {
        await release.promise;
        await route.fulfill({ status: 503, body: "Unavailable" });
      });
      await compatibility.goto(opened.live.url);
      await compatibility.getByRole("status").filter({ hasText: "Loading the Flow" }).waitFor();
      release.resolve();
      await compatibility.getByRole("alert").getByText(/This Flow could not be read:.*503/).waitFor();
      await compatibility.unroute(versions);
      await compatibility.getByRole("region", { name: "Overview", exact: true }).waitFor();
      await actThroughReader(compatibility, "Needs you · 1", "press");
      await compatibility.getByRole("heading", { name: title }).waitFor();
    } finally {
      await compatibility.close();
    }
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
});
