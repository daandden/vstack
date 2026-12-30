import { afterAll, beforeAll, expect, test } from "bun:test";
import { decisionBrief } from "./support/decision-brief.ts";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { setReaderTheme, openReader, stagesButton } from "./support/reader-layout.ts";

const SCRIPT = join(import.meta.dir, "..", "plugin", "skills", "flow-page", "scripts", "flow-page.ts");
const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-foundation-")));
const home = join(root, "home");
mkdirSync(home);
const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const port = socket.port;
socket.stop(true);
const proof = process.env.FLOW_READER_EVIDENCE;
if (proof) mkdirSync(proof, { recursive: true });

function cli(args: string[], items?: object[], cwd = root) {
  const p = Bun.spawnSync([process.execPath, SCRIPT, ...args, "--home", home, "--session", "01a1c20b-3147-74c5-9dfb-082a101dd15e", "--agent", "impl-431"], {
    cwd, env: { ...ENV, VSTACK_FLOW_PORT: String(port), HOME: join(root, "default-home") },
    stdin: items ? new TextEncoder().encode(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
  });
  if (p.exitCode !== 0) throw new Error(`flow-page ${args.join(" ")} exited ${p.exitCode}: ${p.stderr.toString()}`);
  return JSON.parse(p.stdout.toString());
}

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch({ headless: true });
});
afterAll(async () => {
  await browser?.close();
  try { cli(["host", "stop"]); } catch {}
  rmSync(root, { recursive: true, force: true });
});

const colorOf = (page: Page, selector: string, property: "color" | "backgroundColor") => page.locator(selector).evaluate((el, property) => {
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = getComputedStyle(el)[property];
  c.fillRect(0, 0, 1, 1);
  return `#${[...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}, property);
const bodyColor = (page: Page) => colorOf(page, "body", "backgroundColor");

async function capture(page: Page, name: string) {
  if (!proof) return;
  await page.evaluate(async () => { await Promise.all(document.getAnimations().map((animation) => animation.finished)); });
  await page.screenshot({ path: join(proof, `${name}.png`), fullPage: true });
  writeFileSync(join(proof, `${name}.aria.txt`), await page.locator("body").ariaSnapshot());
}

test("Results offer no comment controls before or after selecting a passage", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "explain", "--title", "Historical findings"]);
  const sent = cli(["submit"], [{ kind: "result", ref: "report", shape: "document", title: "Import report",
    sections: [{ heading: "Finding", blocks: [{ prose: "Every saved record survived the import." }] }],
  }]);
  for (const colorScheme of ["light", "dark"] as const) {
    const context = await browser.newContext({ colorScheme });
    try {
      const page = await context.newPage();
      await Promise.all([page.waitForResponse(new URL("versions", opened.live.url).href), page.goto(`${opened.live.url}#${sent.refs.report}-s1`)]);
      const passage = page.getByText("Every saved record survived the import.", { exact: true });
      await passage.waitFor();
      expect(await page.getByRole("region", { name: /Reader comments/ }).count()).toBe(0);
      await passage.evaluate(el => new Promise<void>(resolve => {
        document.addEventListener("selectionchange", () => resolve(), { once: true });
        getSelection()!.selectAllChildren(el);
      }));
      expect(await page.evaluate(() => getSelection()?.toString())).toBe("Every saved record survived the import.");
      expect(await page.getByRole("button", { name: /comment|Copy feedback/i }).count()).toBe(0);
    } finally { await context.close(); }
  }
});

