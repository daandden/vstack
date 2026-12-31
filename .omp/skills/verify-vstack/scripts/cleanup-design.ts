// Compares the Cleanup window of an isolated tern-verify run with one approved state: its texts, their order, and the
// shape of its rows. Sample names and counts, and the omp pane drawn on the left, are not compared.
//
//   TERN_VERIFY_HOME=<run>/data/home bun cleanup-design.ts <run> <state>
//
// Bring the window into the state first, with at least two rows in every count that the state names. The approved files
// come from VSTACK_DESIGN_BASELINES or the checkout's ignored .design-baseline/, and each must have its agreed SHA-256.
// Prints both line lists and exits 1 when they differ.
//
// A later ticket adds a state to STATES. When it adds a part to the window, it removes that part from LEFT_OUT.

import { join, resolve } from "node:path";

type Region = "main" | "dock" | "layer";
/** `list` names the state that supplies the list, when the approved file draws one that the window does not have yet. */
type State = { sha256: string; regions: Region[]; list?: string };

const STATES: Record<string, State> = {
  "4-old-files": { sha256: "7729e18d203de1ecd4720fd80c585919f948f53b83f5f58bfa5642469827eb27", regions: ["main", "dock", "layer"] },
  // The approved confirm step lies over the Checkouts list, which this window does not have yet.
  "5-confirm": { sha256: "7a71a280a7eceb3ce3284ecfd4c57396683bce9c977e0866eadad8da2a5e13c9", regions: ["dock", "layer"] },
  "6-result": { sha256: "7b597d38dea43a1dd7aac9bd45cddd0e44de6cf58efc1b284270c4d8c0a6a1c1", regions: ["main", "dock", "layer"] },
  // The approved file shows the closed Checkouts list. Its message, its hints, and its rows without tick boxes are compared.
  "9-session-ended": { sha256: "31366dd78ad0c78e283daddae5e792d6f71bc69ff5ff2c80f3eb219f86830d0c", regions: ["main", "dock", "layer"], list: "4-old-files" },
  "10-nothing-to-decide": { sha256: "b3b113d7f15afd22702bf7d9ced0ab169d3fdb64b61a1c8ebfa6f3d97f9cd30c", regions: ["main", "dock", "layer"] },
};

/** A line of either side. A row keeps its cells, because its names are samples. */
type Line = { kind: "text" | "status" | "tab" | "hint" | "button"; text: string } | { kind: "row"; tick: boolean; cells: string[] };

/** The checkout parts of the approved files that the window does not have yet. */
const LEFT_OUT = {
  line: (line: Line) => line.kind === "row"
    ? /^(Checkout you ticked|Proven safe, went during the scan)$/.test(line.cells.at(-1)!) || line.cells.length === 2 && !SIZE.test(line.cells[1]!)
    : line.kind === "tab" && line.text.startsWith("Checkouts ") || / were never compared with its repo\.$/.test(line.text),
  words: [/\d+ checkouts and (?=\d+ (old )?file rows)/, /\d+ checkouts, (?=\d+ old file rows)/, /Agents suggested the \d+ checkouts\. /, /\d+ proven safe checkouts were deleted\. /, / The \d+ deleted checkouts stay deleted\./],
};

const SIZE = /\d+(\.\d+)? [KMGT]?B/;
const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const samples = (text: string) => clean(text).replace(new RegExp(SIZE, "g"), "<size>").replace(/^\d+ [dh]$/, "<age>").replace(/\d+/g, "<n>");

/** The compared form: sample values become their type, and neighboring texts and equal rows become one line. */
function compared(lines: Line[]): string[] {
  const out: string[] = [];
  let last = "";
  for (const line of lines) {
    if (line.kind === "row") {
      const cells = line.cells.length === 3 ? [line.cells[0]!, "<name>", line.cells[0] === "Skipped" ? "<reason>" : samples(line.cells[2]!)]
        : line.cells.map(cell => SIZE.test(cell) || /^\d+ [dh]$/.test(cell) ? samples(cell) : "<name>");
      const row = `row${line.tick ? " with a tick box" : ""}: ${cells.join(" | ")}`;
      if (out.at(-1) !== row) out.push(row);
    } else {
      const text = samples(line.kind === "button" ? line.text.toLowerCase() : line.text);
      if (!text) continue;
      if (line.kind === "text" && last === "text") out[out.length - 1] += ` ${text}`;
      else out.push(`${line.kind}: ${text}`);
    }
    last = line.kind;
  }
  return out;
}

