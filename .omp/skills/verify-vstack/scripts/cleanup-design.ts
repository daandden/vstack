// Compares the Cleanup window of an isolated tern-verify run with one approved state: its texts, their order, and the
// shape of its rows. Sample names and counts, and the omp pane drawn on the left, are not compared.
//
//   TERN_VERIFY_HOME=<run>/data/home bun cleanup-design.ts <run> <state>
//
// Bring the window into the state first, with at least two rows in every count that the state names. The approved files
// come from VSTACK_DESIGN_BASELINES or the checkout's ignored .design-baseline/, and each must have its agreed SHA-256.
// Prints both line lists and exits 1 when they differ.
// The spec adds the paths below the yellow warning of 5-confirm, which the approved file does not have.

import { join, resolve } from "node:path";

type Region = "main" | "dock" | "layer";
type State = { sha256: string; regions: Region[]; under?: string };

const SCANNING = "f6196d8f00df841a5a961318acef11de2ba220408fa2be594f7a215c6e68a706";
const STATES: Record<string, State> = {
  "2-agents-looking": { sha256: "9e195941b1b2c3c5f1a8f24a5935efc27490847dac4c9b364fbd27aff69bb4d6", regions: ["main", "dock", "layer"] },
  "3-checkouts": { sha256: "d5f88fc4cdfc50636288d96ed155474b524645aa2b6f0a501290b4d486606906", regions: ["main", "dock", "layer"] },
  "1-scanning": { sha256: SCANNING, regions: ["main", "dock", "layer"] },
  "4-old-files": { sha256: "7729e18d203de1ecd4720fd80c585919f948f53b83f5f58bfa5642469827eb27", regions: ["main", "dock", "layer"] },
  // The spec adds this state: old files can be ticked while the checkout scan still runs.
  "4-old-files-while-scanning": { sha256: "7729e18d203de1ecd4720fd80c585919f948f53b83f5f58bfa5642469827eb27", regions: ["main", "dock", "layer"], under: SCANNING },
  "5-confirm": { sha256: "7a71a280a7eceb3ce3284ecfd4c57396683bce9c977e0866eadad8da2a5e13c9", regions: ["main", "dock", "layer"] },
  "6-result": { sha256: "7b597d38dea43a1dd7aac9bd45cddd0e44de6cf58efc1b284270c4d8c0a6a1c1", regions: ["main", "dock", "layer"] },
  "7-kept": { sha256: "1d907ca8a5a8b47829713927fcba1d4c0fb6b4b2e9b20e15398d464160652252", regions: ["main", "dock", "layer"] },
  "8-agent-failed": { sha256: "79d0c6b45131e3c8bfa5528ecb34b14871bca84f8e7393cb764810f74955834d", regions: ["main", "dock", "layer"] },
  "9-session-ended": { sha256: "31366dd78ad0c78e283daddae5e792d6f71bc69ff5ff2c80f3eb219f86830d0c", regions: ["main", "dock", "layer"] },
  "10-nothing-to-decide": { sha256: "b3b113d7f15afd22702bf7d9ced0ab169d3fdb64b61a1c8ebfa6f3d97f9cd30c", regions: ["main", "dock", "layer"] },
};

/** A line of either side. A row keeps its cells, because its names are samples. */
type Line = { kind: "text" | "status" | "tab" | "hint" | "button"; text: string } | { kind: "row"; tick: boolean; cells: string[] };

/** A path below the warning about files that were never compared. */
const ADDED = (line: Line) => line.kind === "text" && /^\S.*, \d+ files?, \d+(\.\d+)? [KMGT]?B$/.test(clean(line.text));

const ADVICE = /^(Remove|Keep|Looking|Not checked)$/;
/** The facts of the detail card in their order, with sample values. */
const FACTS: [fact: RegExp, sample: string][] = [
  [/Repo \S+/, "Repo <repo>"], [/Last used \d+ (hour|day)s? ago/, "Last used <age>"], [/Branch \S+/, "Branch <branch>"],
  [/Compared \S+ at [0-9a-f]{7}/, "Compared <commit>"], [/(Lost if you delete it) \S+ \S+ \d+ more files$/, "$1 <path> <path> <n> more files"],
];
const SIZE = /\d+(\.\d+)? [KMGT]?B/;
const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const samples = (text: string) => clean(text).replace(new RegExp(SIZE, "g"), "<size>").replace(/ files in \S+ were never/, " files in <name> were never").replace(/^\d+ [dh]$/, "<age>").replace(/\d+/g, "<n>");

/** What the last cell of a result or kept row says, without its sample names. */
function said(word: string, text: string): string {
  if (word === "Skipped") return "<reason>";
  return / branch(es)?$/.test(word) ? samples(text).replace(/^\S+/, "<branch>") : samples(text).replace(/^Task \S+/, "Task <name>");
}