test("the compatibility reader shows loading, an unreadable Flow, and the retried Overview", async () => {
  const { live } = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Recover the reader"]);
  const versions = new URL("versions", live.url).href;
  const assets = process.env.FLOW_READER_ASSETS ?? join(import.meta.dir, "../plugin/skills/flow-page/reader");
  for (const colorScheme of ["dark", "light"] as const) {
    const page = await browser.newPage({ colorScheme, viewport: { width: 880, height: 720 } });
    try {
      const response = Promise.withResolvers<void>();
      await page.route(live.url, route => route.fulfill({ path: join(assets, "index.html"), contentType: "text/html" }));
      await page.route(versions, async route => {
        await response.promise;
        await route.fulfill({ status: 503, body: "Unavailable" });
      });
      await page.goto(live.url);
      await page.getByRole("status").filter({ hasText: "Opening the page…" }).waitFor({ timeout: 5000 });
      const bar = page.getByRole("navigation", { name: "Flow navigation" });
      expect(await bar.getByRole("link").count()).toBe(0);
      expect(await bar.getByText("Flow page", { exact: true }).isVisible()).toBe(true);
      expect(await bar.getByText("opening", { exact: true }).isVisible()).toBe(true);
      await capture(page, `loading-${colorScheme}`);
      response.resolve();
      await page.getByRole("alert").filter({ hasText: /This page cannot be read.*503.*Unavailable/ }).waitFor({ timeout: 5000 });
      expect(await page.getByText(/server on your Mac is not running|flow-page bound/).count()).toBe(0);
      expect(await bar.getByRole("link").count()).toBe(0);
      expect(await bar.getByText("not available", { exact: true }).isVisible()).toBe(true);
      expect(await bar.getByText("opening", { exact: true }).count()).toBe(0);
      await capture(page, `unreadable-${colorScheme}`);
      await page.unroute(versions);
      await page.getByRole("link", { name: "Recover the reader", exact: true }).waitFor({ timeout: 5000 });
      expect(new URL(page.url()).hash).toBe("");
      await page.route(new URL("content", live.url).href, route => route.abort("connectionrefused"));
      await page.reload();
      const alert = page.getByRole("alert");
      await alert.getByText("flow-page bound", { exact: true }).waitFor({ timeout: 5000 });
      expect(await alert.innerText()).toContain("Its server on your Mac is not running.");
      expect(await bar.getByText("Recover the reader").isVisible()).toBe(true);
      expect(await page.getByText("Goal: Check the release before shipping.").isVisible()).toBe(true);
    } finally {
      await page.close();
    }
  }
});

test("a host outage leaves the Flow in place and replaces the status line until it reconnects", async () => {
  const { live } = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Reader connection states"]);
  const versions = new URL("versions", live.url).href;
  for (const theme of ["light", "dark"] as const) {
    const context = await browser.newContext({ colorScheme: theme, viewport: { width: 880, height: 720 } });
    try {
      const page = await context.newPage();
      await Promise.all([page.waitForResponse(versions, { timeout: 5_000 }), page.goto(live.url)]);
      const title = page.getByRole("link", { name: "Reader connection states" });
      const catchUp = page.getByLabel("Catch-up").getByText("Reviewing the change.");
      await title.waitFor({ timeout: 5_000 });
      await page.route(versions, route => route.abort());
      const notice = page.getByRole("status").filter({ hasText: "The page server stopped." });
      await notice.waitFor({ timeout: 5_000 });
      expect(await catchUp.isVisible()).toBe(false);
      expect(await page.getByLabel("Catch-up").getByRole("status").count()).toBe(1);
      expect(await title.isVisible()).toBe(true);
      await capture(page, `reconnecting/${theme}`);
      await page.unroute(versions);
      await notice.waitFor({ state: "hidden", timeout: 5_000 });
      await catchUp.waitFor({ state: "visible" });
      expect(await title.isVisible()).toBe(true);
    } finally { await context.close(); }
  }
});

