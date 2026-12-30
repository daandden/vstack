// Run `bun /absolute/path/to/this/generate.mjs` from a clean checkout of the revision below
// after `bun install --frozen-lockfile`. SQLite's .dump preserves the release schema and JSON.
// New captures have new Flow ids and timestamps. The browser test uses slugs and local fragments.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const release = "952dba6281c9d3fb2bdad61f95a58d4bf3f6aac5";
if (execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim() !== release) throw new Error(`Use vstack 9.0.25 at ${release}`);
execFileSync("git", ["diff", "--quiet", "HEAD", "--", "plugin"]);
const scripts = join(process.cwd(), "plugin/skills/flow-page/scripts");
const { FlowStore } = await import(join(scripts, "store.ts"));
const { newFlow, openStage, contribute } = await import(join(scripts, "model.ts"));
const { capture } = await import(join(scripts, "assets.ts"));
const { learning } = await import(join(scripts, "learning.ts"));
const { migrateHistorical, parseHistorical } = await import(join(scripts, "migrate.ts"));

const root = realpathSync(mkdtempSync(join(tmpdir(), "old-flows-")));
const store = new FlowStore(join(root, "flow"));
const time = () => new Date().toISOString();
const start = (slug, title) => store.create(slug, (id, writer) => {
  const state = newFlow(id, slug, title, time());
  openStage(state, "research", undefined, time());
  writer.save(state);
  return id;
});
function submit(id, ...items) {
  return store.commit(id, (state, writer) => {
    const files = new Map();
    const receipt = contribute(state, state.stages.at(-1).id, { version: 1, items }, time(), {
      capture(path, type, where) {
        const { bytes, ...asset } = capture(path, type, [{ name: "project", dir: root }], root, where);
        files.set(asset.file, bytes);
        return asset;
      },
    });
    writer.save(state, files);
    return receipt.refs;
  });
}
const finish = { kind: "stage", state: "finished" };
const document = (title, heading, prose) => ({ kind: "result", shape: "document", title, sections: [{ heading, blocks: [{ prose }] }] });

async function shelves() {
  const id = start("shelves", "Plan the library shelves");
  const names = ["atlas", "poetry", "history", "travel", "music", "art", "fiction", "drama", "nature", "sport", "math", "film", "cooking", "craft", "law", "language", "puzzle", "reference", "garden", "design", "geography", "science"];
  const question = (name, again, reason) => ({
    ref: name, again, title: `Reserve a slot on the ${name} shelf?`, description: `The ${name} shelf has one spare slot.`,
    needs: [{ kind: "prose", need: `Compare space for new and existing ${name} books.` }],
    brief: { ask_reason: "taste", evidence_checked: `The ${name} catalogue lists eleven books.`, asked_again_because: reason,
      unblocks: `Print the ${name} labels.`, undo: `Reprint the ${name} labels.` },
    options: [
      { label: "Reserve the slot", does: `Leave space for a new ${name} book.`, gains: [`A new ${name} book fits.`], costs: [`Less room for the current ${name} collection.`], recommended: `We expect a new ${name} book.` },
      { label: "Use the slot", as_today: true, does: `Spread out the ${name} books.`, gains: [`The ${name} titles are easier to read.`], costs: [`The next ${name} book needs another shelf.`] },
    ],
  });
  const round = questions => ({ kind: "round", now: "The shelf counts are complete.", questions });
  const { slot } = submit(id,
    { kind: "background", title: "Shelf capacity", summary: "All shelves have the same width.", sections: [{ heading: "Space", body: "Each shelf holds twelve books." }], sources: ["Shelf plan"] },
    { kind: "topic", ref: "slot", title: "Slots", summary: "Books have separate slots.", body: "A slot holds one book.", sources: ["Shelf plan"] },
    { kind: "assumed", decision: "Label colour", pick: "Black ink", why: "The existing labels use black ink." },
    { kind: "assumed", decision: "Label numbers", pick: "Use the shelf number on each label.", why: "The catalogue uses shelf numbers." });
  const answers = {};
  for (let i = 0; i < names.length; i += 4) {
    const batch = names.slice(i, i + 4);
    const refs = submit(id, round(batch.map(name => ({ ...question(name), topics: [slot] }))));
    Object.assign(answers, refs);
    submit(id, ...batch.map(name => {
      const question = refs[name];
      if (name === "art") return { kind: "answer", question, response: { status: "answered", text: "The art books can stay together." }, reading: { outcome: "resolved", decision: "Use the spare slot.", basis: "Keep the whole collection together.", maps_to: "B" } };
      const status = { garden: "timed-out", design: "cancelled" }[name] ?? "answered";
      return { kind: "answer", question, response: { status, picks: ["A"] } };
    }));
    if (!i) submit(id, document("Note on the atlas shelf", "A. Reserve the slot", `[Q1](#${refs.atlas}) · Please keep the pocket atlas by the window.`));
  }
  const retry = submit(id, round([question("garden", answers.garden, "The first picker timed out."), question("design", answers.design, "The first picker was cancelled.")]));
  Object.assign(answers, retry);
  const { practice } = submit(id,
    ...Object.values(retry).map(question => ({ kind: "answer", question, response: { status: "answered", picks: ["B"] } })),
    { kind: "result", shape: "quiz", ref: "practice", title: "Shelf practice", questions: [{ ref: "size", prompt: "How many books fill a shelf?", answer: { number: 12 }, explanation: "Twelve books fill one shelf." }] },
    { kind: "close", decisions: names.map(name => ({ question: answers[name], text: ["garden", "design", "art"].includes(name) ? `Use the ${name} slot.` : `Reserve the ${name} slot.` })) }, finish);
  const response = await learning(store, id, new Request("http://localhost/learning", { method: "POST", body: JSON.stringify({ version: 1, attempts: [{ id: "shelf-practice", question: "size", result: practice, revision: 1, answer: "12" }] }) }));
  if (response.status !== 200) throw new Error(JSON.stringify(response.body));
}

