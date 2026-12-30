import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { finish, picked, question, round } from "./support/flow-page-fixture.ts";
import { editStoredFlow } from "./support/flow-store.ts";
import { ENV } from "./support/fixture.ts";
import { actThroughReader } from "./support/reader-agent.ts";

const SCRIPT = join(import.meta.dir, "..", "plugin/skills/flow-page/scripts/flow-page.ts");
const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-stopped-")));
const home = join(root, "home");
mkdirSync(home);
const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const port = socket.port;
socket.stop(true);
function cli(args: string[], items?: object[]) {
  const p = Bun.spawnSync([process.execPath, SCRIPT, ...args, "--home", home, "--session", "stopped"], {
    cwd: root, env: { ...ENV, VSTACK_FLOW_PORT: String(port), HOME: join(root, "default-home") },
    stdin: items ? Buffer.from(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
  });
  if (p.exitCode) throw new Error(p.stderr.toString());
  return JSON.parse(p.stdout.toString());
}
const open = (skill: string) => cli(["open", "--title", "Search", "--goal", "Find tickets by title.", "--skill", skill, "--status", "The agent builds the index."]);
const status = (page: Page) => page.getByLabel("Catch-up").getByRole("status");
const lineOf = (page: Page) => status(page).evaluate(el => ({ state: (el as HTMLElement).dataset.state, text: (el as HTMLElement).innerText.trim() }));
/** Cuts the connection, reads the status line, and brings the connection back. */
async function lostConnection(page: Page) {
  const versions = /\/versions$/;
  await page.route(versions, route => route.abort());
  await status(page).getByText("The page server stopped.").waitFor();
  const line = await lineOf(page);
  await page.unroute(versions);
  await status(page).getByText("The page server stopped.").waitFor({ state: "hidden" });
  return line;
}
const instructions = { title: "Allow access", steps: ["Open Settings."], tried: ["Restarted."], safe: "Nothing is lost." };

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => {
  await browser?.close();
  try { cli(["host", "stop"]); } catch {}
  rmSync(root, { recursive: true, force: true });
});

test("an ended session comes before a blocker and a question, keeps the reading place, and leaves when work continues", async () => {
  const flow = open("implement-spec");
  const { refs } = cli(["submit"], [
    { kind: "wayfinder", tickets: [["618", "resolved"], ["619", "resolved"], ["620", "claimed"]].map(([id, state]) => ({ id, title: `Ticket ${id}`, url: `https://example.test/${id}`, state, blockers: [] })) },
    round(question("done"), question("open")), picked("done", "A"),
    { kind: "blocker", text: "The drive is locked.", user: instructions },
  ]);
  const page = await browser.newPage({ viewport: { width: 400, height: 700 } });
  page.setDefaultTimeout(5000);
  try {
    await page.goto(`${flow.live.url}#${flow.stage}`);
    await status(page).getByText("Stuck, and only you can fix it.").waitFor();
    await page.getByText("#620 · in progress", { exact: false }).filter({ visible: true }).waitFor();
    const row = page.getByRole("button", { name: /Q1 Which done/ });
    await row.press("Enter");
    const top = (await row.boundingBox())!.y;
    cli(["session", "ended"]);
    await status(page).getByText("Stopped, and only you can start it again.").waitFor();
    const live = await lineOf(page);
    expect(live).toEqual({ state: "failed", text: "Stopped, and only you can start it again. The agent was working on #620. #618 and #619 are saved. Open the session again and type “continue”." });
    expect(await row.getAttribute("aria-expanded")).toBe("true");
    expect(await row.evaluate(el => el === document.activeElement)).toBe(true);
    expect((await row.boundingBox())!.y).toBeCloseTo(top, 0);
    await page.getByText("#620 · stopped", { exact: false }).filter({ visible: true }).waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(400);
    expect((await lostConnection(page)).text).toStartWith("The page server stopped. You still see the last version");
    expect(await lineOf(page)).toEqual(live);

    const cold = await browser.newContext({ javaScriptEnabled: false });
    const first = await cold.newPage();
    await first.goto(flow.live.url);
    expect(await lineOf(first)).toEqual({ ...live, text: `${live.text} Open Implement spec` });
    expect(await first.getByRole("button", { name: "Needs you · 3" }).count()).toBe(1);
    await cold.close();

    await actThroughReader(page, "Stages", "setOpen", true);
    const stages = page.getByRole("dialog", { name: "Stages" });
    expect(await stages.getByRole("link", { name: "Implement spec stopped", exact: true }).count()).toBe(1);
    await page.keyboard.press("Escape");
    await page.goto(`${flow.live.url}#overview`);
    await page.getByRole("region", { name: "Where it stands" }).getByRole("link", { name: "Implement spec, stopped" }).waitFor();
    await page.getByRole("region", { name: "Where it stands" }).getByText("#620 · stopped", { exact: false }).filter({ visible: true }).waitFor();
    expect(await status(page).getByRole("link", { name: "Open Implement spec" }).getAttribute("href")).toBe(`#${flow.stage}`);
    await actThroughReader(page, "Needs you · 3", "press");
    expect(new URL(page.url()).hash).toBe(`#${flow.stage}`);

    cli(["session", "continued"]);
    await status(page).getByText("Stuck, and only you can fix it.").waitFor();
    await page.getByRole("button", { name: "Needs you · 2" }).waitFor();
    expect(await page.getByRole("heading", { name: "Which open?" }).count()).toBe(1);
    expect(refs.open).toBeString();
  } finally { await page.close(); }
}, 30_000);

