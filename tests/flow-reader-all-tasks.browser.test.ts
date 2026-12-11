import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { createAgent } from "@ui-sdk/vue/agent";
import { chromium } from "playwright-core";
import { decisionBrief } from "./support/decision-brief.ts";
import { ENV } from "./support/fixture.ts";
import { editStoredFlow, storedActivity } from "./support/flow-store.ts";
import { setReaderTheme } from "./support/reader-layout.ts";

const SCRIPT = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");
const blocker = "Confirm that the regional deployment window is available before the fallback traffic leaves the current production region.";
const question = (ref: string, title: string, clears?: string) => ({
  ref, title, description: "The release is ready for a decision.", brief: decisionBrief(ref),
  needs: [{ kind: "prose", need: "Compare the consequences for the rollout." }],
  options: [{ label: "Keep the rollout", does: "Keeps the release plan", gains: ["Keeps the current safeguards"], costs: ["No earlier launch"] },
    { label: "Move the rollout", does: "Changes the release date", gains: ["Releases sooner"], costs: ["Less time to prepare"] }],
  ...(clears ? { clears } : {}),
});

test("All tasks links the oldest waiting item, opens a row through the agent bridge, and counts other tasks once", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-all-tasks-")));
  const home = join(root, "flow-home");
  mkdirSync(home);
  const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = socket.port;
  socket.stop(true);
  const cli = (args: string[], items?: object[]) => {
    const p = Bun.spawnSync([process.execPath, SCRIPT, ...args, "--home", home, "--session", "all-tasks-reader"], {
      cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) },
      stdin: items ? new TextEncoder().encode(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (p.exitCode) throw new Error(p.stderr.toString());
    return JSON.parse(p.stdout.toString());
  };
  const browser = await chromium.launch();
  try {
    const current = cli(["open", "--skill", "to-spec", "--title", "Write the rollout spec"]);
    const taskTitle = "Deploy to the European service catalogue";
    const task = cli(["open", "--skill", "grill-with-docs", "--title", taskTitle]);
    const oldest = cli(["submit"], [{ kind: "blocker", ref: "window", text: blocker }]).refs.window;
    cli(["open", "--flow", task.flow, "--skill", "implement"]);
    const later = "Which region gets the release first?";
    cli(["submit"], [{ kind: "round", now: "The release plan is ready.", questions: [question("region", later)] }]);
    const maintenance = cli(["open", "--skill", "grill-with-docs", "--title", "Set the maintenance schedule"]);
    const covered = cli(["submit"], [{ kind: "blocker", ref: "approval", text: "The release needs an approval." }]).refs.approval;
    const ownQuestion = "Keep the Thursday maintenance slot?";
    cli(["submit"], [{ kind: "round", now: "The Thursday slot has capacity.", questions: [question("slot", ownQuestion, covered)] }]);
    editStoredFlow(home, task.flow, state => {
      state.progress!.blockers[0]!.opened = "2026-01-01T00:00:00Z";
      state.rounds[0]!.time = "2026-01-01T00:00:01Z";
    });
    editStoredFlow(home, maintenance.flow, state => { state.rounds[0]!.time = "2026-01-01T00:00:02Z"; });
    const stalled = cli(["open", "--skill", "implement", "--title", "Check release notes"]);
    storedActivity(home, stalled.flow, null, Date.now() - 65 * 60_000);
    const page = await browser.newPage({ viewport: { width: 880, height: 768 } });
    page.setDefaultTimeout(3000);
    await page.goto(current.live.url);
    const bar = page.getByRole("navigation", { name: "Flow navigation" });
    const crumb = bar.getByRole("link", { name: "All tasks", exact: true });
    await crumb.waitFor();
    const listUrl = new URL((await crumb.getAttribute("href"))!, current.live.url).href;
    const otherPill = bar.getByRole("link", { name: "3 waiting in other tasks" });
    await otherPill.waitFor();
    expect(await otherPill.getAttribute("href")).toBe(new URL(listUrl).pathname);
    await page.setViewportSize({ width: 320, height: 768 });
    expect(await crumb.isVisible()).toBe(true);
    expect(await bar.getByRole("link", { name: "Write the rollout spec" }).isVisible()).toBe(true);
    expect(await bar.getByText("Overview", { exact: true }).isVisible()).toBe(false);
    expect(await otherPill.innerText()).toBe("3");
    for (const name of ["Stages", "Contents", "Reader"]) expect(await bar.getByRole("button", { name, exact: true }).isVisible()).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await crumb.click();
    await page.waitForURL(listUrl);
    const group = page.getByRole("region", { name: /Needs you.*3 in 2 tasks · oldest first/ });
    await group.waitFor();
    expect(await group.getByRole("link").allTextContents()).toEqual([`${blocker} →`, `${ownQuestion} →`]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    const oldestLink = group.getByRole("link", { name: blocker, exact: true });
    expect(new URL((await oldestLink.getAttribute("href"))!, listUrl).hash).toBe(`#${oldest}`);
    expect(await group.getByText(/blocked.*2 open/).count()).toBe(1);
    expect(await group.getByText(/clears a blocker/).isVisible()).toBe(true);
    expect(await page.getByRole("term").count()).toBe(0);
    const openStalled = page.getByRole("button", { name: "Check release notes", exact: true });
    await openStalled.focus();
    await openStalled.press("Enter");
    expect(await openStalled.getAttribute("aria-expanded")).toBe("true");
    const stalledDetail = page.locator(".task-detail").filter({ hasText: "Check release notes" });
    expect(await stalledDetail.evaluate(el => el.firstElementChild?.getAttribute("aria-label"))).toBe("Catch-up");
    expect(await page.getByText(/at least 1 h/).first().isVisible()).toBe(true);
    expect(await page.getByText(/The exact time is unknown\./).isVisible()).toBe(true);
    expect(await page.getByText(`bun "$(realpath skill://flow-page/scripts/flow-page.ts)" bind --flow ${stalled.flow} --stage ${stalled.stage}`, { exact: true }).isVisible()).toBe(true);
    await openStalled.press("Space");
    expect(await openStalled.getAttribute("aria-expanded")).toBe("false");
    const act = async (text: string, action: string, ...args: boolean[]) => {
      await page.waitForFunction(() => "flowReaderAgent" in window);
      const result = await page.evaluate(async ({ text, action, args }) => {
        const agent = (window as unknown as { flowReaderAgent: ReturnType<typeof createAgent> }).flowReaderAgent;
        const matches = await agent.query({ text });
        const entry = Array.isArray(matches) && matches.find(e => !e.offPage && e.label?.includes(text) && e.actions.includes(action));
        if (!entry) throw new Error(`Missing ${text} in ${JSON.stringify(matches)}`);
        return agent.act({ steps: [{ ref: entry.ref, action, args }] });
      }, { text, action, args });
      expect(result.ok, result.error?.message).toBe(true);
    };
    const follow = async (text: string, url: string) => {
      await Promise.all([
        page.waitForURL(url),
        act(text, "press").catch(error => {
          if (!String(error).includes("Execution context was destroyed")) throw error;
        }),
      ]);
    };
    await follow(blocker, `**/#${oldest}`);
    await page.getByRole("button", { name: blocker }).waitFor();
    await page.goBack();
    await group.waitFor();
    await act(taskTitle, "setOpen", true);
    const catchUp = group.getByLabel("Catch-up");
    await catchUp.getByText("The release plan is ready.", { exact: true }).waitFor();
    await catchUp.getByRole("navigation", { name: "Matt flow path" }).waitFor();
    await follow("Open the task", task.live.url);
    const overviewQueue = page.getByRole("region", { name: /Needs you/ }).first();
    await overviewQueue.getByRole("button", { name: blocker }).waitFor();
    expect(await overviewQueue.getByRole("button", { name: new RegExp(later.slice(0, -1)) }).isVisible()).toBe(true);
    expect(await page.getByLabel("Catch-up").first().getByText("The release plan is ready.", { exact: true }).isVisible()).toBe(true);
    const questionOnly = cli(["open", "--skill", "grill-with-docs", "--title", "Choose a release date"]);
    cli(["submit"], [{ kind: "round", now: "The schedule is ready.", questions: [question("date", ownQuestion)] }]);
    await page.goto(questionOnly.live.url);
    const next = page.getByLabel("Catch-up").filter({ visible: true }).getByText(ownQuestion, { exact: true });
    await next.waitFor();
    await page.waitForFunction(title => {
      const catchUp = document.querySelector('[aria-label="Catch-up"]');
      return catchUp?.textContent?.includes(title) && ![...catchUp.querySelectorAll('a')].some(link => link.textContent?.includes(title));
    }, ownQuestion, { timeout: 3000 });
    for (const label of ["Previous release", "Previous check", "Old workspace", "Published specs"]) {
      cli(["open", "--title", label, "--skill", "research"]);
      cli(["submit"], [{ kind: "stage", state: "finished" }]);
    }
    await page.setViewportSize({ width: 880, height: 860 });
    await page.goto(listUrl);
    const quiet = page.getByRole("region", { name: "Quiet · 4", exact: true });
    const design = [];
    for (const theme of ["Light", "Dark"]) {
      await setReaderTheme(page, theme);
      await openStalled.click();
      design.push({ theme, compact: await quiet.getByRole("button", { name: "3 more", exact: true }).isVisible() });
      await openStalled.click();
    }
    expect(design).toEqual(["Light", "Dark"].map(theme => ({ theme, compact: true })));
    await openStalled.click();
    await quiet.getByRole("button", { name: "3 more", exact: true }).press("Enter");
    await quiet.getByRole("button", { name: "Previous release", exact: true }).waitFor();
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
});