function inventory() {
  const id = start("inventory", "Check the book count");
  const count = (prose, revises) => ({ ...document("East shelf count", "Books on display", `${prose} [@sheet]`), ref: "count", revises,
    citations: [{ ref: "sheet", source: "Morning count sheet" }], limitations: ["Only the east shelf was counted."], sources: ["Shelf register"] });
  const { count: original } = submit(id, count("The first count was nine."));
  submit(id, count("The second count was ten.", original));
  submit(id, count("The third count was eleven.", original));
  writeFileSync(join(root, "intake.mmd"), "flowchart LR\n  desk[Desk] --> cart[Cart] --> shelf[Shelf]\n");
  writeFileSync(join(root, "return.mmd"), "flowchart LR\n  slot[Return bin] --> desk[Desk]\n");
  const figure = (ref, caption) => ({ kind: "attachment", ref, type: "mermaid", path: `${ref}.mmd`, caption, origin: "Library plan" });
  submit(id,
    { kind: "result", shape: "comparison", title: "Moving books", alternatives: [{ ref: "box", name: "Box" }, { ref: "cart", name: "Cart" }], criteria: [{ ref: "trips", name: "Trips" }], assessments: [
      { alternative: "box", criterion: "trips", finding: "The box needs four trips." }, { alternative: "cart", criterion: "trips", finding: "The cart needs two trips." }], verdict: { outcome: "chosen", alternative: "cart", reason: "The cart takes fewer trips." } },
    { kind: "result", shape: "table", title: "Shelf totals", columns: ["Shelf", "Books"], rows: [{ cells: ["East shelf", "11"] }, { cells: ["West shelf", "8"] }] },
    figure("intake", "Intake route"), figure("return", "Return route"),
    { kind: "result", shape: "document", title: "Book routes", sections: [{ heading: "Routes", blocks: [{ figure: "intake" }, { figure: "return" }] }] }, finish);
  store.commit(id, (state, writer) => { openStage(state, "implement", undefined, time()); writer.save(state); });
  submit(id, { ...document("Corrected count", "Recount", "Ten books remain on display."), ref: "recount" },
    { kind: "corrects", target: original, replacement: "recount", reason: "The count included a book on loan." });
  submit(id,
    { kind: "task", title: "Count the books", state: "done", evidence: ["Both shelf totals were recorded."] },
    { kind: "task", ref: "labels", title: "Replace old labels" },
    { kind: "blocker", text: "The label printer is out of paper.", tasks: ["labels"] },
    { kind: "pr", title: "Update the library register", url: "https://example.invalid/pull/7", state: "open" },
    { kind: "check", name: "Check the shelf totals", outcome: "passed", evidence: ["The recount matches the register."] },
    { kind: "wayfinder", tickets: [{ id: "print", title: "Print labels", url: "https://example.invalid/issues/8", state: "frontier", blockers: [] }] },
    { kind: "result", shape: "review", title: "Check the label count", axes: [{ axis: "standards", status: "findings" }, { axis: "spec", status: "clean", reason: "All books have labels." }, { axis: "blast-radius", status: "clean", reason: "Other shelves are unaffected." }], entries: [
      { axis: "standards", title: "Duplicate labels", label: "Finding", location: "Shelf 3", blocking: true, impact: "Two books occupy the same slot.", action: "Print a new label.", evidence: "Two labels share a number." }] },
    { kind: "result", shape: "timeline", title: "Cart checks", entries: [{ title: "Counted the cart", outcome: "succeeded", detail: "The librarian checked the cart." }] },
    { kind: "result", shape: "metrics", title: "Cart capacity", workload: "Two trips", outcome: "All books fit", series: [{ ref: "cart", label: "Cart" }], measurements: [{ ref: "books", name: "Books moved", unit: "books", values: [{ series: "cart", value: 18 }] }] },
    { kind: "result", shape: "code", title: "Inventory totals", entries: [
      { file: "shelf.ts", line: 4, language: "ts", code: "const books = 10;\n" },
      { file: "count.ts", language: "ts", diff: "--- a/count.ts\n+++ b/count.ts\n@@ -1 +1 @@\n-const total = 19;\n+const total = 18;\n" }] },
    { kind: "result", shape: "prototype", title: "Try the cart", demo: { states: [{ name: "empty", label: "Empty cart" }, { name: "loaded", label: "Loaded cart" }], start: "empty", actions: [{ name: "load", label: "Load the cart", transitions: [{ from: ["empty"], to: "loaded" }] }] } });
  for (const { file } of store.read(id).attachments) {
    const target = join(import.meta.dir, "assets", file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(store.asset(id, file), target);
  }
}

function archive() {
  const page = parseHistorical([
    { type: "page", id: "page", title: "Archive" },
    { type: "stage", id: "plan", skill: "research", state: "in-progress", order: 1 },
    { type: "background", id: "bays", stage: "plan", title: "Library layout", summary: "The library has two bays.", sections: [{ heading: "Layout", body: "Both bays are open." }], sources: ["Floor plan"] },
    { type: "topic", id: "bay", title: "Bay", summary: "Shelf groups", body: "A bay is a group of shelves.", sources: ["Floor plan"] },
    { type: "report", id: "stock", stage: "plan", title: "Map count", shape: "ledger", entries: [{ id: "low", claim: "The lower bay holds four maps.", status: "confirmed", evidence: "Map count", missing_proof: "None", consequence: "Leave room for four.", question: "maps" }] },
    { type: "round", id: "location", stage: "plan", session: 1, round: 1, time: "2026-10-10T12:00:00Z" },
    { type: "question", id: "maps", round: "location", q: 1, title: "Where should the maps go?", description: "Choose a bay for the maps.", topics: ["bay"], options: [{ label: "A. Lower bay", does: "Keep maps low.", gains: ["Easy to reach"], costs: ["Less space for books"] }] },
    { type: "answer", question: "maps", picks: ["A"] },
    { type: "close", id: "summary", stage: "plan", session: 1, decisions: [{ question: "maps", text: "Keep maps in the lower bay." }] },
  ].map(row => JSON.stringify(row)).join("\n"));
  const id = store.create(page.slug, (id, writer) => {
    writer.save(migrateHistorical(page, id, "archive", time(), {}));
    return id;
  });
  submit(id, document("New labels", "Placement", "The labels now match the map shelf. See the [old count](#report-stock_low) and [choice](#q-maps)."), finish);
}

try {
  await shelves();
  inventory();
  archive();
  const dump = execFileSync("sqlite3", [join(root, "flow.db"), ".dump"]);
  writeFileSync(join(import.meta.dir, "flow.sql"), `-- vstack 9.0.25 at ${release}. Rebuild with generate.mjs.\n${dump}`);
} finally { rmSync(root, { recursive: true, force: true }); }