test("a lost picker and an old observation never say Stopped", async () => {
  const flow = open("implement");
  const { refs } = cli(["submit"], [round(question("open"))]);
  const key = decodeURIComponent(new URL(flow.live.url).pathname.split("/")[2]!);
  const { control } = JSON.parse(readFileSync(join(home, ".vstack/host/secrets.json"), "utf8"));
  const lease = await fetch(`http://127.0.0.1:${port}/.host/picker`, {
    method: "PUT", headers: { authorization: `Bearer ${control}`, "content-type": "application/json" },
    body: JSON.stringify({ key, flow: flow.flow, stage: flow.stage, session: "stopped", picker: "lost", questions: [refs.open], expires: Date.now() + 300 }),
  });
  expect(lease.status).toBe(200);
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  try {
    const old = { status: "stale", observed_at: "2026-01-01T00:00:00Z", records: [{ name: "Build", state: "failed" }], provenance: { adapter: "test" } };
    await page.route(new URL("observations", flow.live.url).href, route => route.fulfill({ json: { git: old, "code-host": old, ci: old } }));
    await page.goto(`${flow.live.url}#${flow.stage}`);
    await status(page).getByText("You decide.").waitFor();
    const presences = async () => (await (await fetch(new URL("presence", flow.live.url))).json() as { presences: object[] }).presences;
    for (const end = Date.now() + 3000; (await presences()).length && Date.now() < end; await Bun.sleep(50));
    expect(await presences()).toEqual([]);
    expect((await lineOf(page)).text).toStartWith("You decide.");
    cli(["submit"], [picked(refs.open, "A"), { kind: "status", sentence: "The agent tests the index." }]);
    await status(page).getByText("The agent tests the index.").waitFor();
    expect(await lineOf(page)).toEqual({ state: "in-progress", text: "The agent tests the index. Nothing is waiting on you." });
  } finally { await page.close(); }
}, 20_000);