/** The detail card with its samples replaced: the name before its advice, the agent's reason, and the facts. */
function withoutCardSamples(lines: Line[]): Line[] {
  const at = lines.findIndex((line, i) => line.kind === "status" && ADVICE.test(line.text) && i > 1);
  if (at < 1) return lines;
  const rest = lines.slice(at + 1), end = rest.findIndex(line => line.kind !== "text");
  let text = clean(rest.slice(0, end).map(line => (line as { text: string }).text).join(" "));
  if (/^(Remove|Keep)$/.test((lines[at] as { text: string }).text)) text = text.replace(/^.*? (?=Repo )/, "<reason> ");
  for (const [fact, sample] of FACTS) text = text.replace(fact, sample);
  return [...lines.slice(0, at - 1), { kind: "text", text: "<name>" }, lines[at]!, { kind: "text", text }, ...rest.slice(end)];
}

/** The compared form: sample values become their type, and neighboring texts and equal rows become one line. */
function compared(lines: Line[]): string[] {
  const out: string[] = [];
  let last = "";
  for (const line of withoutCardSamples(lines)) {
    if (line.kind === "row") {
      const cells = ADVICE.test(line.cells.at(-1)!) ? [...line.cells.slice(0, -1).map(() => "<name>"), "<advice>"]
        : line.cells.length === 3 ? [samples(line.cells[0]!), "<name>", said(line.cells[0]!, line.cells[2]!)]
        : line.cells.length === 2 && !SIZE.test(line.cells[1]!) ? ["<name>", "<left in it>"]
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

/** State 4 between the progress lines and the counts of state 1. */
async function approvedUnder(state: State, region: Region): Promise<Line[]> {
  const lines = await approved(state, region);
  if (!state.under) return lines;
  // No checkout can be ticked before its scan ends.
  if (region !== "main") return lines.map(line => line.kind === "text" ? { ...line, text: line.text.replace(/\d+ checkouts, /, "") } : line);
  const scanning = await approved({ ...state, sha256: state.under }, region);
  const isTab = (line: Line) => line.kind === "tab";
  const isStatus = (line: Line) => line.kind === "status";
  const isOldFiles = (line: Line) => line.kind === "tab" && line.text.startsWith("Old files ");
  return [
    ...lines.slice(0, lines.findIndex(isTab)),
    ...scanning.slice(scanning.findIndex(isStatus) + 1, scanning.findIndex(isTab)),
    ...scanning.filter(isTab).map(line => isOldFiles(line) ? lines.find(isOldFiles)! : line),
    ...lines.slice(lines.findLastIndex(isTab) + 1),
  ];
}

async function approved(state: State, region: Region): Promise<Line[]> {
  const checkout = resolve(import.meta.dir, "../../../..");
  const file = resolve(process.env.VSTACK_DESIGN_BASELINES ?? join(checkout, ".design-baseline"), `${state.sha256}.html`);
  const verified = Bun.spawnSync([process.execPath, join(checkout, "plugin/skills/doop/scripts/design-baseline.ts"), "verify", "--sha256", state.sha256, file], { stdout: "pipe", stderr: "pipe" });
  if (verified.exitCode !== 0) throw new Error(verified.stderr.toString());
  const pane = find(parseBody(await Bun.file(file).text()), "pane r")!;
  const part = find(pane, region === "main" ? "body" : region)!;
  return elements(part).flatMap(child => approvedLines(child, region === "layer"));
}

/** Tern's own parts, in document order. */
const PARTS = [
  ".sf-ov-title", ".sf-text", ".sf-badge", ".kit-tab-label", ".kit-tab-badge", ".sf-tbl-h", ".sf-tbl-row", ".sf-tbl-c",
  ".sf-card-head", ".sf-item-label", ".sf-item-detail", ".sf-item-value", ".sf-progress", ".sf-btn-label", ".sf-kbd", ".sf-kv-k", ".sf-kv-v",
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
  // A group without visible rows takes the cursor on its heading, which is a table row of one cell.
  return lines.map(line => line.kind === "row" && line.cells.length === 1 ? { kind: "text", text: line.cells[0]! } : line);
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
  const want = compared(await approvedUnder(state, region)), got = compared(shown(resolve(run), region).filter(line => region !== "layer" || !ADDED(line)));
  const matches = JSON.stringify(want) === JSON.stringify(got);
  same &&= matches;
  regions[region] = { matches, approved: want, window: got };
}
process.stdout.write(`${JSON.stringify({ state: name, same, regions }, null, 2)}\n`);
process.exit(same ? 0 : 1);
