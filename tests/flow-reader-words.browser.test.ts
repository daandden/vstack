import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { ENV } from "./support/fixture.ts";
import { card, cards, finish, option, picked, question, round } from "./support/flow-page-fixture.ts";

/**
 * Runs in the page. Two inline parts of one line need a space between them when a gap parts them on screen, or when both
 * sides of the join are a letter or a number. Padding of an inline box, such as `code`, is not a gap.
 */
function joinedWords() {
  const joins: string[] = [];
  const inline = (display: string) => display === "contents" || display.startsWith("inline");
  const range = document.createRange();
  const letter = (node: Text, at: number) => {
    range.setStart(node, at);
    range.setEnd(node, at + 1);
    return range.getBoundingClientRect();
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let last: Text | undefined;
  let space = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!(node instanceof Text)) {
      if (node instanceof HTMLBRElement) last = undefined;
      continue;
    }
    const parent = node.parentElement!;
    if (parent.closest("script, style, svg, [aria-hidden=true]") || !parent.checkVisibility({ visibilityProperty: true })) continue;
    if (!node.data.trim()) {
      space ||= !!node.data;
      continue;
    }
    if (last && !space && !/\s$/.test(last.data) && !/^\s/.test(node.data)) {
      let common = parent;
      while (!common.contains(last)) common = common.parentElement!;
      let sameFlow = true, padding = 0;
      for (const [from, side] of [[last.parentElement!, "end"], [parent, "start"]] as const) {
        for (let el = from; el !== common; el = el.parentElement!) {
          const style = getComputedStyle(el);
          sameFlow &&= inline(style.display);
          padding += parseFloat(style.getPropertyValue(`padding-inline-${side}`)) + parseFloat(style.getPropertyValue(`border-inline-${side}-width`));
        }
      }
      const before = letter(last, last.length - 1), after = letter(node, 0);
      const apart = before.top < after.bottom && after.top < before.bottom && after.left - before.right - padding > 1.5;
      const words = /[\p{L}\p{N}]$/u.test(last.data) && /^[\p{L}\p{N}]/u.test(node.data);
      if (sameFlow && (apart || words)) joins.push(`${last.data.slice(-30)}|${node.data.slice(0, 30)}`);
    }
    last = node;
    space = false;
  }
  return joins;
}

test("words that stand apart on a line have a space between them", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-reader-words-")));
  const socket = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = String(socket.port);
  socket.stop(true);
  const cli = (args: string[], ...items: object[]) => {
    const child = Bun.spawnSync([process.execPath, join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts"), ...args, "--home", join(root, "home"), "--session", "words", "--agent", "author"], {
      cwd: root, env: { ...ENV, HOME: join(root, "default"), VSTACK_FLOW_PORT: port },
      stdin: items.length ? Buffer.from(JSON.stringify({ version: 1, items })) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (child.exitCode) throw Error(child.stderr.toString());
    return JSON.parse(child.stdout.toString());
  };
  const browser = await chromium.launch();
  try {
    const opened = cli(["open", "--skill", "grill-me", "--title", "Words", "--goal", "Read every word.", "--status", "Comparing."]);
    const table = ["Plan", "Cost"];
    const { refs } = cli(["submit"],
      cards("cards", card("saved")),
      { kind: "result", ref: "table", shape: "table", title: "Costs", columns: [...table, { label: "State", type: "status" }], rows: [{ cells: ["Small", "Two days", "Passed"] }] },
      { kind: "result", ref: "document", shape: "document", title: "Plans", sections: [
        { heading: "Costs", blocks: [{ table: { columns: table, rows: [{ cells: ["Small", "Two days"] }] } }] },
        { heading: "Path", blocks: [{ language: "mermaid", code: 'block-beta\ncolumns 2\na["Ask<br/>in omp"] b["Read<br/>the page"] c["Pick<br/>one"] d["Build<br/>it"]\na-- "sent" -->b\nb-- "answered" -->c\nc-- "sent" -->d' }] },
      ] },
      { kind: "result", ref: "comparison", shape: "comparison", title: "Plans", alternatives: [{ ref: "small", name: "Small" }, { ref: "large", name: "Large" }], criteria: [{ ref: "cost", name: "Cost" }],
        assessments: [{ alternative: "small", criterion: "cost", finding: "Two days." }], verdict: { outcome: "chosen", alternative: "small", reason: "It costs less." } },
      { kind: "result", ref: "metrics", shape: "metrics", title: "Speed", workload: "30 runs", outcome: "One run is left.", series: [{ ref: "main", label: "main" }, { ref: "branch", label: "branch" }],
        measurements: [{ ref: "latency", name: "Latency", unit: "ms", chart: "line", values: [{ series: "main", points: [{ x: 1, y: 2 }, { x: 2, y: 3 }] }, { series: "branch", missing: "Not measured" }] }] },
      round(question("first", { results: ["cards/saved"], needs: [{ need: "Compare the costs.", kind: "comparison-table" }],
        table: { columns: table, rows: [{ cells: ["Small", "Two days"] }] },
        options: [option("Small", { recommended: "It costs less." }), option("Large")] }), question("second")));
    const read = cli(["open", "--flow", opened.flow, "--skill", "research", "--status", "Reading."]);
    const asked = cli(["submit"], round(question("third"))).refs.third;
    const summary = cli(["submit"], picked(asked, "A"), { kind: "close", ref: "summary", decisions: [{ question: asked, text: "Read it all." }] }, finish()).refs.summary;

    const problems = new Set<string>();
    for (const width of [880, 360]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(5000);
      const has = async (target: string, ...phrases: string[]) => {
        await page.goto("about:blank");
        await page.goto(`${opened.live.url}#${target}`);
        await page.waitForFunction(() => "flowReaderAgent" in window);
        const closed = page.locator("main button[aria-expanded=false]:visible");
        for (let depth = 0; depth < 4 && await closed.count(); depth++) {
          await closed.evaluateAll(buttons => { for (const button of buttons) (button as HTMLElement).click(); });
          await page.waitForTimeout(50);
        }
        if (target === refs.document && width === 880) await page.getByText("answered", { exact: true }).last().waitFor();
        const text = (await page.locator("main").textContent())!;
        for (const phrase of phrases) if (!text.includes(phrase)) problems.add(`${target} at ${width} px does not say "${phrase}"`);
        for (const join of await page.evaluate(joinedWords)) problems.add(`joined at ${width} px: ${join}`);
      };
      await has(refs.first, "Findings e1", "Small recommended", "Cost Two days", "Q2 Which second?");
      await has(refs.table, "Cost Two days", "State Passed");
      await has(refs.document, "Cost Two days", ...width === 880 ? ["sent answered"] : []);
      await has(refs.comparison, "Small Two days.", "Large not assessed");
      await has(refs.metrics, "missing Not measured");
      await has(summary, "Q1 Read it all.");
      await has(read.stage);
      await has("overview");
      await page.close();
    }
    expect([...problems]).toEqual([]);
  } finally {
    await browser.close();
    cli(["host", "stop"]);
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);