test("an empty Stage says what the agent is doing, and empty Topics keep the Catch-up", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "prototype", "--title", "Choose a layout"]);
  const page = await browser.newPage({ viewport: { width: 880, height: 720 } });
  try {
    await page.goto(`${opened.live.url}#${opened.stage}`);
    await page.getByRole("navigation").getByText("Prototype", { exact: true }).waitFor({ timeout: 5000 });
    await page.getByLabel("Catch-up").getByText("Reviewing the change.", { exact: true }).waitFor({ timeout: 5000 });
    expect(await page.getByLabel("Catch-up").getByRole("status").innerText()).toBe("Reviewing the change. Nothing to read yet.");
    await capture(page, "empty-stage");
    await page.goto(`${opened.live.url}#topics`);
    await page.getByLabel("Catch-up").getByText("No topics yet.", { exact: true }).waitFor({ timeout: 5000 });
    expect(await page.getByRole("status").innerText()).toContain("The agent writes one when several questions depend on the same finding.");
    await capture(page, "empty-topics");
    expect(await page.getByLabel("Catch-up").getByText("Goal: Check the release before shipping.").isVisible()).toBe(true);
  } finally {
    await page.close();
  }
});

test("completed and reopened Flows keep lifecycle metadata, topic links, and compact context notes", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement-spec", "--title", "Checkout limits"]);
  const seeded = cli(["submit"], [
    { kind: "background", title: "Where the checkout cap applies", summary: "Each cart has its own cap.", sections: [{ heading: "Today", body: "A separate cap applies on each cart." }], sources: ["Checkout policy"] },
    { kind: "topic", ref: "cap", title: "Per-cart cap", summary: "The limit applies at checkout, including gift cards.", body: "Each cart has its own cap.", sources: ["Checkout policy"] },
    { kind: "result", ref: "limits", shape: "document", title: "Boundary checks", sections: [{ heading: "Cart sizes", blocks: [{ prose: "Five items pass. Six items block checkout." }] }] },
    { kind: "round", now: "The checkout policy sets one cap per cart.", questions: [{ ref: "scope", title: "Apply the cap to each cart?", brief: decisionBrief("the per-cart cap"), description: "Related carts may be checked out separately.", topics: ["cap"], terms: [{ term: "Cap", text: "The maximum number of items one cart can contain." }], results: ["limits"], needs: [{ need: "Read the boundary checks.", kind: "prose" }], options: [{ label: "Per cart", does: "Apply one cap to each cart.", gains: ["Predictable checkout"], costs: ["No shop-wide quota"] }] }] },
    { kind: "task", title: "Check the cart limit", state: "done", evidence: ["Checked one cart at the limit and one over."] },
    { kind: "end-state", requested: "none" },
  ]);
  cli(["submit"], [
    { kind: "answer", question: seeded.refs.scope, response: { status: "answered", picks: ["A"] } },
    { kind: "stage", state: "finished", result: "Review complete.", meaning: ["The recorded decisions apply."] },
  ]);
  cli(["close", "--flow", opened.flow]);
  for (const theme of ["light", "dark"] as const) {
    const context = await browser.newContext({ colorScheme: theme, viewport: { width: 880, height: 720 } });
    try {
      const page = await context.newPage();
      await page.goto(`${opened.live.url}#overview`);
      const overview = page.getByRole("region", { name: "Overview", exact: true });
      await page.getByLabel("Catch-up").getByText(/^Closed on \d+/).waitFor({ timeout: 5000 });
      expect(await page.getByLabel("Catch-up").getByRole("status").count()).toBe(1);
      await capture(page, `closed/${theme}`);
      await (await openReader(page)).getByText(/^closed /).waitFor();
      await page.keyboard.press("Escape");
      await page.locator('[id="overview:progress-row"]').click();
      await page.getByRole("region", { name: "Delivery observations and reports" }).getByText(/^Git(?: ·|$)/).waitFor();
      await page.getByRole("button", { name: /^Wanted end:/ }).click();
      expect(await page.getByRole("region", { name: "Authored progress" }).innerText()).toContain("Complete: every task is settled");
      await page.goto(`${opened.live.url}#topics`);
      expect(await page.getByText("Context and related notes", { exact: true }).count()).toBe(0);
      await stagesButton(page).click();
      await page.getByRole("dialog", { name: "Stages", exact: true }).getByRole("link", { name: /^Topics\b/ }).click();
      const topics = page.getByRole("region", { name: "Topic notes", exact: true });
      await topics.getByRole("heading", { name: "Per-cart cap", exact: true }).waitFor();
      expect(await page.getByLabel("Catch-up").getByText("Goal: Check the release before shipping.").isVisible()).toBe(true);
      await capture(page, `topics/${theme}`);
      expect(new URL(page.url()).hash).toBe("#topics");
    } finally { await context.close(); }
  }
  const reopened = cli(["reopen", "--for", "a repair", "--status", "Reviewing the change.", "--flow", opened.flow, "--skill", "implement", "--parent", opened.stage]);
  for (const theme of ["light", "dark"] as const) {
    const context = await browser.newContext({ colorScheme: theme, viewport: { width: 1280, height: 900 } });
    try {
      const page = await context.newPage();
      await page.goto(`${reopened.live.url}#overview`);
      await (await openReader(page)).getByText(/^reopened /).waitFor();
      await page.keyboard.press("Escape");
      await page.locator('[id="overview:progress-row"]').click();
      await page.getByRole("button", { name: /^Wanted end:/ }).click();
      expect(await page.getByRole("region", { name: "Authored progress" }).innerText()).toContain("Complete: every task is settled");
      await stagesButton(page).click();
      expect(await page.getByRole("dialog", { name: "Stages" }).getByRole("region", { name: "Agent working" }).getByRole("link", { name: /^Implement\b/ }).getAttribute("href")).toBe(`#${reopened.stage}`);
      await capture(page, `reopened/${theme}`);
    } finally { await context.close(); }
  }
});

