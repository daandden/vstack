import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { change, question, round } from "./support/flow-page-fixture.ts";

test("a quiz follows the picker without blocking work or hiding real requests", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-practice-")));
  const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = String(socket.port);
  socket.stop(true);
  function cli(args: string[], ...items: object[]) {
    const child = Bun.spawnSync([process.execPath, join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts"), ...args, "--session", "practice", "--home", join(root, "home")], {
      cwd: root, env: { ...ENV, HOME: join(root, "default"), VSTACK_FLOW_PORT: port },
      stdin: items.length ? Buffer.from(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (child.exitCode) throw Error(child.stderr.toString());
    return JSON.parse(child.stdout.toString());
  }
  const browser = await chromium.launch();
  try {
    const flow = cli(["open", "--skill", "teach", "--title", "Practice", "--goal", "Read release reports.", "--status", "Checking the report."]);
    const choice = { ref: "build", prompt: "Which build passed?", choices: [{ ref: "first", label: "First" }, { ref: "second", label: "Second" }], answer: { choice: "first" }, explanation: "The first passed." };
    const quiz = { kind: "result", shape: "quiz", title: "Practice", questions: [choice, { ref: "count", prompt: "How many passed?", answer: { number: 1 }, explanation: "Just one." },
      { ref: "branch", prompt: "Which branch passed?", answer: { text: ["main"] }, explanation: "The report names main." }] };
    const sent = cli(["submit"], { kind: "result", shape: "script", title: "Run it", commands: "bun check.ts", leaves: "one file", worked: "the file exists" }, quiz);
    const [build, count, branch] = sent.quizzes[0].questions;
    expect(cli(["picker", "open", "--picker", "first", build, count]).presence).toBe(true);
    const page = await browser.newPage({ viewport: { width: 400, height: 850 } });
    page.setDefaultTimeout(5000);
    const response = await page.goto(`${flow.live.url}#${build}`);
    const html = (await response!.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "");
    expect(html).toContain("A quiz is open in the picker.");
    const status = page.getByLabel("Catch-up").getByRole("status");
    await page.getByRole("heading", { name: choice.prompt }).waitFor();
    expect(await status.innerText()).toContain("You can skip it.");
    expect(await page.getByRole("button", { name: /Needs you/ }).count()).toBe(0);
    expect(await page.getByText(choice.explanation).count()).toBe(0);
    cli(["picker", "open", "--picker", "second", count]);
    await page.getByRole("heading", { name: "How many passed?" }).waitFor();
    cli(["picker", "clear", "--picker", "second"]);
    await status.filter({ hasText: "Checking the report." }).waitFor();
    expect(cli(["show"]).learning.attempts).toEqual([]);
    cli(["submit"], ...[[build, "first"], [count, "1"], [branch, "Main"]].map(([question, answer]) => ({ kind: "quiz-attempt", question, answer })));
    cli(["submit"], { ...quiz, revises: sent.quizzes[0].result, change: change(), questions: [
      { ...choice, answer: { choice: "second" }, explanation: "The report changed on Monday." },
      { ref: "count", prompt: "How many passed?", answer: { number: 2 }, explanation: "A second build passed on Monday." },
      { ref: "branch", prompt: "Which branch passed?", answer: { text: ["release"] }, explanation: "The branch changed on Monday." },
    ] });
    await page.getByText(/Your answer, now wrong/).waitFor();
    expect(await page.getByText("The report changed on Monday.").isVisible()).toBe(true);
    expect(await page.getByText("Your answer: 1, right in revision 1.").innerText()).toBe("Your answer: 1, right in revision 1. Now: 2. A second build passed on Monday.");
    expect(await page.getByText("Your answer: Main, right in revision 1.").innerText()).toBe("Your answer: Main, right in revision 1. Now: release. The branch changed on Monday.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
    cli(["picker", "open", "--picker", "repeat", `quiz-${sent.quizzes[0].result}-r2-build`]);
    await status.filter({ hasText: "You can skip it." }).waitFor();
    cli(["submit"], round(question("release")));
    await status.filter({ hasText: "You decide." }).waitFor();
    await page.getByRole("button", { name: "Needs you · 1" }).waitFor();
    cli(["submit"], { kind: "blocker", text: "Sign in on your Mac.", user: { title: "Sign in", steps: ["Open Settings."], tried: ["Asked again."], safe: "Nothing is lost." } });
    await status.filter({ hasText: "Sign in on your Mac." }).waitFor();
    await page.getByRole("button", { name: "Needs you · 2" }).waitFor();
    cli(["submit"], { ...quiz, revises: sent.quizzes[0].result, change: change(), questions: [{ ...choice, choices: [{ ref: "first", label: "Nightly" }, choice.choices[1]], answer: { choice: "second" }, explanation: "The first build was renamed." }] });
    await page.goto(`${flow.live.url}#${sent.quizzes[0].result}`);
    await page.getByText("Your answer: First, right in revision 1.").waitFor();
    const choices = page.getByRole("list").filter({ hasText: "Nightly" }).getByRole("listitem");
    expect(await choices.filter({ hasText: "Nightly" }).innerText()).not.toContain("Your answer");
    expect(await choices.filter({ hasText: "Second" }).innerText()).toContain("Second right");
    await page.goto(`${flow.live.url}#result-1`);
    await page.getByText("bun check.ts").waitFor();
    expect(await page.getByText("Before you start:").count()).toBe(0);
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
}, 20000);