test("a Flow the user stopped is grey and asks for nothing, and reopening says what for", async () => {
  const flow = open("implement");
  cli(["submit"], [round(question("open")), { kind: "blocker", text: "The drive is locked.", user: instructions }]);
  cli(["session", "ended"]);
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  try {
    await page.goto(flow.live.url);
    await status(page).getByText("Stopped, and only you can start it again.").waitFor();
    cli(["stop", "--why", "The old search is fast enough", "--kept", "The branch is kept."]);
    await status(page).getByText(/^You stopped this on \d+ \w+ \d+:\d+\.$/).waitFor();
    const { state, text } = await lineOf(page);
    expect(state).toBe("unknown");
    expect(text).toEndWith("The old search is fast enough. The branch is kept.");
    expect(await page.getByText(/Needs you/).count()).toBe(0);
    expect((await lostConnection(page)).state).toBe("failed");
    expect(await lineOf(page)).toEqual({ state, text });
    await page.getByRole("region", { name: "How it got there" }).getByRole("link", { name: "Implement, stopped" }).waitFor();
    await page.goto(`${flow.live.url}#${flow.stage}`);
    expect(await page.getByRole("region", { name: "Allow access" }).count()).toBe(0);
    expect(await page.getByRole("region", { name: "Without an answer" }).innerText()).toMatch(/Which open\?\s*not settled/);
    await actThroughReader(page, "Stages", "setOpen", true);
    expect(await page.getByRole("dialog", { name: "Stages" }).getByRole("link", { name: "Implement stopped", exact: true }).count()).toBe(1);
    await page.keyboard.press("Escape");

    const { next } = cli(["show", "--flow", flow.flow]);
    expect(next).toEqual([]);
    const later = cli(["reopen", "--for", "a repair", "--skill", "implement", "--status", "The agent repairs the index."]);
    await page.goto(flow.live.url);
    await status(page).getByText("Stuck, and only you can fix it.").waitFor();
    const [open_] = cli(["show", "--flow", flow.flow]).next;
    cli(["bind", "--flow", flow.flow, "--stage", flow.stage]);
    cli(["submit"], [{ kind: "blocker", blocker: "blocker-1", resolved: "Unlocked." }, finish([open_, "The repair needs no answer."])]);
    await status(page).getByText(/^Opened again on/).waitFor();
    expect(await lineOf(page)).toEqual({ state: "in-progress", text: expect.stringMatching(/^Opened again on \d+ \w+ \d+:\d+ for a repair\. Your earlier decisions still count\.$/) });
    await page.goto(`${flow.live.url}#${later.stage}`);
    await status(page).getByText("The agent repairs the index.").waitFor();

    editStoredFlow(home, flow.flow, s => { const last = s.lifecycle.at(-1)!; if (last.event === "reopened") delete last.purpose; });
    await page.goto(flow.live.url);
    await page.reload();
    await status(page).getByText("The agent repairs the index.").waitFor();
  } finally { await page.close(); }
}, 30_000);

test("a closed Flow names what shipped, and an unfinished delivery claims nothing", async () => {
  const flow = open("implement");
  cli(["submit"], [{ kind: "end-state", requested: "shipped" }, { kind: "pr", ref: "old", url: "https://example.test/pull/630", state: "closed" }, { kind: "pr", url: "https://example.test/pull/631", state: "merged" }, finish()]);
  const result = "Review complete.";
  cli(["close"]);
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  try {
    await page.goto(flow.live.url);
    expect(await lineOf(page)).toEqual({ state: "finished", text: expect.stringMatching(/^Closed on \d+ \w+ \d+:\d+\. You can still read everything\.$/) });
    await page.goto(`${flow.live.url}#${flow.stage}`);
    await page.getByRole("region", { name: "Implement", exact: true }).getByText(result).waitFor();
    editStoredFlow(home, flow.flow, s => { s.progress!.reached = { value: "shipped", evidence: ["Merged."], time: s.flow.created, stage: flow.stage }; });
    await page.reload();
    await status(page).getByText("Shipped with #631. You can still read everything.").waitFor();
    await page.goto(`${flow.live.url}#overview`);
    await page.getByRole("region", { name: "What you have now" }).getByText(/shipped on \d+ \w+$/).waitFor();
  } finally { await page.close(); }
}, 20_000);