test("Overview and Progress keep PR capitalized in the End state", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Open a review"]);
  cli(["submit"], [
    { kind: "task", title: "Verify the patch", state: "done", evidence: ["Verdict PASS"] },
    { kind: "end-state", requested: "open-pr", reached: "open-pr", evidence: ["Ready PR #1"] },
    { kind: "stage", state: "finished", result: "Review complete.", meaning: ["The recorded decisions apply."] },
  ]);
  const page = await browser.newPage();
  try {
    await page.goto(`${opened.live.url}#overview`);
    const progress = page.getByRole("button", { name: /^Progress/ });
    expect(await progress.innerText()).toContain("open PR");
    await progress.click();
    const end = await page.getByRole("button", { name: /^Wanted end:/ }).innerText();
    expect(end).toContain("Wanted end: open PR");
    expect(end).toContain("Open PR");
  } finally { await page.close(); }
});

test("the offline reader foundation keeps Catppuccin shell, navigation and diagrams under the host CSP", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Reader foundation"]);
  writeFileSync(join(root, "reader.mmd"), 'flowchart LR\n  reader["Read the Flow"] --> choice["Choose deliberately"]\n');
  const submitted = cli(["submit"], [
    { kind: "attachment", ref: "diagram", type: "mermaid", caption: "Read then choose", origin: "Foundation browser fixture", path: "reader.mmd", focus: ["choice"] },
    { kind: "task", ref: "build", title: "Build the reader foundation", state: "active" },
    { kind: "task", title: "Check keyboard navigation", state: "pending" },
    { kind: "end-state", requested: "commit" },
    { kind: "topic", ref: "spacing", title: "Compact spacing", summary: "The fixture records the chosen spacing.", body: "The bar and reading view use separate spacing.", sources: ["GLOSSARY.md"] },
    { kind: "round", now: "The compact reader is ready to compare with the proposed spacing.", questions: [{ ref: "choice", title: "Keep the compact reader?", brief: decisionBrief("the reader spacing"), description: "Read the Flow before choosing.", needs: [{ need: "Follow reading to choosing.", kind: "context-diagram" }], figures: [{ attachment: "diagram", kind: "context-diagram" }], options: [{ label: "Keep", does: "Keeps the reader compact", gains: ["Familiar reading"], costs: ["No larger spacing"] }] }] },
  ]);
  const context = await browser.newContext({ colorScheme: "light", viewport: { width: 1280, height: 900 } });
  try {
    await context.addInitScript(() => {
      (window as any).policyViolations = [];
      document.addEventListener("securitypolicyviolation", (e) => (window as any).policyViolations.push(`${e.violatedDirective}: ${e.blockedURI}`));
    });
    const page = await context.newPage();
    const outside: string[] = [], errors: string[] = [];
    const origin = new URL(opened.live.url).origin;
    page.on("request", (r) => { if (!r.url().startsWith("data:") && new URL(r.url()).origin !== origin) outside.push(r.url()); });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    const response = await page.goto(opened.live.url);
    const policy = response!.headers()["content-security-policy"]!;
    expect(policy).toContain("font-src 'self'");
    expect(policy).toMatch(/script-src 'self' 'sha256-/);
    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy.split("script-src")[1]!.split(";")[0]).not.toContain("'unsafe-inline'");
    const overview = page.getByRole("region", { name: "Overview", exact: true });
    const progressRow = overview.getByRole("button", { name: /^Progress/ });
    expect(await progressRow.getAttribute("aria-expanded")).toBe("false");
    expect(await overview.getByRole("region", { name: "Needs you · 1" }).isVisible()).toBe(true);
    expect(await page.getByRole("contentinfo").count()).toBe(0);
    const settings = await openReader(page);
    expect(await settings.getByText(`Revision ${submitted.revision}`, { exact: true }).isVisible()).toBe(true);
    await settings.getByRole("group", { name: "Color theme" }).waitFor();
    await page.keyboard.press("Escape");
    expect(await page.getByRole("link", { name: "Reader foundation", exact: true }).innerText()).toBe("Reader foundation");
    await progressRow.click();
    await overview.getByRole("button", { name: /^Wanted end:/ }).click();
    await overview.getByRole("region", { name: "Authored progress", exact: true }).getByText("1 active", { exact: false }).waitFor();
    expect(await overview.getByRole("region", { name: "Delivery observations and reports", exact: true }).isVisible()).toBe(true);
    await overview.getByText("First visit in this browser", { exact: false }).waitFor();
    await stagesButton(page).click();
    const stageList = page.getByRole("dialog", { name: "Stages" });
    expect(await stageList.getByRole("link", { name: /^Implement\b/ }).getAttribute("href")).toBe(`#${opened.stage}`);
    await stageList.getByRole("link", { name: "Topics" }).click();
    await capture(page, "overview-opened-disclosures");
    await page.getByRole("region", { name: "Topic notes" }).getByRole("heading", { name: "Compact spacing", exact: true }).waitFor();
    const authored = cli(["show"]);
    expect(authored.revision).toBe(submitted.revision);
    expect(authored.next).toEqual([submitted.refs.choice]);
    expect(authored.progress.complete).toBe(false);
    await page.goto(`${opened.live.url}#${submitted.refs.choice}`);
    await page.getByRole("img", { name: "Read then choose" }).locator("svg").waitFor();
    const drawing = await page.getByRole("img", { name: "Read then choose" }).locator("svg").elementHandle();
    const colors: Record<string, string> = {};
    for (const [label, expected] of [["Light", "#eff1f5"], ["Dark", "#1e1e2e"]]) {
      const settings = await openReader(page);
      const choice = settings.getByRole("button", { name: label, exact: true });
      await choice.click();
      expect(await bodyColor(page)).toBe(expected);
      expect(await choice.getAttribute("aria-pressed")).toBe("true");
      await page.keyboard.press("Escape");
      expect(await page.getByRole("heading", { name: "Keep the compact reader?", exact: false }).evaluate(el => {
        const css = getComputedStyle(el);
        const entry = getComputedStyle(el.closest("[data-reading]")!);
        return [css.fontSize, css.lineHeight, entry.paddingBlockStart, entry.paddingBlockEnd];
      })).toEqual(["18px", "24px", "14px", "16px"]);
      await page.mouse.move(0, 0);
      await page.evaluate(async () => { await Promise.all(document.getAnimations().map((animation) => animation.finished)); });
      colors[label!] = await drawing!.evaluate((el) => getComputedStyle(el.querySelector("text")!).fill);
      await capture(page, `${label!.toLowerCase()}-stage`);
      await page.getByRole("navigation", { name: "Flow navigation", exact: true }).locator('a[href="#overview"]').click();
      const progress = page.getByRole("region", { name: "Authored progress" });
      if (!(await progress.isVisible())) await page.locator('[id="overview:progress-row"]').click();
      await page.locator("#observations").waitFor();
      expect(await page.locator("#progress").innerText()).toContain("1 active");
      expect(await overview.getByRole("heading", { name: /Decided ·/ }).isVisible()).toBe(true);
      await capture(page, `${label!.toLowerCase()}-overview`);
      await stagesButton(page).click();
      await page.getByRole("dialog", { name: "Stages", exact: true }).getByRole("link", { name: /^Implement\b/ }).click();
      await page.getByRole("img", { name: "Read then choose" }).waitFor();
    }
    expect(colors.Light).not.toBe(colors.Dark);
    expect(await drawing!.evaluate((el) => el.isConnected)).toBe(true);
    await page.reload();
    await page.getByRole("button", { name: "Reader", exact: true }).waitFor();
    expect(await bodyColor(page)).toBe("#1e1e2e");
    await setReaderTheme(page, "System");
    expect(await bodyColor(page)).toBe("#eff1f5");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(() => getComputedStyle(document.documentElement).colorScheme === "dark");
    expect(await bodyColor(page)).toBe("#1e1e2e");
    for (const width of [320, 360, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await page.keyboard.press("n");
      expect(await page.evaluate(() => location.hash)).toBe(`#${submitted.refs.choice}`);
      await capture(page, `dark-${width}`);
    }
    expect(await page.evaluate(() => (window as any).policyViolations)).toEqual([]);
    expect(errors).toEqual([]);
    const css = await page.evaluate(() => [...document.styleSheets].flatMap(sheet => [...sheet.cssRules].map(rule => rule.cssText)).join("\n"));
    expect(css).not.toMatch(/pointer:\s*coarse|pointer-coarse/);
    if (proof) writeFileSync(join(proof, "browser-css.txt"), css);
    expect(outside).toEqual([]);
    const tokens = await page.locator("html").evaluate((el) => {
      const style = getComputedStyle(el);
      return Object.fromEntries(["--color-base", "--color-text", "--color-mauve"].map((key) => [key, style.getPropertyValue(key).trim()]));
    });
    if (proof) writeFileSync(join(proof, "runtime.json"), JSON.stringify({ policy, outside, errors, tokens, colors }, null, 2));
    for (const token of Object.values(tokens)) expect(token).not.toBe("");
  } finally { await context.close(); }
}, 120_000);