type Element = { classes: string[]; tick?: string | null; children: (Element | string)[] };
const VOID = new Set(["br", "img", "input", "hr", "meta", "link"]);

function parseBody(html: string): Element {
  const root: Element = { classes: [], children: [] };
  const open = [root];
  let drawing = 0;
  new HTMLRewriter().on("body *", {
    element(tag) {
      if (tag.selfClosing || VOID.has(tag.tagName)) return;
      const hidden = ["svg", "style", "script"].includes(tag.tagName);
      const element: Element = { classes: (tag.getAttribute("class") ?? "").split(/\s+/), tick: tag.getAttribute("data-tick"), children: [] };
      if (hidden) drawing++;
      if (!drawing) open.at(-1)!.children.push(element);
      open.push(element);
      tag.onEndTag(() => { open.pop(); if (hidden) drawing--; });
    },
    text(chunk) {
      if (!drawing) open.at(-1)!.children.push(decode(chunk.text));
    },
  }).transform(html);
  return root;
}
const decode = (text: string) => text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) =>
  ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " })[name]!);

const elements = (element: Element) => element.children.filter(child => typeof child !== "string");
const textOf = (node: Element | string): string => typeof node === "string" ? node : node.children.map(textOf).join(node.classes.includes("bt") || node.classes.includes("vt") ? " " : "");
const spaced = (element: Element): string => element.children.map(child => typeof child === "string" ? child : spaced(child)).join(" ");
function find(element: Element, name: string): Element | undefined {
  if (name.split(" ").every(part => element.classes.includes(part))) return element;
  for (const child of elements(element)) { const hit = find(child, name); if (hit) return hit; }
}

const KINDS: Record<string, "status" | "tab" | "hint" | "button"> = { bg: "status", vt: "tab", kh: "hint", bt: "button" };
const ROWS = ["sf", "so", "sr"];

function approvedLines(element: Element, layer: boolean): Line[] {
  const kind = element.classes.map(name => KINDS[name]).find(Boolean);
  if (kind) return [{ kind, text: clean(spaced(element)) }];
  const inner = elements(element);
  // In the confirm step a row is a name with its project, and a value.
  const sheetRow = layer && inner.length === 2 && typeof inner[0]!.children[0] === "string" && elements(inner[0]!).length === 1;
  if (sheetRow || element.classes.some(name => ROWS.includes(name))) {
    return [{ kind: "row", tick: !!element.tick && element.tick !== "none", cells: inner.filter(cell => !cell.classes.includes("tk")).map(cell => clean(textOf(cell))) }];
  }
  if (inner.length && inner.some(child => holdsLines(child, layer))) return inner.flatMap(child => approvedLines(child, layer));
  return [{ kind: "text", text: clean(spaced(element)) }];
}
function holdsLines(element: Element, layer: boolean): boolean {
  return approvedLines(element, layer).some(line => line.kind !== "text") || elements(element).some(child => holdsLines(child, layer));
}

async function approvedParts(state: State, region: Region): Promise<Element[]> {
  const checkout = resolve(import.meta.dir, "../../../..");
  const file = resolve(process.env.VSTACK_DESIGN_BASELINES ?? join(checkout, ".design-baseline"), `${state.sha256}.html`);
  const verified = Bun.spawnSync([process.execPath, join(checkout, "plugin/skills/doop/scripts/design-baseline.ts"), "verify", "--sha256", state.sha256, file], { stdout: "pipe", stderr: "pipe" });
  if (verified.exitCode !== 0) throw new Error(verified.stderr.toString());
  const pane = find(parseBody(await Bun.file(file).text()), "pane r")!;
  const part = find(pane, region === "main" ? "body" : region)!;
  return elements(part);
}
const holdsRows = (element: Element): boolean => element.classes.some(name => ROWS.includes(name)) || elements(element).some(holdsRows);
const tickedAs = (element: Element, tick: string): Element => ({
  ...element, tick: element.tick && tick, children: element.children.map(child => typeof child === "string" ? child : tickedAs(child, tick)),
});