test("Overview distinguishes active work from Needs you in both themes", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Reader build"]);
  cli(["submit"], [
    { kind: "task", title: "Build reader assets", state: "active" },
    { kind: "check", name: "Run reader browser tests", outcome: "pending" },
    { kind: "pr", title: "Ship reader assets", url: "https://example.invalid/pull/42", state: "open" },
    { kind: "blocker", text: "Choose the release date." },
  ]);
  const paints: Record<string, Record<string, string | null>> = {};
  const blue: Record<string, string> = {};
  for (const colorScheme of ["light", "dark"] as const) {
    const context = await browser.newContext({ colorScheme, viewport: { width: 880, height: 900 } });
    try {
      const page = await context.newPage();
      await page.goto(opened.live.url);
      const overview = page.getByRole("region", { name: "Overview", exact: true });
      await overview.getByRole("button", { name: /^Progress/ }).click();
      const progress = overview.getByRole("region", { name: "Authored progress" });
      const reports = overview.getByRole("list", { name: "Pull requests and checks", exact: true });
      const rows = {
        active: progress.getByRole("button", { name: /^Build reader assets\b/ }),
        pending: reports.getByRole("listitem").filter({ hasText: "Run reader browser tests" }),
        open: reports.getByRole("button", { name: /^Ship reader assets\b/ }),
        waiting: page.getByRole("navigation", { name: "Flow navigation" })
          .getByRole("button", { name: /^Needs you\b/ }),
      };
      paints[colorScheme] = {};
      blue[colorScheme] = await page.evaluate(() => {
        const sample = document.createElement("span");
        sample.style.color = "var(--color-blue)";
        document.body.append(sample);
        const color = getComputedStyle(sample).color;
        sample.remove();
        return color;
      });
      for (const [state, row] of Object.entries(rows)) {
        await row.waitFor();
        paints[colorScheme][state] = await row.evaluate((el) => {
          const dot = el.querySelector(".state-dot");
          return dot ? getComputedStyle(dot).backgroundColor : getComputedStyle(el).color;
        });
      }
    } finally { await context.close(); }
  }
  expect(paints).toEqual({
    light: { active: blue.light, pending: "oklch(0.708 0.024 274.6)", open: blue.light, waiting: "oklch(0.501 0.1503 42.3)" },
    dark: { active: blue.dark, pending: "oklch(0.55 0.034 277.1)", open: blue.dark, waiting: "oklch(0.824 0.101 52.6)" },
  });
});

test("observed Progress gives open pull requests and passed and failed checks the authored state colors", async () => {
  const { live } = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Check the shipped reader"]);
  cli(["submit"], [
    { kind: "pr", title: "Reported PR", url: "https://example.invalid/pull/42", state: "open" },
    { kind: "check", name: "Reported tests", outcome: "passed", evidence: ["Reader tests exited 0."] },
    { kind: "check", name: "Reported lint", outcome: "failed", evidence: ["Lint exited 1."] },
  ]);
  for (const colorScheme of ["dark", "light"] as const) {
    const page = await browser.newPage({ colorScheme });
    try {
      const observations = {
        "code-host": { name: "Observed PR", state: "open", url: "https://example.invalid/pull/42" },
        ci: [{ name: "Observed tests", state: "passed" }, { name: "Observed lint", state: "failed" }],
      };
      await page.route(new URL("observations", live.url).href, route => route.fulfill({
        json: Object.fromEntries(Object.entries(observations).map(([kind, records]) => [kind, {
          status: "observed", provenance: { adapter: "http-json", source: "fixture" }, records: [records].flat(),
        }])),
      }));
      await page.goto(live.url);
      await page.getByRole("button", { name: /^Progress/ }).click();
      const reports = page.getByRole("list", { name: "Pull requests and checks", exact: true });
      for (const [suffix, state] of [["PR", "open"], ["tests", "passed"], ["lint", "failed"]]) {
        const button = reports.getByRole("button", { name: `Reported ${suffix} ${state} · reported by the agent`, exact: true });
        const paint = await button.locator(".state-dot").evaluate(dot => getComputedStyle(dot).backgroundColor);
        const row = reports.getByRole("listitem").filter({ hasText: new RegExp(`^Observed ${suffix}.*${state}$`) });
        await row.waitFor();
        const dot = row.locator(".state-dot");
        expect(await dot.count(), `${colorScheme} observed ${state} dot`).toBe(1);
        expect(await dot.evaluate(el => getComputedStyle(el).backgroundColor)).toBe(paint);
      }
    } finally { await page.close(); }
  }
});