async function approved(state: State, region: Region): Promise<Line[]> {
  let parts = await approvedParts(state, region);
  if (state.list && region === "main") {
    const list = (await approvedParts(STATES[state.list]!, region)).find(holdsRows)!;
    const ticks = (element: Element): string[] => [...(element.tick ? [element.tick] : []), ...elements(element).flatMap(ticks)];
    parts = parts.map(part => holdsRows(part) ? tickedAs(list, ticks(part).every(tick => tick === "none") ? "none" : "no") : part);
  }
  return parts.flatMap(child => approvedLines(child, region === "layer")).filter(line => !LEFT_OUT.line(line)).map(line =>
    line.kind === "row" ? line : { ...line, text: LEFT_OUT.words.reduce((text, words) => text.replace(words, ""), line.text) });
}

/** Tern's own parts, in document order. */
const PARTS = [
  ".sf-ov-title", ".sf-text", ".sf-badge", ".kit-tab-label", ".kit-tab-badge", ".sf-tbl-h", ".sf-tbl-row", ".sf-tbl-c",
  ".sf-card-head", ".sf-item-label", ".sf-item-detail", ".sf-item-value", ".sf-progress", ".sf-btn-label", ".sf-kbd",
];

function shown(run: string, region: Region): Line[] {
  const scope = `.sf-region.sf-${region}[data-surface="plugin.vstack-clean.window"]`;
  const read = Bun.spawnSync([join(import.meta.dir, "tern-verify"), "ctl", run, "tree", PARTS.map(part => `${scope} ${part}:not(.sf-tbl-probe *)`).join(",")], { stdout: "pipe", stderr: "pipe" });
  if (read.exitCode !== 0) throw new Error(read.stderr.toString() || read.stdout.toString());
  const lines: Line[] = [];
  const row = () => lines.at(-1) as Extract<Line, { kind: "row" }>;
  for (const { class: name, text = "" } of JSON.parse(read.stdout.toString()).nodes as { class: string; text?: string }[]) {
    const has = (part: string) => name.split(" ").includes(part);
    if (has("kit-tab-label")) lines.push({ kind: "tab", text });
    else if (has("sf-btn-label")) lines.push({ kind: "button", text });
    else if (has("kit-tab-badge") || has("sf-kbd")) (lines.at(-1) as { text: string }).text += ` ${text}`;
    else if (has("sf-tbl-row")) { if (!has("head")) lines.push({ kind: "row", tick: false, cells: [] }); }
    else if (has("sf-tbl-c")) { if (has("c-btn")) row().tick = true; else if (clean(text)) row().cells.push(clean(text)); }
    else if (has("sf-item-label")) lines.push({ kind: "row", tick: false, cells: [clean(text)] });
    else if (has("sf-item-detail")) row().cells[0] += ` ${text}`;
    else if (has("sf-item-value")) row().cells.push(clean(text));
    else if (has("sf-badge")) lines.push({ kind: "status", text });
    else if (has("sf-text") && /^(Space|↑↓|Tab|a|⏎|o) [a-z]/.test(clean(text)) && region === "main") lines.push({ kind: "hint", text });
    else lines.push({ kind: "text", text });
  }
  return lines;
}

const [run, name, ...extra] = process.argv.slice(2);
const state = STATES[name ?? ""];
if (!run || !state || extra.length) {
  process.stderr.write(`usage: bun cleanup-design.ts <run> <${Object.keys(STATES).join("|")}>\n`);
  process.exit(2);
}
let same = true;
const regions: Record<string, object> = {};
for (const region of state.regions) {
  const want = compared(await approved(state, region)), got = compared(shown(resolve(run), region));
  const matches = JSON.stringify(want) === JSON.stringify(got);
  same &&= matches;
  regions[region] = { matches, approved: want, window: got };
}
process.stdout.write(`${JSON.stringify({ state: name, same, regions }, null, 2)}\n`);
process.exit(same ? 0 : 1);