test("a finished Stage neither requests nor counts items waiting in a sibling Flow", async () => {
  const project = join(root, "only-finished");
  mkdirSync(project);
  expect(Bun.spawnSync(["git", "init", "-q", project]).exitCode).toBe(0);
  cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Waiting for approval"], undefined, project);
  cli(["submit"], [{ kind: "blocker", text: "Confirm the launch window." }], project);
  const { live, stage } = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "prototype", "--title", "Standalone finished Stage"], undefined, project);
  cli(["submit"], [{ kind: "stage", state: "finished", result: "Review complete.", meaning: ["The recorded decisions apply."] }], project);
  const page = await browser.newPage();
  try {
    const reads: string[] = [];
    page.on("request", request => {
      if (["fetch", "xhr"].includes(request.resourceType())) reads.push(request.url());
    });
    await page.goto(`${live.url}#${stage}`);
    await openReader(page);
    await page.keyboard.press("Escape");
    expect(reads.some(url => url === new URL("versions", live.url).href)).toBe(true);
    expect(reads.filter(url => !url.startsWith(live.url))).toEqual([]);
    const bar = page.getByRole("navigation", { name: "Flow navigation" });
    expect(await bar.getByRole("link").allTextContents()).toEqual(["Standalone finished Stage"]);
    expect(await bar.getByRole("button", { name: /^Needs you/ }).count()).toBe(0);
  } finally { await page.close(); }
});

test("Flow lifecycle notices remain outside the Overview goal", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "explain", "--title", "Lifecycle notices"]);
  cli(["submit"], [{ kind: "stage", state: "finished", result: "Review complete.", meaning: ["The recorded decisions apply."] }]);
  const closed = cli(["close", "--flow", opened.flow]);
  const page = await browser.newPage();
  try {
    await page.goto(closed.live.url);
    const settings = await openReader(page);
    await settings.getByText(/^closed\b/i).waitFor();
    expect(await page.getByLabel("Catch-up").getByText("Goal: Check the release before shipping.").isVisible()).toBe(true);
    const reopened = cli(["reopen", "--for", "a repair", "--status", "Reviewing the change.", "--flow", opened.flow, "--skill", "explain"]);
    await settings.getByText(/^reopened\b/i).waitFor();
    expect(await settings.getByText(`Revision ${reopened.revision}`, { exact: false }).isVisible()).toBe(true);
    expect(await page.getByLabel("Catch-up").getByText("Goal: Check the release before shipping.").isVisible()).toBe(true);
  } finally {
    await page.close();
  }
}, 30_000);

test("the footer theme follows the system on first load and preserves an explicit theme on reload", async () => {
  const opened = cli(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "implement", "--title", "Reader theme preference"]);
  for (const [colorScheme, initialColor, picked, pickedColor] of [
    ["light", "#eff1f5", "dark", "#1e1e2e"],
    ["dark", "#1e1e2e", "light", "#eff1f5"],
  ] as const) {
    const context = await browser.newContext({ colorScheme });
    try {
      const page = await context.newPage();
      await page.goto(opened.live.url);
      const settings = await openReader(page);
      const system = settings.getByRole("button", { name: "System", exact: true });
      const theme = settings.getByRole("button", { name: new RegExp(`^${picked}$`, "i") });
      await system.waitFor();
      expect(await system.getAttribute("aria-pressed")).toBe("true");
      expect(await page.locator("html").getAttribute("data-theme")).toBe(colorScheme);
      expect(await bodyColor(page)).toBe(initialColor);
      await theme.click();
      expect(await bodyColor(page)).toBe(pickedColor);
      expect(await page.evaluate(() => localStorage.getItem("flow-reader:theme"))).toBe(picked);
      await page.reload();
      await openReader(page);
      await theme.waitFor();
      expect(await theme.getAttribute("aria-pressed")).toBe("true");
      expect(await page.locator("html").getAttribute("data-theme")).toBe(picked);
      expect(await bodyColor(page)).toBe(pickedColor);
    } finally { await context.close(); }
  }
});
