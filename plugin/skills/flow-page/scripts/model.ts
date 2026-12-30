import { createHash } from "node:crypto";
import type { Learning } from "./learning.ts";
import { gradeAttempt } from "./quiz.ts";
import { parse as parseMermaid } from "pele";
import { linesOf, parseDiff, type Hunk } from "./code.ts";
import { progressHandlers, type Progress, type Task, PROGRESS_KINDS, type ProgressKind, type ProgressView, progressSnapshot, progressView } from "./progress.ts";
import { ASK_REASONS, type AskReason, CODE_ID, collecting, fields, isObj, list, listed, newId, type Obj, REF, refuse, reject, text, texts, validatedMap, VISUAL_KINDS } from "./fields.ts";
import { currentStop } from "./reader-attention.ts";
import { contractDiagnostics, contributionPath, ContributionRefusal, OUTCOMES, PROOF_OUTCOMES, REPAIRS, refusalDiagnostic, STAGE_MEANING, type Diagnostic } from "./contracts.ts";

export const SCHEMA = 1;
export const CONTRIBUTION_VERSION = 1;

export const STAGE_STATES = ["not-started", "in-progress", "finished"] as const;
export type StageState = (typeof STAGE_STATES)[number];
export type Stage = {
  id: string; skill: string; ticket?: string; parent?: string; state: StageState; order: number;
  opened?: string; finished?: string; status?: { sentence: string; verdict?: string };
  answers?: { through: string; result: string };
  result?: string; meaning?: string[]; stops?: SessionStop[];
};
/** omp closed the session that worked on a Stage. Ticket ids have no leading `#`. */
export type SessionStop = { time: string; by: "omp"; why: string; working: string[]; kept: string[]; continued?: string };
export type Round = { id: string; stage: string; n: number; seq: number; time: string; session?: number; now?: string };
export type VisualKind = keyof typeof VISUAL_KINDS;
export type ReaderNeed = { need: string; kind: VisualKind };
export type Figure = { id: string; kind?: Exclude<VisualKind, "prose">; problem?: "before" | "after" } & ({ text: string } | { html: string; css?: string; attachments?: string[] } | { attachment: string });
export type Option = { label: string; does: string; gains: string[]; costs: string[]; recommended?: string; as_today?: boolean; preview?: Figure };
export type Fact = { text: string; source: string };
export type Term = { term: string; text: string };
type DecisionBrief = { unblocks: string; undo: string; asked_again_because?: string; again_note?: string; no_recommendation?: string; no_as_today?: string; ask_reason?: AskReason; evidence_checked?: string };
export type Question = {
  id: string; stage: string; round: string; q: number; title: string; description: string; options: Option[];
  short_name?: string;
  multi?: boolean;
  clears?: string; bigger?: boolean;
  brief?: DecisionBrief;
  table?: { columns: string[]; rows: { cells: string[] }[] };
  again?: string; reopens?: string; reopened_by_answer?: string; reopened_by_message?: string; today?: Fact[]; terms?: Term[]; topics?: string[]; entries?: string[]; example?: string; figures?: Figure[]; needs?: ReaderNeed[];
};
const STATUSES = ["answered", "empty", "cancelled", "timed-out", "headless"] as const;
export type ResponseStatus = (typeof STATUSES)[number];
export type AskResponse = { status: ResponseStatus; picks?: string[]; text?: string; note_on?: string };
/** The agent's reading of words with no pick: they settle the decision, or they leave a part of it unresolved. */
const NON_CONSENT = ["question", "concern", "ambiguous"] as const;
export type NonConsent = (typeof NON_CONSENT)[number];
export type Reading = { outcome: "resolved"; decision: string; basis: string; maps_to?: string } | { outcome: NonConsent; unresolved: string };
type PickNote = { option: string; text: string; reading: string; images?: string[] };
export type Answer = { id?: string; question: string; time?: string; response?: AskResponse; notes?: PickNote[]; reading?: Reading; legacy?: { other?: string; note?: string; unanswered?: string } };
export type ReadingNote = { id: string; stage: string; question: string; time: string; reading: Reading };
export type AnswerState = "open" | "picked" | "written" | "resolved" | "unresolved";
export type Decision = { question: string; text: string; answer: AnswerState };
export type Close = { id: string; stage: string; seq: number; time?: string; decisions: Decision[]; assumed: string[]; extra?: string[] };
export type Assumed = { id: string; stage: string; decision: string; pick: string; why: string; example?: string };
export type Retirement = { question: string; reason: string; time?: string };
export type Section = { heading: string; body: string };
export type Background = { id: string; stage: string; title: string; summary: string; sections: Section[]; sources: string[]; figures?: Figure[]; jump?: string };
export type Topic = { id: string; stage?: string; title: string; summary: string; body: string; sources: string[]; charts?: BarChart[] };
const SHAPES = ["cards", "ledger", "table", "document", "prototype", "comparison", "metrics", "code", "timeline", "quiz", "script", "review"] as const;
export type Shape = (typeof SHAPES)[number];
const REVIEW_AXES = ["standards", "spec", "blast-radius"] as const;
const REVIEW_STATES = ["findings", "clean", "skipped", "unavailable", "blocked"] as const;
export type ReviewAxisName = (typeof REVIEW_AXES)[number];
export type ReviewStatus = (typeof REVIEW_STATES)[number];
type ReviewAxis = { axis: (typeof REVIEW_AXES)[number]; status: (typeof REVIEW_STATES)[number]; reason?: string };
type ReviewRow = ReviewAxis & { finding?: string; impact?: string; location?: string; blocking?: boolean; target?: string };
/** `changed` is the Flow revision that last changed a Result's header or an entry, which a focused revision checks. */
export type Entry = Record<string, unknown> & { id: string; changed: number };
/** One block of a Document section. Prose, list items, steps, and table cells can cite with `[@<citation ref>]`. */
export type Block = { prose: string } | { list: string[]; ordered: boolean } | { steps: { title: string; text: string }[] } | { code: string; language?: string; source?: string } | { figure: string } | { table: { columns: string[]; rows: { cells: string[] }[] } };
export type DocSection = { heading: string; blocks: Block[] };
export type DocumentBody = { sections: DocSection[]; citations: { ref: string; source: string }[]; limitations: string[]; sources: string[] };
/** Alternatives side by side on shared criteria. A pair with no assessment stays a gap. Refs are local to the Result. */
export type Alternative = { ref: string; name: string; summary?: string; attachments?: string[] };
export type Criterion = { ref: string; name: string; description?: string };
export type Assessment = { alternative: string; criterion: string; finding: string; evidence?: string; score?: number };
export const VERDICTS = ["chosen", "tie", "inconclusive"] as const;
export type ComparisonBody = {
  alternatives: Alternative[]; criteria: Criterion[]; assessments: Assessment[];
  max_score?: number; method?: string; limits?: string;
  verdict: { outcome: (typeof VERDICTS)[number]; alternative?: string; reason: string };
};
export type Uncertainty = { low: number; high: number; of: string } | { plusminus: number; of: string };
export type MetricPoint = { x: number; y: number };
export type Measured = { series: string; value?: number; points?: MetricPoint[]; samples?: number | number[]; uncertainty?: Uncertainty } | { series: string; missing: string };
export const MEASURE_VERDICTS = ["better", "worse", "no-difference", "inconclusive"] as const;
type Bar = ({ label: string; date?: never } | { date: string; label?: never }) & ({ value: number; missing?: never } | { missing: string; value?: never }) & { marked?: boolean };
type ChartFacts = { name: string; unit: string; note?: string; finding?: { title: string; detail?: string } };
export type BarChart = ChartFacts & { bars: Bar[] };
export type Measurement = ChartFacts & { ref: string; bars?: Bar[]; x_unit?: string; chart?: "line" | "scatter" | "histogram"; better?: "lower" | "higher"; verdict?: (typeof MEASURE_VERDICTS)[number]; values: Measured[] };
export type MetricsBody = { workload: string; environment?: string; outcome: string; series: { ref: string; label: string; baseline?: true }[]; measurements: Measurement[] };
/** Where a Result's content is canonically kept, and which revision of it the Result captured. */
export type Canonical = { file: string; root: string; sha256: string } | { commit: string } | { tracker: string; revision: string };
/** A demo value: a number, a yes/no flag, or a line of text, fixed in type by its initial value. */
export type DemoLiteral = number | boolean | string;
export const DEMO_OPS = ["eq", "ne", "lt", "le", "gt", "ge"] as const;
export type DemoOp = (typeof DEMO_OPS)[number];
/** A bounded condition over demo values. There is no other expression: nothing in a demo is evaluated as source code. */
export type Condition = { value: string; op: DemoOp; to: DemoLiteral } | { all: Condition[] } | { any: Condition[] } | { not: Condition };
export type Effect = { set: DemoLiteral } | { add: number } | { toggle: true };
export type Transition = { from?: string[]; when?: Condition; to?: string; set?: Record<string, Effect> };
/** A declarative state demo. An action takes its first transition that leaves the current state and whose condition
 *  holds; reset returns to `start` and every value's `initial`. The page keeps the demo's state in the browser only. */
export type Demo = {
  values: { name: string; label: string; initial: DemoLiteral }[];
  states: { name: string; label: string; description?: string }[];
  start: string;
  actions: { name: string; label: string; transitions: Transition[] }[];
};
export type QuizRule = { choice: string } | { text: string[]; case_sensitive: boolean } | { number: number; tolerance: number };
type QuizChoice = { ref: string; label: string; detail?: string };
export type Quiz = { questions: { ref: string; prompt: string; context?: string; explanation: string; choices?: QuizChoice[]; answer: QuizRule }[] };
export type TableColumn = string | { label: string; type?: "text" | "number" | "status" };
/** What a revision of a Result changed, and why. `repair` stands for `what` when a finding only got a new repair state. */
export type RevisionChange = { why: string; what?: string; added?: string; repair?: { entry: string; state: string }; title?: string; location?: string; diff?: string };
/** `revision` counts whole republications of the Result with `revises`; `captured` is when this one was submitted. */
export type Result = {
  id: string; stage: string; shape: Shape; title: string; summary?: string; columns?: TableColumn[]; entries: Entry[]; changed: number;
  axes?: ReviewAxis[];
  label?: string;
  proofs?: { title: string; summary?: string; entries: { tested: string; outcome: typeof PROOF_OUTCOMES[number]; failure: string; detail?: string; evidence?: string }[] };
  edit?: number;
  /** One for each edit in the contribution that made this revision. Revisions from before this fact was recorded have none. */
  changes?: RevisionChange[];
  rows?: { q: number; title: string; answer: string; detail: string }[];
  script?: { commands: string; leaves: string; worked: string; before?: string };
  document?: DocumentBody; demo?: Demo; artifact?: string; quiz?: Quiz; comparison?: ComparisonBody; metrics?: MetricsBody; attachments?: string[]; canonical?: Canonical; revision?: number; captured?: string; jump?: string;
};
export type Source = { id: string; text: string };
export const ATTACHMENT_TYPES = ["image", "video", "svg", "mermaid", "file", "trace", "evidence", "artifact"] as const;
export type AttachmentType = (typeof ATTACHMENT_TYPES)[number];
/** A typed attachment. `captured` ones hold stored bytes named by their sha256 `revision`; `unavailable` ones say why
 *  there are none; an `artifact` is a runnable thing that runs outside the page, at the `revision` its producer names.
 *  A `mermaid` attachment is diagram source that the reader renders with Pele; `focus` names its focal Mermaid ids.
 *  `caption` is the figure's one-line title and accessible name; `description` holds everything else about it. */
export type Attachment = {
  id: string; stage: string; type: AttachmentType; caption: string; description?: string; origin: string; time: string;
  availability: "captured" | "unavailable" | "external";
  revision?: string; file?: string; size?: number; name?: string; from?: { root: string; path: string };
  narrow?: ReturnType<Io["capture"]>;
  reason?: string; launch?: string; url?: string; focus?: string[];
  runtime?: "html" | "local-app" | "terminal";
  bundle?: { entry: string; files: { path: string; file: string; size: number }[] };
};
export type Io = {
  capture(path: string, type: AttachmentType, where: string, focus?: string[]): { revision: string; file: string; size: number; name: string; from: { root: string; path: string } };
  diagramSource(flow: string, file: string): string | undefined;
  /** The canonical file `path` names, resolved from the working directory, or from the named `root` when given. */
  canonical(path: string, where: string, root?: string): { file: string; root: string; sha256: string };
};
/** One explicit lifecycle change of the whole Flow. Retention counts from the latest close; nothing else moves it. */
export type Lifecycle = { event: "closed"; time: string; stopped?: { by: "user"; why: string; kept: string } } | { event: "reopened"; time: string; purpose?: string };

export type CorrectionEndpoint = { id: string; stage: string; revision: number; edit?: number; changed: number } & (
  { kind?: "result"; result: string } | { kind: "reading" | "background" | "topic" | "context" | "decision" | "assumed"; result?: never }
);
export type Correction = { id: string; stage: string; time: string; reason: string; target: CorrectionEndpoint; replacement: CorrectionEndpoint };
/** `title` names the endpoint for a reader: a Result by the corrected snapshot's title (with its entry), a question's reading, context, or summary decision by its Q number and attempt, and a Background, Topic, or Assumed pick by its title or decision. */
export type CorrectionLink = CorrectionEndpoint & { anchor: string; title: string };
export type CorrectionView = Omit<Correction, "target" | "replacement"> & { target: CorrectionLink; replacement: CorrectionLink; head: CorrectionLink };
export type CorrectionNotice = { correction?: CorrectionView; corrects: CorrectionView[] };
/** A ref kind a field accepts, named in diagnostics by `label`. */
type Wanted = { label: string; kinds: readonly string[] };
const RESULT_OR_ENTRY: Wanted = { label: "Result or Result entry", kinds: ["result", "result entry"] };
/** Where a correctable block lives: a block of its own (a Result, Result entry, Background, Topic, Assumed pick, or reading), a question's reading or context, or one question's close decision. */
export type EndpointKey = { kind: "block"; id: string } | { kind: "reading" | "context"; question: string } | { kind: "decision"; close: string; question: string };
/** The stored id of an endpoint, as Corrections and receipts record it. */
export const endpointId = (k: EndpointKey): string => k.kind === "block" ? k.id : k.kind === "decision" ? `${k.close}/${k.question}` : `${k.question}/${k.kind}`;
/** Reads a stored id that is not a Result entry; `undefined` when it has more than one scope. */
function endpointKey(id: string): EndpointKey | undefined {
  const [base, scope, ...rest] = id.split("/");
  if (rest.length) return undefined;
  if (scope === undefined) return { kind: "block", id };
  return scope === "reading" || scope === "context" ? { kind: scope, question: base! } : { kind: "decision", close: base!, question: scope };
}

type ReadingBlock = { id: string; kind: "background" | "topic" | "question" | "result" | "assumed" | "close" | "reading"; stage?: string };
type Publication = ReadingBlock & { position: number; publication: number };
type ReadingOrder = { historical: ReadingBlock[]; publications: Publication[] };

const MAP_STATES = ["resolved", "frontier", "blocked", "claimed", "out-of-scope"] as const;
export type WayfinderTicket = { id: string; title: string; url: string; state: (typeof MAP_STATES)[number]; blockers: string[]; now?: string; waits_for?: string };
/** `after` is the order of the last Stage open when `next` was recorded, so a Stage opened later can take a step's place. */
export type Plan = { next?: string[]; later?: string[]; after: number };
export type WayfinderMap = { stage: string; revision: number; tickets: WayfinderTicket[] };

function wayfinderTickets(o: Obj, where: string, waitsFor: (v: unknown, where: string) => string): WayfinderTicket[] {
  if (!Array.isArray(o.tickets)) refuse(where, "tickets must be an array, which may be empty");
  const tickets = (o.tickets as unknown[]).map((raw, i): WayfinderTicket => {
    const w = `${where}: ticket ${i + 1}`;
    const t = fields(raw, w, ["id", "title", "url", "state", "blockers"], ["now", "waits_for"]);
    const id = text(t, "id", w), title = text(t, "title", w), url = text(t, "url", w);
    if (!/^(?![a-z][a-z\d+.-]*:)(?!\/\/).+\.md$/i.test(url)) {
      try {
        if (!/^https?:\/\//i.test(url)) throw new Error();
        const parsed = new URL(url);
        if (!["https:", "http:"].includes(parsed.protocol)) throw new Error();
      } catch { refuse(w, "url must be an absolute http:// or https:// tracker link or a local .md ticket file path"); }
    }
    if (!MAP_STATES.includes(t.state as WayfinderTicket["state"])) refuse(w, `state must be ${listed(MAP_STATES)}`);
    if (!Array.isArray(t.blockers) || t.blockers.some((b) => typeof b !== "string" || !b.trim())) refuse(w, "blockers must be an array of ticket ids");
    const blockers = t.blockers as string[];
    if (new Set(blockers).size !== blockers.length) refuse(w, "duplicate blocker");
    if (blockers.includes(id)) refuse(w, "a ticket cannot block itself");
    return { id, title, url, state: t.state as WayfinderTicket["state"], blockers, ...(t.now !== undefined ? { now: text(t, "now", w) } : {}), ...(t.waits_for !== undefined ? { waits_for: waitsFor(t.waits_for, w) } : {}) };
  });
  const byId = new Map(tickets.map((t) => [t.id, t]));
  if (byId.size !== tickets.length) refuse(where, "duplicate ticket id");
  const dependents = new Map(tickets.map((t) => [t.id, [] as string[]]));
  const remaining = new Map(tickets.map((t) => [t.id, t.blockers.length]));
  for (const t of tickets) for (const b of t.blockers) {
    if (!byId.has(b)) refuse(where, `ticket ${t.id} names unknown blocker ${b}`);
    dependents.get(b)!.push(t.id);
  }
  const ready = tickets.filter((t) => !t.blockers.length).map((t) => t.id);
  for (let i = 0; i < ready.length; i++) for (const id of dependents.get(ready[i]!)!) {
    const left = remaining.get(id)! - 1;
    remaining.set(id, left);
    if (!left) ready.push(id);
  }
  if (ready.length !== tickets.length) refuse(where, "blockers contain a cycle");
  return tickets;
}

export type State = {
  schema: number;
  flow: { id: string; slug: string; title: string; goal?: string; created: string; crumb?: string };
  revision: number;
  next: Record<string, number>;
  seq: number;
  stages: Stage[];
  rounds: Round[];
  questions: Question[];
  answers: Answer[];
  closes: Close[];
  backgrounds: Background[];
  topics: Topic[];
  results: Result[];
  assumed: Assumed[];
  retirements: Retirement[];
  sources: Source[];
  /** Qualified lookup aliases such as `spec:267`, added and never removed. */
  aliases: string[];
  /** The latest contribution to each Stage, by Stage id, so a repeat of it returns its receipt instead of applying twice. */
  submissions: Record<string, { digest: string; revision: number; receipt: Receipt }>;
  attachments: Attachment[];
  /** Earlier revisions of republished Results, oldest first. */
  history: Result[];
  corrections?: Correction[];
  readings?: ReadingNote[];
  progress?: Progress;
  wayfinder?: WayfinderMap[];
  plan?: Plan;
  /** Closes and reopens, oldest first. A Flow with none, or whose latest is a reopen, is open. */
  lifecycle: Lifecycle[];
  reading: ReadingOrder;
  migrated?: { from: string; sha256: string; time: string; records: Record<string, unknown>[]; anchors: Record<string, string> };
};

/** Fills fields absent from earlier structured states. */
export function upgrade(s: State): State {
  s.attachments ??= [];
  s.history ??= [];
  s.lifecycle ??= [];
  s.corrections ??= [];
  s.readings ??= [];
  s.reading ??= retainedReading(s);
  return s;
}

export function retainedReading(s: State): ReadingOrder {
  const historical: ReadingBlock[] = [];
  for (const st of s.stages) {
    for (const [kind, blocks] of [
      ["background", s.backgrounds], ["result", s.results], ["assumed", s.assumed],
    ] as const) for (const b of blocks) if (b.stage === st.id) historical.push({ id: b.id, kind, stage: st.id });
    const items = [
      ...s.rounds.filter((r) => r.stage === st.id).map((r) => ({ seq: r.seq, blocks: s.questions.filter((q) => q.round === r.id).sort((a, b) => a.q - b.q).map((q): ReadingBlock => ({ id: q.id, kind: "question", stage: st.id })) })),
      ...s.closes.filter((c) => c.stage === st.id).map((c) => ({ seq: c.seq, blocks: [{ id: c.id, kind: "close" as const, stage: st.id }] })),
    ].sort((a, b) => a.seq - b.seq);
    historical.push(...items.flatMap((i) => i.blocks));
  }
  historical.push(...s.topics.map((t): ReadingBlock => ({ id: t.id, kind: "topic" })));
  return { historical, publications: [] };
}

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TICKET = /^#?[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const WHOLE: Record<string, string> = { document: "a Document", prototype: "a demo", comparison: "a Comparison", metrics: "a Metrics Result", quiz: "a Quiz", script: "a script" };
export type TimelineOutcome = (typeof OUTCOMES)[number];
const TIME = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;
function realTime(t: string): boolean {
  const m = t.match(TIME);
  if (!m) return false;
  const mo = Number(m[2]), d = Number(m[3]);
  const h = Number(m[4] ?? 0), mi = Number(m[5] ?? 0), sec = Number(m[6] ?? 0);
  const days = new Date(`${m[1]}-${m[2]}-01T00:00:00Z`);
  days.setUTCMonth(days.getUTCMonth() + 1, 0);
  const offset = t.match(/[+-](\d{2}):(\d{2})$/);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= days.getUTCDate() && h < 24 && mi < 60 && sec < 60 && (!offset || (Number(offset[1]) <= 23 && Number(offset[2]) < 60));
}
const LANGUAGE = /^[a-z0-9][a-z0-9+#.-]*$/i;
const CLAIM_STATES = ["confirmed", "cleared", "unproven"] as const;
export type ClaimState = (typeof CLAIM_STATES)[number];
/** A citation marker in Document prose or a list item. */
export const CITE = /\[@([a-z0-9][a-z0-9-]*)\]/g;
const LINK = /\[[^\]]*\]\(([^)\s]*)\)/g;
function safeLinks(t: string, where: string): string {
  for (const m of t.matchAll(LINK)) if (!/^(https?:\/\/|#)/i.test(m[1]!)) reject(where, `the link ${JSON.stringify(m[1])} uses an unsafe or unsupported scheme; links must start with https://, http://, or #`, ["https://", "http://", "#"]);
  return t;
}
const all = (xs: string[]) => (xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
export const letter = (i: number) => String.fromCharCode(65 + i);
const letterIndex = (s: string) => (/^[A-Z]$/.test(s) ? s.charCodeAt(0) - 65 : -1);
/** The full label, such as "B. Second", of the option a letter names. */
export function optionLabel(q: Question, l: string): string {
  const option = q.options[letterIndex(l)];
  if (!option) throw new Error(`${q.id} has no option ${JSON.stringify(l)}`);
  return option.label;
}

export function nowIso(d = new Date()): string {
  const off = -d.getTimezoneOffset();
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  const local = new Date(d.getTime() + off * 60_000).toISOString().slice(0, 19);
  return `${local}${off >= 0 ? "+" : "-"}${pad(off / 60)}:${pad(off % 60)}`;
}

export function slugOf(title: string): string {
  const words = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean).slice(0, 5);
  return words.length ? words.join("-") : "flow";
}


export function newFlow(id: string, slug: string, title: string, time: string): State {
  if (title.trim() === "") refuse("open", "--title must be non-empty");
  return {
    schema: SCHEMA, flow: { id, slug, title, created: time }, revision: 0, next: {}, seq: 0,
    stages: [], rounds: [], questions: [], answers: [], closes: [], backgrounds: [], topics: [], results: [], assumed: [], retirements: [], sources: [],
    aliases: [`folder:${id}`], submissions: {}, attachments: [], history: [], corrections: [], lifecycle: [], reading: { historical: [], publications: [] },
  };
}

export function openStage(s: State, skill: string, ticket: string | undefined, time: string, parent?: string): Stage {
  if (!SLUG.test(skill)) refuse("open", `--skill must be a skill name of lowercase letters, digits, and hyphens, got ${JSON.stringify(skill)}`);
  if (ticket !== undefined && !TICKET.test(ticket)) refuse("open", `--ticket must be a ticket id such as 269 or #269, got ${JSON.stringify(ticket)}`);
  if (closedAt(s) !== undefined) refuse("open", `Flow ${s.flow.id} is closed; continue it with reopen, which opens the new Stage`);
  if (parent !== undefined) stageOf(s, parent, "open: --parent");
  const stage: Stage = { id: newId(s, "stage"), skill, ticket, parent, state: "in-progress", order: s.stages.length + 1, opened: time };
  if (ticket === undefined) delete stage.ticket;
  if (parent === undefined) delete stage.parent;
  s.stages.push(stage);
  s.revision++;
  return stage;
}

export function stageOf(s: State, id: string, where: string): Stage {
  return s.stages.find((st) => st.id === id) ?? refuse(where, `Flow ${s.flow.id} has no Stage ${id}`);
}

/** When the Flow was closed, or undefined while it is open. */
export const closedAt = (s: State): string | undefined => (s.lifecycle.at(-1)?.event === "closed" ? s.lifecycle.at(-1)!.time : undefined);

/** Closes an open Flow whose Stages are all finished. */
export function closeFlow(s: State, time: string): void {
  if (closedAt(s) !== undefined) refuse("close", `Flow ${s.flow.id} is already closed, since ${closedAt(s)}`);
  const busy = s.stages.filter((st) => st.state !== "finished").map((st) => st.id);
  if (busy.length) refuse("close", `Flow ${s.flow.id} still has work in progress: finish Stage ${all(busy)} first`);
  s.lifecycle.push({ event: "closed", time });
  s.revision++;
}

export function stopFlow(s: State, why: string, kept: string, time: string): void {
  if (closedAt(s) !== undefined) refuse("stop", `Flow ${s.flow.id} is already closed, since ${closedAt(s)}`);
  s.lifecycle.push({ event: "closed", time, stopped: { by: "user", why, kept } });
  s.revision++;
}

function ticketWork(s: State, stage: Stage) {
  const id = (text: string) => text.replace(/^#/, "");
  const own = stage.ticket && id(stage.ticket);
  const named = <T extends { state: string }>(items: { id: string; item: T }[], state: T["state"]) => items.filter(({ item }) => item.state === state).map(({ id }) => id);
  const map = s.wayfinder?.at(-1);
  if (map?.stage === stage.id && map.tickets.length) {
    const tickets = map.tickets.map(item => ({ id: id(item.id), item }));
    const kept = named(tickets, "resolved");
    // Parallel ticket Stages share one map, so a claim on another ticket belongs to another session.
    if (own && tickets.some(t => t.id === own)) return { working: kept.includes(own) ? [] : [own], kept };
    return { working: named(tickets, "claimed"), kept };
  }
  const tasks = (s.progress?.tasks ?? []).flatMap(item => {
    const ticket = item.stage === stage.id && /(?<!\w)#\d+\b/.exec(item.title)?.[0];
    return ticket ? [{ id: id(ticket), item }] : [];
  });
  const active = named(tasks, "active");
  return { working: own && (!active.length || active.includes(own)) ? [own] : active, kept: named(tasks, "done") };
}

export function endSession(s: State, stage: Stage, time: string): boolean {
  if (closedAt(s) !== undefined || stage.state !== "in-progress" || currentStop(stage)) return false;
  (stage.stops ??= []).push({ time, by: "omp", why: "omp closed the session before the Stage was finished.", ...ticketWork(s, stage) });
  s.revision++;
  return true;
}

function markContinued(stage: Stage, time: string): boolean {
  const stop = currentStop(stage);
  if (stop) stop.continued = time;
  return !!stop;
}

export function continueSession(s: State, stage: Stage, time: string): boolean {
  const changed = markContinued(stage, time);
  if (changed) s.revision++;
  return changed;
}

/** Reopens a closed Flow with the new Stage that continues it, in one revision. Earlier Stages stay as they were. */
export function reopenFlow(s: State, skill: string, ticket: string | undefined, time: string, purpose: string, parent?: string): Stage {
  if (closedAt(s) === undefined) refuse("reopen", `Flow ${s.flow.id} is open; add a Stage to it with open --flow`);
  s.lifecycle.push({ event: "reopened", time, purpose });
  for (const stage of s.stages) markContinued(stage, time);
  return openStage(s, skill, ticket, time, parent);
}

export const ALIAS_KINDS = ["spec", "ticket", "branch", "run", "folder", "slug"];
const ALIAS_VALUE: Record<string, RegExp> = {
  spec: /^[A-Za-z0-9][A-Za-z0-9._/-]*$/,
  ticket: /^[A-Za-z0-9][A-Za-z0-9._/-]*$/,
  branch: /^[A-Za-z0-9._][A-Za-z0-9._/+@-]*$/,
  run: /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
  folder: SLUG,
  slug: SLUG,
};

/** `kind:value` in its stored form: a spec or ticket loses a leading `#`. Anything else is refused. */
export function parseAlias(raw: string): string {
  const at = raw.indexOf(":");
  const kind = at < 0 ? "" : raw.slice(0, at);
  if (!ALIAS_KINDS.includes(kind)) refuse("alias", `${JSON.stringify(raw)} is not a qualified alias; write <kind>:<value> with kind ${listed(ALIAS_KINDS)}, such as spec:267`);
  let value = raw.slice(at + 1);
  if (kind === "spec" || kind === "ticket") value = value.replace(/^#/, "");
  if (!ALIAS_VALUE[kind]!.test(value)) refuse("alias", `${JSON.stringify(raw)} has no valid ${kind} value`);
  return `${kind}:${value}`;
}

/** Every alias that finds `s`: the stored ones, its slug, and the ticket of each Stage. */
export function aliasesOf(s: State): string[] {
  const derived = [`slug:${s.flow.slug}`, ...s.stages.filter((st) => st.ticket).map((st) => `ticket:${st.ticket!.replace(/^#/, "")}`)];
  return [...new Set([...s.aliases, ...derived])];
}

/** Adds the aliases `s` does not have yet and returns them. A new alias is one revision; no new alias is none. */
export function addAliases(s: State, aliases: string[]): string[] {
  const have = new Set(aliasesOf(s));
  const added = [...new Set(aliases)].filter((a) => !have.has(a));
  if (added.length) {
    s.aliases.push(...added);
    s.revision++;
  }
  return added;
}

const optText = (o: Obj, k: string, where: string) => (o[k] === undefined ? undefined : text(o, k, where));
const optTexts = (o: Obj, k: string, where: string) => (o[k] === undefined ? undefined : texts(o, k, where));
function ref(o: Obj, where: string): string | undefined {
  if (o.ref === undefined) return undefined;
  if (typeof o.ref !== "string" || !REF.test(o.ref)) refuse(where, "ref must be lowercase letters, digits, and hyphens");
  if (CODE_ID.test(o.ref as string)) refuse(where, `ref ${o.ref} looks like an id the script assigns; choose another ref`);
  return o.ref as string;
}

export type Receipt = { refs: Record<string, string>; ask?: { questions: { id: string; question: string; options: { label: string }[]; multi?: boolean; recommended?: number }[] } };
type Submission = Receipt & { revision: number; repeated?: true; attempts?: Learning["attempts"] };
function formQuestion(q: Question) {
  const rec = q.options.findIndex(op => op.recommended !== undefined);
  return { id: q.id, question: `Q${q.q}. ${q.title}`, options: q.options.map(op => ({ label: op.label })), ...(q.multi !== undefined ? { multi: q.multi } : {}), ...(rec >= 0 ? { recommended: rec } : {}) };
}

const KINDS = ["background", "topic", "attachment", "result", "revise", "corrects", "assumed", "round", "answer", "quiz-attempt", "reading", "close", "retire", "stage", "goal", "status", "wayfinder", "plan", ...PROGRESS_KINDS] as const;
type ContributionKind = (typeof KINDS)[number];
type PlannedIds = { id?: string; entries?: string[]; questions?: string[] };
type ContributionHandler = { plan?: (o: Obj, where: string, ids: PlannedIds) => void; apply: (o: Obj, where: string, ids: PlannedIds) => void };

const stableJson = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(stableJson).join(",")}]` : isObj(v) ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(",")}}` : JSON.stringify(v);

/**
 * Applies `input` to Stage `stageId` of `s` in place, or throws a Refusal and leaves the caller to discard `s`.
 * A repeat of the Stage's latest contribution changes nothing and returns that contribution's receipt and revision.
 */
export function contribute(s: State, stageId: string, input: unknown, time: string, io: Io): Submission {
  const diagnostics = contractDiagnostics(input);
  if (diagnostics.some(d => !d.path.startsWith("$.items["))) throw new ContributionRefusal(diagnostics);
  const structural = [...diagnostics];
  const report = (error: unknown) => {
    const diagnostic = refusalDiagnostic(error, input);
    if (!structural.some(d => d.path === diagnostic.path)) diagnostics.push(diagnostic);
  };
  return collecting(report, () => applyContribution(s, stageId, input, time, io, diagnostics, report));
}

function applyContribution(s: State, stageId: string, input: unknown, time: string, io: Io, diagnostics: Diagnostic[], report: (error: unknown) => void): Submission {
  const env = fields(input, "contribution", ["version", "items"]);
  if (env.version !== CONTRIBUTION_VERSION) refuse("contribution", `version ${JSON.stringify(env.version)} is not supported; flow-page reads contribution version ${CONTRIBUTION_VERSION}`);
  const items = list(env, "items", "contribution");
  const stage = stageOf(s, stageId, "contribution");
  const digest = createHash("sha256").update(stableJson(input)).digest("hex");
  const last = s.submissions[stage.id];
  if (last?.digest === digest) return { ...last.receipt, revision: last.revision, repeated: true };
  if (stage.state === "finished") refuse("contribution", `Stage ${stage.id} is finished, so it takes no more content; open a new Stage to continue the Flow`);
  if (closedAt(s)) refuse("contribution", "the Flow is closed; reopen it in a new Stage before publishing a Correction");
  const rev = s.revision + 1;

  const published = new Set([...s.reading.historical, ...s.reading.publications].map((b) => b.id));
  const publish = (kind: ReadingBlock["kind"], id: string) => {
    if (published.has(id)) return;
    published.add(id);
    s.reading.publications.push({ id, kind, stage: stage.id, position: s.reading.publications.length + 1, publication: rev });
  };
  const refs: Record<string, string> = {};
  const kinds: Record<string, string> = {};
  const locations = new Map<string, string>();
  const claim = (r: string | undefined, id: string, kind: string, where: string) => {
    locations.set(id, contributionPath(input, where));
    if (r === undefined) return;
    if (refs[r] !== undefined) refuse(where, `ref ${r} is already used in this contribution`);
    refs[r] = id;
    kinds[r] = kind;
  };
  /** Resolves a ref of this contribution or a stored id to an id; `wanted` names the accepted kinds. */
  const resolve = (v: unknown, wanted: string | Wanted, where: string): string => {
    const { label, kinds: accepted } = typeof wanted === "string" ? { label: wanted, kinds: [wanted] } : wanted;
    if (typeof v !== "string" || v.trim() === "") refuse(where, `must name a ${label} by ref or id`);
    const key = v as string;
    if (refs[key] !== undefined) {
      if (!accepted.includes(kinds[key]!)) refuse(where, `ref ${key} names a ${kinds[key]}, not a ${label}`);
      return refs[key];
    }
    return key;
  };
  /** Resolves a Correction endpoint: any ref of this contribution, optionally scoped as `<ref>/<scope>`, or a stored id. */
  const resolveEndpoint = (v: unknown, where: string): string => {
    if (typeof v !== "string" || v.trim() === "") refuse(where, "must name a authored block by ref or id");
    const key = v as string;
    if (refs[key] !== undefined) return refs[key];
    const slash = key.indexOf("/");
    const base = slash < 0 ? key : key.slice(0, slash);
    return refs[base] !== undefined ? refs[base] + (slash < 0 ? "" : key.slice(slash)) : key;
  };

  const revised = new Set<string>();
  const nextEntry = new Map<string, number>();
  const newContent = new Set<string>();
  const authoredFigures: Figure[] = [];
  const firstNewQuestion = s.questions.length;
  const figure = (raw: unknown, id: string, where: string): Figure => {
    const o = fields(raw, where, [], ["attachment", "text", "kind", "problem"]);
    if (["attachment", "text"].filter((k) => o[k] !== undefined).length !== 1) refuse(where, "a figure needs exactly one of attachment or text");
    const kind = o.kind === undefined ? undefined : visualKind(o.kind, where);
    const f: Figure = { id, ...(kind ? { kind } : {}), ...(o.text === undefined ? { attachment: resolve(o.attachment, "attachment", where) } : { text: text(o, "text", where) }) };
    if (o.problem === "before" || o.problem === "after") f.problem = o.problem;
    authoredFigures.push(f);
    return f;
  };
  const receipt: Receipt = { refs };
  let attempts: Learning["attempts"] | undefined;
  const sentRounds = new Set<string>();
  const blanks: { index: number; round: string }[] = [];
  const ticketWaits: { id: string; where: string }[] = [];
  let rounds = 0;
  const handlers: Record<ContributionKind, ContributionHandler> = {
    "quiz-attempt": {
      apply(o, where) {
        const id = text(o, "question", where);
        (attempts ??= []).push(gradeAttempt(s, stage.id, id, text(o, "answer", where), time, where));
      },
    },
    goal: {
      apply(o, where) {
        if (s.flow.goal !== undefined) refuse(where, "the Flow already has a goal");
        s.flow.goal = text(o, "text", where);
      },
    },
    status: {
      apply(o, where) {
        stage.status = { sentence: text(o, "sentence", where), verdict: o.verdict === undefined ? undefined : text(o, "verdict", where) };
        if (o.answers !== undefined) {
          const answers = fields(o.answers, where, ["through", "result"]);
          const through = resolve(answers.through, "question", where);
          if (!s.questions.some(q => q.id === through && q.stage === stage.id) || !settled(answerState(s, through))) {
            refuse(where, `answers.through must name an answered question of this Stage, got ${through}`);
          }
          stage.answers = { through, result: text(answers, "result", where) };
        }
      },
    },
    wayfinder: {
      apply(o, where) {
        fields(o, where, ["kind", "tickets"]);
        const tickets = wayfinderTickets(o, where, (v, at) => {
          const id = resolve(v, { label: "question or blocker", kinds: ["question", "blocker"] }, at);
          ticketWaits.push({ id, where: at });
          return id;
        });
        (s.wayfinder ??= []).push({ stage: stage.id, revision: rev, tickets });
      },
    },
    plan: {
      apply(o, where) {
        const { next, later } = fields(o, where, ["kind"], ["next", "later"]) as { next?: string[]; later?: string[] };
        s.plan ??= { after: s.stages.length };
        if (next) Object.assign(s.plan, { next, after: s.stages.length });
        if (later) s.plan.later = later;
      },
    },
    background: {
      plan(o, where, ids) {
        claim(ref(o, where), (ids.id = newId(s, "background")), "background", where);
      },
      apply(o, where, ids) {
        fields(o, where, ["kind", "title", "summary", "sections", "sources"], ["figures", "ref"]);
        const other = s.backgrounds.find((b) => b.stage === stage.id);
        if (other) refuse(where, `Stage ${stage.id} already has ${other.id}; a Stage has one Background`);
        const sections = validatedMap(list(o, "sections", where), (sec, j) => {
          const sw = `${where}: section ${j + 1}`;
          const so = fields(sec, sw, ["heading", "body"]);
          return { heading: text(so, "heading", sw), body: text(so, "body", sw) };
        });
        const id = ids.id!;
        const figures = o.figures === undefined ? undefined : validatedMap(list(o, "figures", where), (f, j) => figure(f, `${id}-figure-${j + 1}`, `${where}: figure ${j + 1}`));
        s.backgrounds.push({ id, stage: stage.id, title: text(o, "title", where), summary: text(o, "summary", where), sections, sources: texts(o, "sources", where).map((t) => sourceId(s, t)), ...(figures ? { figures } : {}) });
        publish("background", id);
        newContent.add(id);
      },
    },
    topic: {
      plan(o, where, ids) {
        claim(ref(o, where), (ids.id = newId(s, "topic")), "topic", where);
      },
      apply(o, where, ids) {
        fields(o, where, ["kind", "title", "summary", "body", "sources"], ["ref", "charts"]);
        s.topics.push({ id: ids.id!, stage: stage.id, title: text(o, "title", where), summary: text(o, "summary", where), body: text(o, "body", where), sources: texts(o, "sources", where).map((t) => sourceId(s, t)),
          ...(o.charts !== undefined ? { charts: o.charts as BarChart[] } : {}) });
        publish("topic", ids.id!);
        newContent.add(ids.id!);
      },
    },
    attachment: {
      plan(o, where, ids) {
        claim(ref(o, where), (ids.id = newId(s, "attachment")), "attachment", where);
      },
      apply(o, where, ids) {
        s.attachments.push(parseAttachment(o, where, stage.id, ids.id!, time, io));
      },
    },
    result: {
      plan(o, where, ids) {
        let id: string;
        if (o.revises !== undefined) {
          const old = s.results.find((r) => r.id === o.revises) ?? refuse(where, `revises must name a Result published earlier by its id, got ${JSON.stringify(o.revises)}`);
          if (old.stage !== stage.id) refuse(where, `${old.id} belongs to Stage ${old.stage}; revise a Result from its own Stage, or publish a new Result here`);
          if (revised.has(old.id)) refuse(where, `${old.id} is already revised in this contribution`);
          revised.add(old.id);
          id = old.id;
        } else id = newId(s, "result");
        claim(ref(o, where), (ids.id = id), "result", where);
        const rows = Array.isArray(o.entries) ? o.entries : o.shape === "table" && Array.isArray(o.rows) ? o.rows : [];
        ids.entries = rows.map((e, j) => {
          const eid = `${ids.id}/e${j + 1}`;
          if (isObj(e)) {
            const r = ref(e, `${where}: entry ${j + 1}`);
            if (r !== undefined && typeof o.ref === "string") claim(`${o.ref}/${r}`, eid, "result entry", where);
          }
          return eid;
        });
      },
      apply(o, where, ids) {
        const r = parseResult(o, where, stage.id, ids.id!, ids.entries!, rev, (v, w) => resolve(v, "attachment", w), (t) => sourceId(s, t), io);
        if (r.shape === "review" && s.results.some((other) => other.stage === stage.id && other.shape === "review" && other.id !== r.id)) refuse(where, "a Stage has one authoritative review Result; revise the existing review instead");
        r.captured = time;
        const i = s.results.findIndex((x) => x.id === r.id);
        if (i < 0) {
          r.revision = 1;
          s.results.push(r);
          publish("result", r.id);
          newContent.add(r.id);
          for (const e of r.entries) newContent.add(`${r.id}/${e.id}`);
          return;
        }
        const old = s.results[i]!;
        if (r.canonical === undefined && old.canonical !== undefined) {
          if (!("file" in old.canonical)) return refuse(where, `${old.id} was captured from ${"commit" in old.canonical ? `commit ${old.canonical.commit}` : `${old.canonical.tracker} at ${old.canonical.revision}`}; give canonical again with the revision this one captures`);
          r.canonical = io.canonical(old.canonical.file, where, old.canonical.root);
        }
        r.revision = (old.revision ?? 1) + 1;
        r.changes = [parseChange(o, where)];
        s.history.push(old);
        s.results[i] = r;
      },
    },
    revise: {
      plan(o, where, ids) {
        const adds = o.add === undefined ? undefined : list(o, "add", where);
        if (adds && typeof o.result === "string" && !o.result.includes("/")) {
          const rid = kinds[o.result] === "result" ? refs[o.result]! : o.result;
          const r = s.results.find((x) => x.id === rid);
          if (r) {
            const next = nextEntry.get(rid) ?? Math.max(0, ...r.entries.map((e) => /^e\d+$/.test(e.id) ? Number(e.id.slice(1)) : 0)) + 1;
            ids.entries = adds.map((e, j) => {
              const eid = `${rid}/e${next + j}`;
              if (isObj(e)) {
                const er = ref(e, `${where}: entry ${j + 1}`);
                if (er !== undefined) claim(`${o.result}/${er}`, eid, "result entry", where);
              }
              return eid;
            });
            nextEntry.set(rid, next + adds.length);
          }
        }
      },
      apply(o, where, ids) {
        revise(s, o, where, stage.id, ids.entries, rev, time, resolve);
        for (const id of ids.entries ?? []) newContent.add(id);
      },
    },
    corrects: {
      apply(o, where) {
        fields(o, where, ["kind", "target", "replacement", "reason"]);
        const target = correctionEndpoint(s, resolveEndpoint(o.target, `${where}: target`), where);
        const replacement = correctionEndpoint(s, resolveEndpoint(o.replacement, `${where}: replacement`), where);
        const earlier = stageOf(s, target.stage, where);
        if (earlier.order >= stage.order || earlier.state !== "finished") refuse(where, "a Correction targets content of an earlier finished Stage");
        if (replacement.stage !== stage.id || !newContent.has(replacement.id)) refuse(where, "a Correction replacement must be new ordinary content published in this contribution");
        const relations = s.corrections ??= [];
        const overlap = (a: CorrectionEndpoint, b: CorrectionEndpoint) => a.id === b.id || (a.result !== undefined && a.result === b.result && (a.id === a.result || b.id === b.result));
        if (relations.some(c => overlap(c.target, target))) refuse(where, "conflicting successor: this target already has a Correction; correct its replacement instead");
        if (relations.some(c => overlap(c.replacement, replacement))) refuse(where, "the replacement already belongs to a Correction");
        if (relations.some(c => overlap(c.replacement, target) && c.replacement.id !== target.id)) refuse(where, "a later Correction must target the exact preceding replacement, not an overlapping Result or entry");
        const targetReading = readingAt(s, target.id), replacementReading = readingAt(s, replacement.id);
        if (target.kind === "reading" || replacement.kind === "reading") {
          const original = targetReading ?? refuse(where, "an answer reading is corrected only by a new reading of the same recorded answer");
          const updated = replacementReading ?? refuse(where, "an answer reading is corrected only by a new reading of the same recorded answer");
          if (original.question !== updated.question) refuse(where, "an answer reading is corrected only by a new reading of the same recorded answer");
          if (updated.reading.outcome === "resolved" && original.reading.outcome !== "resolved") refuse(where, "a Correction cannot turn an unresolved reading into consent; ask again to obtain a new answer");
          if (updated.reading.outcome === "resolved") refuse(where, "a Correction of a resolved reading only withdraws it: the replacement must be unresolved; ask again to obtain a different decision");
        }
        if (target.kind === "decision" || replacement.kind === "decision") {
          const question = (e: CorrectionEndpoint) => { const k = endpointKey(e.id); return k?.kind === "decision" ? k.question : undefined; };
          if (target.kind !== "decision" || replacement.kind !== "decision" || question(target) !== question(replacement)) refuse(where, "a close decision is corrected only by a new close decision for the same question");
        }
        relations.push({ id: newId(s, "correction"), stage: stage.id, time, reason: text(o, "reason", where), target, replacement });
      },
    },
    assumed: {
      plan(o, where, ids) {
        claim(ref(o, where), (ids.id = newId(s, "assumed")), "assumed pick", where);
      },
      apply(o, where, ids) {
        fields(o, where, ["kind", "decision", "pick", "why"], ["ref", "example"]);
        s.assumed.push({
          id: ids.id!, stage: stage.id, decision: text(o, "decision", where), pick: text(o, "pick", where),
          why: text(o, "why", where), example: optText(o, "example", where),
        });
        publish("assumed", ids.id!);
        newContent.add(ids.id!);
      },
    },
    round: {
      plan(o, where, ids) {
        if (Array.isArray(o.questions))
          ids.questions = o.questions.map((q, j) => {
            const qid = newId(s, "question");
            if (isObj(q)) claim(ref(q, `${where}: question ${j + 1}`), qid, "question", `${where}: question ${j + 1}`);
            return qid;
          });
      },
      apply(o, where, ids) {
        fields(o, where, ["kind", "now", "questions"]);
        if (++rounds > 1) refuse(where, "a contribution asks at most one round, because one round is one ask");
        const qs = list(o, "questions", where);
        const round: Round = { id: newId(s, "round"), stage: stage.id, n: Math.max(0, ...s.rounds.filter((r) => r.stage === stage.id).map((r) => r.n)) + 1, seq: ++s.seq, time, now: text(o, "now", where) };
        s.rounds.push(round);
        const parsed = validatedMap(qs, (q, j) => parseQuestion(q, `${where}: question ${j + 1}`, ids.questions![j]!, stage.id, round.id, resolve, figure));
        for (const [i, q] of parsed.entries()) {
          if (q.reopened_by_answer && !s.answers.some(a => a.question === q.reopened_by_answer && a.response?.status === "answered"))
            refuse(`${where}: question ${i + 1}`, "reopened_by_answer must name an earlier question with a submitted user answer", undefined, "reopened_by_answer");
        }
        refuseRepeatedQuestionText(parsed, where);
        assignQNumbers(s, parsed, stage.id, where);
        s.questions.push(...parsed);
        for (const q of parsed) publish("question", q.id);
        for (const q of parsed) newContent.add(endpointId({ kind: "context", question: q.id }));
        receipt.ask = { questions: parsed.map(formQuestion) };
        for (const q of parsed) for (const f of q.today ?? []) f.source = sourceId(s, f.source);
      },
    },
    answer: {
      apply(o, where, ids) {
        fields(o, where, ["kind", "question", "response"], ["reading", "notes"]);
        const qid = resolve(o.question, "question", `${where}: question`);
        const q = s.questions.find((x) => x.id === qid) ?? refuse(where, `question ${qid} does not exist`);
        if (q.stage !== stage.id) refuse(where, `question ${qid} belongs to Stage ${q.stage}, not the bound Stage ${stage.id}`);
        if (s.retirements.some(r => r.question === qid)) refuse(where, `question ${qid} is retired; ask it again with again`);
        if (s.answers.some((a) => a.question === qid)) refuse(where, `question ${qid} already has an answer; to reopen the decision, ask it again in a later round with again: ${qid}, which keeps this answer`);
        const response = parseResponse(o.response, `${where}: response`, q);
        const reading = parseReading(o.reading, `${where}: reading`, q, response);
        const notes = o.notes === undefined ? undefined : validatedMap(list(o, "notes", where), (raw, i) => {
          const at = `${where}: note ${i + 1}`;
          const note = fields(raw, at, ["option", "text", "reading"], ["images"]);
          const option = text(note, "option", at);
          if (response.status !== "answered" || !response.picks?.includes(option)) refuse(at, "a note must name an option the user picked");
          const images = optTexts(note, "images", at)?.map(id => resolve(id, "attachment", at));
          return { option, text: text(note, "text", at), reading: text(note, "reading", at), ...(images ? { images } : {}) };
        });
        if (response.status === "answered") sentRounds.add(q.round);
        if (response.status === "empty") blanks.push({ index: s.answers.length, round: q.round });
        s.answers.push({ question: qid, time, response, ...(reading ? { reading } : {}), ...(notes ? { notes } : {}) });
      },
    },
    reading: {
      plan(o, where, ids) {
        claim(ref(o, where), (ids.id = newId(s, "reading")), "reading", where);
      },
      apply(o, where, ids) {
        fields(o, where, ["kind", "question", "reading"], ["ref"]);
        const question = resolve(o.question, "question", where);
        const q = s.questions.find(q => q.id === question) ?? refuse(where, `question ${question} does not exist`);
        const response = s.answers.find(a => a.question === question)?.response ?? refuse(where, "a reading needs an existing recorded response");
        const reading = parseReading(o.reading, `${where}: reading`, q, response)!;
        (s.readings ??= []).push({ id: ids.id!, stage: stage.id, question, time, reading });
        newContent.add(ids.id!);
        publish("reading", ids.id!);
      },
    },
    close: {
      plan(o, where, ids) {
        claim(ref(o, where), (ids.id = newId(s, "close")), "close", where);
      },
      apply(o, where, ids) {
        fields(o, where, ["kind", "decisions"], ["extra", "ref"]);
        if (!Array.isArray(o.decisions)) refuse(where, "decisions must be a list of { question, text }, empty when the Stage asked nothing");
        const extra = optTexts(o, "extra", where);
        const latest = latestAsks(s, stage.id);
        const named = new Map<number, string>();
        const decisions = (o.decisions as unknown[]).map((d, j): Decision => {
          const dw = `${where}: decision ${j + 1}`;
          const dobj = fields(d, dw, ["question", "text"]);
          const qid = resolve(dobj.question, "question", dw);
          const q = s.questions.find((x) => x.id === qid) ?? refuse(dw, `question ${qid} does not exist`);
          if (q.stage === stage.id) {
            if (latest.get(q.q)?.id !== q.id) refuse(dw, `${qid} is not the latest ask of Q${q.q}; decide ${latest.get(q.q)!.id}`);
            if (named.has(q.q)) refuse(dw, `Q${q.q} already has a decision`);
            named.set(q.q, qid);
          } else if (!items.some(raw => isObj(raw) && raw.kind === "corrects" && resolveEndpoint(raw.replacement, dw) === endpointId({ kind: "decision", close: ids.id!, question: qid }))) {
            refuse(dw, `question ${qid} belongs to Stage ${q.stage}; a later close decision must be an atomic Correction replacement`);
          }
          if ((o.decisions as Obj[]).slice(0, j).some(d => resolve(d.question, "question", dw) === qid)) refuse(dw, `question ${qid} already has a decision`);
          return { question: qid, text: text(dobj, "text", dw), answer: answerState(s, qid) };
        });
        const missing = [...latest].filter(([n]) => !named.has(n)).map(([n, q]) => `Q${n} (${q.id})`);
        if (missing.length) refuse(where, `a close decides every latest ask of its Stage; ${all(missing)} ${missing.length === 1 ? "has" : "have"} no decision`);
        const assumed = visibleAssumed(s, stage.id).map((a) => a.id);
        if (decisions.length === 0 && assumed.length === 0 && extra === undefined) refuse(where, "a close with no decisions and no Assumed picks needs extra bullets");
        s.closes.push({ id: ids.id!, stage: stage.id, seq: ++s.seq, time, decisions, assumed, ...(extra ? { extra } : {}) });
        for (const d of decisions) newContent.add(endpointId({ kind: "decision", close: ids.id!, question: d.question }));
        publish("close", s.closes.at(-1)!.id);
      },
    },
    retire: {
      apply(o, where) {
        const question = resolve(o.question, "question", where);
        if (!questionActivity(s, [stage]).open.has(question)) refuse(where, `retire needs an open question of Stage ${stage.id}`);
        s.retirements.push({ question, reason: text(o, "reason", where), time });
      },
    },
    stage: {
      apply(o, where, ids) {
        fields(o, where, ["kind", "state", "result"], ["meaning", "retire"]);
        if (stage.finished) refuse(where, "a Stage can finish only once");
        if (o.state !== "finished") refuse(where, `a Stage moves only from in-progress to finished; ${JSON.stringify(o.state)} is not a transition from in-progress`, ["finished"], "state");
        const unresolved = [...questionActivity(s, [stage]).open.values()];
        const given = o.retire === undefined ? [] : validatedMap(list(o, "retire", where), (x, j) => {
          const rw = `${where}: retire ${j + 1}`;
          const r = fields(x, rw, ["question", "reason"]);
          return { question: resolve(r.question, "question", rw), reason: text(r, "reason", rw), rw };
        });
        given.forEach((g, j) => {
          if (!unresolved.some((q) => q.id === g.question)) refuse(g.rw, `${g.question} is not an unresolved latest ask of Stage ${stage.id}; retire lists only the questions the Stage leaves unresolved`);
          if (given.findIndex((x) => x.question === g.question) !== j) refuse(g.rw, `${g.question} is already retired in this item`);
        });
        const missing = unresolved.filter((q) => !given.some((g) => g.question === q.id)).map((q) => `Q${q.q} (${q.id})`);
        if (missing.length) refuse(where, `finishing Stage ${stage.id} retires its unresolved questions; give retire a reason for ${all(missing)}`);
        for (const g of given) s.retirements.push({ question: g.question, reason: g.reason, time });
        stage.state = "finished";
        stage.finished = time;
        stage.result = text(o, "result", where);
        stage.meaning = optTexts(o, "meaning", where);
      },
    },
    ...Object.fromEntries(PROGRESS_KINDS.map((kind) => {
      const handler = progressHandlers[kind];
      return [kind, {
        plan(o: Obj, where: string, ids: PlannedIds) {
          if (handler.update !== undefined && o[handler.update] === undefined) claim(ref(o, where), (ids.id = newId(s, kind)), kind, where);
        },
        apply(o: Obj, where: string, ids: PlannedIds) {
          handler.apply({ s, stage: stage.id, o, where, plannedId: ids.id, resolve, time, answered: id => settled(answerState(s, id)) });
        },
      }];
    })) as Record<ProgressKind, ContributionHandler>,
  };
  const planned = items.flatMap((raw, i) => {
    const kind = isObj(raw) ? raw.kind : undefined;
    const where = `item ${i + 1}${typeof kind === "string" ? ` (${kind})` : ""}`;
    try {
      if (typeof kind !== "string" || !KINDS.includes(kind as ContributionKind)) refuse(where, `kind must be ${listed(KINDS)}, got ${JSON.stringify(kind)}`);
      const o = raw as Obj;
      const ids: PlannedIds = {};
      const handler = handlers[kind as ContributionKind];
      handler.plan?.(o, where, ids);
      return [{ o, where, ids, handler }];
    } catch (error) {
      report(error);
      return [];
    }
  });
  for (const { o, where, ids, handler } of [...planned.filter(p => p.o.kind !== "corrects"), ...planned.filter(p => p.o.kind === "corrects")]) {
    try { handler.apply(o, where, ids); }
    catch (error) { report(error); }
  }
  for (const blank of blanks.reverse()) {
    if (sentRounds.has(blank.round)) s.answers.splice(blank.index, 1);
  }
  if (sentRounds.size && stage.state === "in-progress") {
    const latest = latestAsks(s, stage.id);
    const remaining = s.questions.filter(q => sentRounds.has(q.round) && latest.get(q.q)?.id === q.id
      && !s.retirements.some(r => r.question === q.id) && answerState(s, q.id) === "open");
    const hidden = receipt.ask && remaining.filter(q => !receipt.ask!.questions.some(asked => asked.id === q.id));
    if (hidden?.length) diagnostics.push({
      code: "invalid_value", path: `$.items[${items.findIndex(item => isObj(item) && item.kind === "round")}]`,
      message: `a new round cannot go beside answers that leave ${all(hidden.map(q => `Q${q.q}`))} blank, because the form would no longer ask ${hidden.length === 1 ? "it" : "them"}; submit the answers first, ask the questions left blank with that receipt's form, then publish this round`,
    });
    else if (remaining.length && !receipt.ask) receipt.ask = { questions: remaining.map(formQuestion) };
  }
  if (stage.finished && !stage.meaning && (
    s.assumed.some(a => a.stage === stage.id) ||
    s.closes.some(c => c.stage === stage.id && c.decisions.length) ||
    s.questions.some(q => q.stage === stage.id && settled(answerState(s, q.id)))
  )) {
    const index = items.findIndex(item => isObj(item) && item.kind === "stage");
    diagnostics.push({ code: "required_field", path: `$.items[${index}].meaning`, message: STAGE_MEANING });
  }
  if (!stage.status && planned.some(({ o }) => o.kind === "result" || o.kind === "revise") && !questionActivity(s, [stage]).open.size) {
    diagnostics.push({ code: "required_field", path: "$.items", message: "Publishing a Result without an open question needs a status item for this Stage." });
  }
  for (const id of newContent) {
    if (id.startsWith("reading-") && !s.corrections?.some(c => c.replacement.id === id)) diagnostics.push({ code: "invalid_reference", path: locations.get(id) ?? "$", message: "a standalone reading must be the replacement in a corrects relation in this contribution" });
  }
  for (const { id, where } of ticketWaits) if (!s.questions.some(q => q.id === id) && !s.progress?.blockers.some(b => b.id === id)) {
    diagnostics.push({ code: "invalid_reference", path: `${contributionPath(input, where)}.waits_for`, message: `waits_for must name a question or blocker of this Flow, got ${id}` });
  }
  for (const close of s.closes) for (const decision of close.decisions) {
    if (newContent.has(endpointId({ kind: "decision", close: close.id, question: decision.question }))) decision.answer = answerState(s, decision.question);
  }
  for (const f of authoredFigures) if ("attachment" in f) {
    const a = s.attachments.find((a) => a.id === f.attachment);
    if (a && (!["image", "svg", "mermaid"].includes(a.type) || a.availability !== "captured")) diagnostics.push({ code: "invalid_reference", path: locations.get(f.id) ?? "$", message: `attachment ${a.id} must be a captured image, SVG, or Mermaid figure`, allowed: "captured image, SVG, or Mermaid attachment" });
  }
  for (let i = firstNewQuestion; i < s.questions.length; i++) {
    const q = s.questions[i]!;
    const path = locations.get(q.id)!;
    if (q.clears && !s.progress?.blockers.some(b => b.id === q.clears)) diagnostics.push({
      path: `${path}.clears`, code: "invalid_reference", message: `blocker ${q.clears} does not exist; clears must name an open or resolved blocker`,
    });
    const diagrams = q.figures?.filter(f => f.kind === "option-diagram");
    if (!diagrams?.length) continue;
    const message = diagrams.length > 1 ? "use at most one option-diagram" : decidingFigure(s, diagrams[0]!, q.options.length, io);
    if (message) diagnostics.push({ path: `${path}.figures`, code: "invalid_value", message: `Rule 8: ${message}` });
  }
  checkLinks(s, (id, suffix, message, allowed) => {
    diagnostics.push({ code: "invalid_reference", path: (locations.get(id) ?? "$") + suffix, message, ...(allowed ? { allowed } : {}) });
  });
  if (diagnostics.length) throw new ContributionRefusal(diagnostics);
  markContinued(stage, time);
  s.revision = rev;
  s.submissions[stage.id] = { digest, revision: rev, receipt };
  return { ...receipt, revision: rev, attempts };
}

function sourceId(s: State, t: string): string {
  const found = s.sources.find((x) => x.text === t);
  if (found) return found.id;
  const src = { id: newId(s, "source"), text: t };
  s.sources.push(src);
  return src.id;
}

function parseResult(o: Obj, where: string, stage: string, id: string, entryIds: string[], rev: number, attachment: (v: unknown, where: string) => string, source: (t: string) => string, io: Io): Result {
  if (!SHAPES.includes(o.shape as Shape)) refuse(where, `shape must be ${listed(SHAPES)}, got ${JSON.stringify(o.shape)}`);
  const shape = o.shape as Shape;
  const table = shape === "table";
  const shared = ["ref", "summary", "attachments", "canonical", "revises", "change"];
  if (shape === "document" || shape === "code" || shape === "comparison" || table || shape === "timeline") shared.push("label");
  const head = (body: Partial<Result>): Result => ({
    id, stage, shape, title: text(o, "title", where), ...(o.summary !== undefined ? { summary: text(o, "summary", where) } : {}), entries: [], changed: rev, ...body,
    ...(o.attachments !== undefined ? { attachments: texts(o, "attachments", where).map((a) => attachment(a, `${where}: attachments`)) } : {}),
    ...(o.canonical !== undefined ? { canonical: parseCanonical(o.canonical, `${where}: canonical`, io) } : {}),
  });
  if (shape === "document") {
    fields(o, where, ["kind", "shape", "title", "sections"], [...shared, "citations", "limitations", "sources"]);
    return head({ ...(o.label !== undefined ? { label: text(o, "label", where) } : {}), document: parseDocument(o, where, attachment, source) });
  }
  if (shape === "prototype") {
    fields(o, where, ["kind", "shape", "title"], [...shared, "demo", "artifact", "rows"]);
    if (o.rows !== undefined) {
      const seen = new Set<number>();
      const rows = list(o, "rows", where).map((row, i) => {
        const w = `${where}: row ${i + 1}`;
        const item = fields(row, w, ["q", "title", "answer", "detail"]);
        const q = item.q as number;
        if (seen.has(q)) refuse(w, `Q${q} already has a row in this demo`);
        seen.add(q);
        return { q, title: text(item, "title", w), answer: text(item, "answer", w), detail: safeLinks(text(item, "detail", w), w) };
      });
      return head({ rows });
    }
    return head(o.demo !== undefined ? { demo: parseDemo(o.demo, `${where}: demo`) } : { artifact: attachment(o.artifact, `${where}: artifact`) });
  }
  if (shape === "comparison") {
    fields(o, where, ["kind", "shape", "title", "alternatives", "criteria", "assessments", "verdict"], [...shared, "max_score", "method", "limits"]);
    return head({ ...(o.label !== undefined ? { label: text(o, "label", where) } : {}), comparison: parseComparison(o, where, attachment) });
  }
  if (shape === "metrics") {
    fields(o, where, ["kind", "shape", "title", "workload", "outcome", "measurements"], [...shared, "series", "environment"]);
    return head({ metrics: parseMetrics(o, where) });
  }
  if (shape === "script") {
    fields(o, where, ["kind", "shape", "title", "commands", "leaves", "worked"], [...shared, "before"]);
    return head({ script: {
      commands: text(o, "commands", where), leaves: safeText(o, "leaves", where), worked: safeText(o, "worked", where),
      ...(o.before !== undefined ? { before: safeText(o, "before", where) } : {}),
    } });
  }
  if (shape === "quiz") {
    fields(o, where, ["kind", "shape", "title", "questions"], shared);
    return head({ quiz: parseQuiz(o, where) });
  }
  if (shape === "review") {
    fields(o, where, ["kind", "shape", "title", "axes", "entries"], [...shared, "proofs"]);
    if (!Array.isArray(o.entries)) refuse(where, "entries must be an array, empty when the review has no findings");
    const entries = (o.entries as unknown[]).map((e, j) => parseEntry(shape, undefined, e, `${where}: entry ${j + 1}`, entryIds[j]!.split("/")[1]!, rev, attachment));
    const axes = parseReviewAxes(o.axes, `${where}: axes`);
    checkReview(axes, entries, where);
    return head({ axes, entries, ...(o.proofs !== undefined ? { proofs: parseProofs(o.proofs, `${where}: proofs`) } : {}) });
  }
  fields(o, where, ["kind", "shape", "title", table ? "columns" : "entries", ...(table ? ["rows"] : [])], shared);
  const columns = table ? list(o, "columns", where).map((column, j): TableColumn => {
    if (typeof column === "string") return text({ label: column }, "label", `${where}: column ${j + 1}`);
    const c = fields(column, `${where}: column ${j + 1}`, ["label"], ["type"]);
    return { label: text(c, "label", `${where}: column ${j + 1}`), ...(c.type !== undefined ? { type: c.type as "text" | "number" | "status" } : {}) };
  }) : undefined;
  const entries = validatedMap(list(o, table ? "rows" : "entries", where), (e, j) => parseEntry(shape, columns, e, `${where}: ${table ? "row" : "entry"} ${j + 1}`, entryIds[j]!.split("/")[1]!, rev, attachment));
  return head({ ...(columns ? { columns } : {}), ...(o.label !== undefined ? { label: text(o, "label", where) } : {}), entries });
}

function parseQuiz(o: Obj, where: string): Quiz {
  const seen = new Set<string>();
  const questions = validatedMap(list(o, "questions", where), (raw, i) => {
    const w = `${where}: quiz question ${i + 1}`;
    const q = fields(raw, w, ["ref", "prompt", "answer", "explanation"], ["choices", "context"]);
    const name = text(q, "ref", w);
    if (!REF.test(name) || seen.has(name)) refuse(w, "ref must be unique lowercase letters, digits, and hyphens");
    seen.add(name);
    const a = fields(q.answer, `${w}: answer`, [], ["choice", "text", "case_sensitive", "number", "tolerance"]);
    if (["choice", "text", "number"].filter((k) => a[k] !== undefined).length !== 1) refuse(w, "answer needs exactly one of choice, text, or number");
    let answer: QuizRule;
    let choices: QuizChoice[] | undefined;
    if (a.choice !== undefined) {
      fields(a, w, ["choice"]);
      const names = new Set<string>();
      choices = validatedMap(list(q, "choices", w), (raw) => {
        const c = fields(raw, w, ["ref", "label"], ["detail"]);
        const name = text(c, "ref", w);
        if (!REF.test(name) || names.has(name)) refuse(w, "choice refs must be unique lowercase letters, digits, and hyphens");
        names.add(name);
        return { ref: name, label: safeText(c, "label", w), ...(c.detail !== undefined ? { detail: safeText(c, "detail", w) } : {}) };
      });
      if (choices.length < 2 || !names.has(text(a, "choice", w))) refuse(w, "answer must name one of at least two choices");
      answer = { choice: a.choice as string };
    } else {
      if (q.choices !== undefined) refuse(w, "choices require a choice answer");
      if (a.text !== undefined) {
        fields(a, w, ["text"], ["case_sensitive"]);
        if (a.case_sensitive !== undefined && typeof a.case_sensitive !== "boolean") refuse(w, "case_sensitive must be true or false");
        answer = { text: texts(a, "text", w), case_sensitive: a.case_sensitive === true };
      } else {
        fields(a, w, ["number"], ["tolerance"]);
        if (typeof a.number !== "number" || !Number.isFinite(a.number) || (a.tolerance !== undefined && (typeof a.tolerance !== "number" || !Number.isFinite(a.tolerance) || a.tolerance < 0))) refuse(w, "number must be finite and tolerance must be finite and nonnegative");
        answer = { number: a.number as number, tolerance: (a.tolerance as number | undefined) ?? 0 };
      }
    }
    return { ref: name, prompt: safeText(q, "prompt", w), explanation: safeText(q, "explanation", w), ...(q.context !== undefined ? { context: safeText(q, "context", w) } : {}), ...(choices ? { choices } : {}), answer };
  });
  return { questions };
}

function parseEntry(shape: Shape, columns: TableColumn[] | undefined, e: unknown, ew: string, id: string, changed: number, attachment: (v: unknown, where: string) => string): Entry {
  if (shape === "cards" || shape === "review") {
    const c = fields(e, ew, ["title", "label", "blocking", "impact", "action", "evidence", ...(shape === "review" ? ["axis", "location"] : [])], ["ref", ...(shape === "review" ? ["repair", "diff"] : [])]);
    if (typeof c.blocking !== "boolean") reject(ew, "blocking must be true or false", "boolean", "blocking")
    const card = { id, ...(c.ref ? { ref: c.ref } : {}), title: text(c, "title", ew), label: text(c, "label", ew), blocking: c.blocking, impact: text(c, "impact", ew), action: text(c, "action", ew), evidence: text(c, "evidence", ew), changed };
    if (shape === "cards") return card;
    if (!REVIEW_AXES.includes(c.axis as never)) reject(ew, `axis must be ${listed([...REVIEW_AXES])}`, REVIEW_AXES, "axis");
    if ((c.blocking || c.repair !== undefined) && !REPAIRS.includes(c.repair as never)) {
      reject(ew, `repair must be ${listed(REPAIRS)}`, REPAIRS, "repair");
    }
    if (c.diff !== undefined) {
      const parsed = parseDiff(text(c, "diff", ew));
      if (typeof parsed === "string") reject(ew, `diff: ${parsed}`, "unified diff", "diff");
    }
    return { ...card, axis: c.axis, location: text(c, "location", ew), ...(c.repair !== undefined ? { repair: c.repair } : {}), ...(c.diff !== undefined ? { diff: c.diff } : {}) };
  }
  if (shape === "ledger") {
    const c = fields(e, ew, ["claim", "status", "evidence", "missing_proof", "consequence"], ["ref"]);
    if (!CLAIM_STATES.includes(c.status as ClaimState)) reject(ew, `status must be ${listed(CLAIM_STATES)}`, CLAIM_STATES, "status")
    return { id, ...(c.ref ? { ref: c.ref } : {}), claim: text(c, "claim", ew), status: c.status, evidence: text(c, "evidence", ew), missing_proof: text(c, "missing_proof", ew), consequence: text(c, "consequence", ew), changed };
  }
  if (shape === "code") {
    const c = fields(e, ew, ["file"], ["ref", "line", "mark", "revision", "language", "code", "diff", "note"]);
    const file = text(c, "file", ew);
    if (/[\r\n]/.test(file)) reject(ew, "file must be one line, the path of the source file")
    if ((c.code === undefined) === (c.diff === undefined)) reject(ew, "needs exactly one of code or diff")
    if (c.language !== undefined && (typeof c.language !== "string" || !LANGUAGE.test(c.language))) reject(ew, "language must be a language name such as ts or python")
    const revision = optText(c, "revision", ew);
    if (revision !== undefined && /[\r\n]/.test(revision)) reject(ew, "revision must be one line, such as a commit hash")
    const body: Record<string, unknown> = {};
    if (c.code !== undefined) {
      body.code = text(c, "code", ew);
      if (c.line !== undefined && (!Number.isInteger(c.line) || (c.line as number) < 1)) reject(ew, "line must be a positive whole number, the source line of the first line of code")
      if (c.line !== undefined) body.line = c.line;
      if (c.mark !== undefined) {
        const first = (c.line as number | undefined) ?? 1;
        const last = first + linesOf(body.code as string).length - 1;
        if (!Number.isInteger(c.mark) || (c.mark as number) < first || (c.mark as number) > last) reject(ew, `mark must name one line of the excerpt (${first} to ${last})`, "line number", "mark");
        body.mark = c.mark;
      }
    } else {
      if (c.line !== undefined) reject(ew, "line goes with code; a diff's hunk headers give its lines")
      if (c.mark !== undefined) reject(ew, "mark goes with code, not a diff", "omit mark", "mark");
      const parsed = parseDiff(text(c, "diff", ew));
      if (typeof parsed === "string") reject(ew, `diff: ${parsed}`)
      body.diff = c.diff;
    }
    return {
      id, ...(c.ref ? { ref: c.ref } : {}), file, ...(revision !== undefined ? { revision } : {}), ...(c.language !== undefined ? { language: c.language } : {}), ...body,
      ...(c.note !== undefined ? { note: safeLinks(text(c, "note", ew), ew) } : {}), changed,
    };
  }
  if (shape === "timeline") {
    const c = fields(e, ew, ["title", "outcome"], ["ref", "time", "detail", "evidence", "attachments"]);
    if (isObj(c.outcome)) {
      const outcome = fields(c.outcome, `${ew}: outcome`, ["state", "text"]);
      if (outcome.state !== "picked" && !OUTCOMES.includes(outcome.state as TimelineOutcome)) reject(ew, "invalid outcome state");
      text(outcome, "text", `${ew}: outcome`);
    } else if (!OUTCOMES.includes(c.outcome as TimelineOutcome)) reject(ew, `outcome must be ${listed(OUTCOMES)}, got ${JSON.stringify(c.outcome)}`);
    const time = optText(c, "time", ew);
    if (time !== undefined && !realTime(time)) reject(ew, `time must be a real ISO 8601 date such as 2026-10-28, or a date-time with its offset such as 2026-10-28T10:05:00+07:00, got ${JSON.stringify(time)}; leave time out when it is not known`)
    const opt = (k: string) => (c[k] !== undefined ? { [k]: safeLinks(text(c, k, ew), ew) } : {});
    return {
      id, ...(c.ref ? { ref: c.ref } : {}), title: safeLinks(text(c, "title", ew), ew), outcome: c.outcome, ...(time !== undefined ? { time } : {}), ...opt("detail"), ...opt("evidence"),
      ...(c.attachments !== undefined ? { attachments: texts(c, "attachments", ew).map((a) => attachment(a, `${ew}: attachments`)) } : {}), changed,
    };
  }
  const c = fields(e, ew, ["cells"], ["ref"]);
  if (!Array.isArray(c.cells) || c.cells.length !== columns!.length || c.cells.some((x) => typeof x !== "string")) reject(ew, `cells must list ${columns!.length} strings, one per column`, `${columns!.length} strings, one per column`, "cells")
  return { id, ...(c.ref ? { ref: c.ref } : {}), cells: c.cells as string[], changed };
}

function parseProofs(raw: unknown, where: string): NonNullable<Result["proofs"]> {
  const proofs = fields(raw, where, ["title", "entries"], ["summary"]);
  const entries = list(proofs, "entries", where).map((raw, i) => {
    const at = `${where}: entry ${i + 1}`;
    const e = fields(raw, at, ["tested", "outcome", "failure"], ["detail", "evidence"]);
    const outcome = e.outcome as typeof PROOF_OUTCOMES[number];
    if (!PROOF_OUTCOMES.includes(outcome)) reject(at, `outcome must be ${listed(PROOF_OUTCOMES)}`, PROOF_OUTCOMES, "outcome");
    return {
      tested: text(e, "tested", at), outcome, failure: text(e, "failure", at),
      ...(e.detail !== undefined ? { detail: text(e, "detail", at) } : {}),
      ...(e.evidence !== undefined ? { evidence: text(e, "evidence", at) } : {}),
    };
  });
  return { title: text(proofs, "title", where), ...(proofs.summary !== undefined ? { summary: text(proofs, "summary", where) } : {}), entries };
}

function parseReviewAxes(raw: unknown, where: string): ReviewAxis[] {
  if (!Array.isArray(raw) || raw.length !== REVIEW_AXES.length) refuse(where, "must state Standards, Spec, and Blast radius exactly once");
  const axes = (raw as unknown[]).map((x, i): ReviewAxis => {
    const w = `${where}: axis ${i + 1}`;
    const a = fields(x, w, ["axis", "status"], ["reason"]);
    if (!REVIEW_AXES.includes(a.axis as never)) refuse(w, `axis must be ${listed([...REVIEW_AXES])}`);
    if (!REVIEW_STATES.includes(a.status as never)) refuse(w, `status must be ${listed([...REVIEW_STATES])}`);
    return { axis: a.axis as ReviewAxis["axis"], status: a.status as ReviewAxis["status"], ...(a.status !== "findings" ? { reason: text(a, "reason", w) } : a.reason !== undefined ? { reason: text(a, "reason", w) } : {}) };
  });
  if (new Set(axes.map((a) => a.axis)).size !== REVIEW_AXES.length) refuse(where, "must state each review axis exactly once");
  return REVIEW_AXES.map((axis) => axes.find((a) => a.axis === axis)!);
}

function checkReview(axes: ReviewAxis[], entries: Entry[], where: string): void {
  for (const a of axes) {
    const count = entries.filter((e) => e.axis === a.axis).length;
    if (a.status === "findings" && count === 0) refuse(where, `${a.axis} has findings status but no findings`);
    if (!["findings", "blocked"].includes(a.status) && count > 0) refuse(where, `${a.axis} is ${a.status}, so it cannot carry findings`);
  }
}

function revise(s: State, o: Obj, where: string, stage: string, entryIds: string[] | undefined, rev: number, time: string, resolve: (v: unknown, kind: string, where: string) => string): void {
  fields(o, where, ["kind", "result"], ["base", "set", "add", "change"]);
  if (o.set === undefined && o.add === undefined) refuse(where, "needs set, add, or both");
  if (typeof o.result !== "string") refuse(where, "result must name a Result as <result ref or id>, or an entry as <result ref or id>/<entry ref or id>");
  const [rname, ename] = (o.result as string).split("/", 2);
  const rid = resolve(rname, "result", `${where}: result`);
  const r = s.results.find((x) => x.id === rid) ?? refuse(where, `Result ${rid} does not exist`);
  if (r.stage !== stage) refuse(where, `Result ${rid} belongs to Stage ${r.stage}, not the bound Stage ${stage}`);
  const entry = ename === undefined ? undefined : (r.entries.find((e) => e.id === ename || e.ref === ename) ?? refuse(where, `Result ${rid} has no entry ${ename}`));
  const previous = structuredClone(r);
  const change = parseChange(o, where);
  if (o.set !== undefined) {
    if (!Number.isInteger(o.base) || (o.base as number) < 1 || (o.base as number) > s.revision) refuse(where, `set needs base, the Flow revision you read ${o.result} at (1 to ${s.revision}); show prints it as changed`);
    const base = o.base as number;
    const changed = entry ? entry.changed : r.changed;
    if (changed > base) refuse(where, `conflict: ${o.result} changed in revision ${changed}, after your base ${base}; read it again with show and resubmit your edit`);
    if (!isObj(o.set)) refuse(`${where}: set`, "must be an object of the fields to replace");
    const set = o.set as Obj;
    if (entry) {
      if (set.ref !== undefined) refuse(`${where}: set`, "ref is not a field here; an entry keeps its ref");
      const { id, changed: _, figures, ...content } = entry;
      const at = r.entries.indexOf(entry);
      r.entries[at] = { ...parseEntry(r.shape, r.columns, { ...content, ...set }, `${where}: set`, id, rev, (v, w) => resolve(v, "attachment", w)), ...(figures ? { figures } : {}) };
    } else {
      fields(set, `${where}: set`, [], ["title", "summary", ...(r.shape === "review" ? ["axes", "proofs"] : [])]);
      if (set.title !== undefined) r.title = text(set, "title", `${where}: set`);
      if (set.summary !== undefined) r.summary = text(set, "summary", `${where}: set`);
      if (set.axes !== undefined) r.axes = parseReviewAxes(set.axes, `${where}: set: axes`);
      if (set.proofs !== undefined) r.proofs = parseProofs(set.proofs, `${where}: set: proofs`);
      r.changed = rev;
    }
  } else if (o.base !== undefined) refuse(where, "base goes with set; add appends entries without one");
  if (o.add !== undefined) {
    if (entry) refuse(where, "add appends entries to a Result; name the Result, not an entry");
    if (WHOLE[r.shape]) refuse(where, `${rid} is ${WHOLE[r.shape]}, which has no entries; publish its next revision with revises`);
    if (entryIds === undefined) refuse(where, `add appends to a Result from an earlier contribution; put new entries of ${o.result} in its result item`);
    const adds = list(o, "add", where);
    r.entries.push(...adds.map((e, j) => parseEntry(r.shape, r.columns, e, `${where}: add ${j + 1}`, entryIds![j]!.split("/")[1]!, rev, (v, w) => resolve(v, "attachment", w))));
  }
  if (r.shape === "review") checkReview(r.axes!, r.entries, where);
  if (entry && change.what === undefined && change.added === undefined) change.repair = { entry: entry.id, state: (o.set as Obj).repair as string };
  if ((previous.edit ?? previous.changed) !== rev) {
    s.history.push(previous);
    r.changes = [];
  }
  (r.changes ??= []).push(change);
  r.edit = rev;
  r.captured = time;
}

function parseChange(item: Obj, itemWhere: string): RevisionChange {
  if (item.change === undefined) refuse(itemWhere, "needs change", undefined, "change");
  const where = `${itemWhere}: change`;
  const o = fields(item.change, where, ["why"], ["what", "added", "title", "location", "diff"]);
  const diff = optText(o, "diff", where);
  const parsed = diff === undefined ? undefined : parseDiff(diff);
  if (typeof parsed === "string") reject(where, `diff: ${parsed}`, "unified diff", "diff");
  const optional = (key: "what" | "added" | "title" | "location") => o[key] === undefined ? {} : { [key]: safeText(o, key, where) };
  return { why: safeText(o, "why", where), ...optional("what"), ...optional("added"), ...optional("title"), ...optional("location"), ...(diff === undefined ? {} : { diff }) };
}

function optionLetter(q: Question, p: string, where: string): string {
  if (letterIndex(p) < 0 || letterIndex(p) >= q.options.length) refuse(where, `question ${q.id} has no option ${JSON.stringify(p)}; its options are ${listed(q.options.map((_, i) => letter(i)))}`);
  return p;
}

function parseResponse(raw: unknown, where: string, q: Question): AskResponse {
  const o = fields(raw, where, ["status"], ["picks", "text", "note_on"]);
  if (!STATUSES.includes(o.status as ResponseStatus)) refuse(where, `status must be ${listed(STATUSES)}, got ${JSON.stringify(o.status)}`);
  const status = o.status as ResponseStatus;
  const picks = optTexts(o, "picks", where)?.map((p) => optionLetter(q, p, `${where}: picks`));
  const words = optText(o, "text", where);
  const noteOn = o.note_on === undefined ? undefined : optionLetter(q, text(o, "note_on", where), `${where}: note_on`);
  if (noteOn !== undefined && words === undefined) refuse(where, "note_on names the option a note was written on, so it needs the note as text");
  if (noteOn !== undefined && picks?.includes(noteOn)) refuse(where, `note_on names an option the user did not pick, but ${noteOn} is in picks`);
  if (status === "answered" && picks === undefined && words === undefined) refuse(where, "an answered response has picks or text; a response with neither is empty");
  if (status === "empty" && (picks !== undefined || words !== undefined)) refuse(where, "an empty response has no picks and no text");
  if (status === "headless" && (picks === undefined || words !== undefined)) refuse(where, "a headless response holds the substituted picks and no text, because no user answered");
  return { status, ...(picks ? { picks } : {}), ...(words !== undefined ? { text: words } : {}), ...(noteOn !== undefined ? { note_on: noteOn } : {}) };
}

function parseReading(raw: unknown, where: string, q: Question, response: AskResponse): Reading | undefined {
  const needed = response.status === "answered" && response.picks === undefined;
  if (raw === undefined) {
    if (needed) refuse(where, `words with no pick need a reading: outcome resolved with the decision and its basis when they settle it, else outcome ${listed(NON_CONSENT)} with the unresolved part`);
    return undefined;
  }
  if (!needed) refuse(where, response.status === "answered" ? "an explicit pick is the user's answer, so it takes no reading" : `a ${response.status} response is not the user's answer, so no reading can settle it`);
  if (!isObj(raw)) refuse(where, "must be an object with outcome");
  const o = raw as Obj;
  if (o.outcome === "resolved") {
    fields(o, where, ["outcome", "decision", "basis"], ["maps_to"]);
    const mapsTo = o.maps_to === undefined ? undefined : optionLetter(q, text(o, "maps_to", where), `${where}: maps_to`);
    return { outcome: "resolved", decision: text(o, "decision", where), basis: text(o, "basis", where), ...(mapsTo !== undefined ? { maps_to: mapsTo } : {}) };
  }
  if (!NON_CONSENT.includes(o.outcome as NonConsent)) refuse(where, `outcome must be resolved, ${listed(NON_CONSENT)}, got ${JSON.stringify(o.outcome)}`);
  fields(o, where, ["outcome", "unresolved"]);
  return { outcome: o.outcome as NonConsent, unresolved: text(o, "unresolved", where) };
}

/** Only an explicit pick or words read as settling the decision are the user's answer; everything else is not consent. */
export function answerState(s: State, question: string): AnswerState {
  const a = s.answers.find((x) => x.question === question);
  if (!a) return "open";
  if (a.legacy) return a.legacy.other !== undefined ? "written" : "unresolved";
  if (a.response?.status !== "answered") return "unresolved";
  if (a.response.picks) return "picked";
  return currentReading(s, question)?.outcome === "resolved" ? "resolved" : "unresolved";
}

function readingAt(s: State, id: string): { question: string; reading: Reading } | undefined {
  const note = s.readings?.find(r => r.id === id);
  if (note) return note;
  const key = endpointKey(id);
  if (key?.kind !== "reading") return;
  const question = key.question;
  const reading = s.answers.find(a => a.question === question)?.reading;
  return reading ? { question, reading } : undefined;
}

/** The last Correction in the chain that starts by correcting `id`, or `undefined` when nothing corrects it. */
function lastCorrection(successors: Map<string, Correction>, id: string): Correction | undefined {
  const visited = new Set<string>();
  let last: Correction | undefined;
  for (let next = successors.get(id); next && !visited.has(next.target.id); next = successors.get(next.replacement.id)) {
    visited.add(next.target.id);
    last = next;
  }
  return last;
}
const successorsOf = (s: State) => new Map((s.corrections ?? []).map(c => [c.target.id, c]));
function correctionHead(s: State, id: string): string {
  return lastCorrection(successorsOf(s), id)?.replacement.id ?? id;
}

function currentReading(s: State, question: string): Reading | undefined {
  return readingAt(s, correctionHead(s, endpointId({ kind: "reading", question })))?.reading;
}
const settled = (state: AnswerState) => state === "picked" || state === "written" || state === "resolved";

function visibleAssumed(s: State, stage: string): Assumed[] {
  return s.assumed.filter((a) => a.stage === stage && !s.questions.some((q) => q.reopens === a.id));
}

function parseCanonical(v: unknown, where: string, io: Io): Canonical {
  const forms = isObj(v) ? ["file", "commit", "tracker"].filter((k) => v[k] !== undefined) : [];
  if (forms.length !== 1) refuse(where, "must be one of { file }, { commit }, or { tracker, revision }");
  if (forms[0] === "file") {
    const o = fields(v, where, ["file"]);
    return io.canonical(text(o, "file", where), where);
  }
  if (forms[0] === "commit") {
    const o = fields(v, where, ["commit"]);
    if (typeof o.commit !== "string" || !/^[0-9a-f]{7,64}$/.test(o.commit)) refuse(where, "commit must be a commit hash of 7 to 64 lowercase hex digits");
    return { commit: o.commit as string };
  }
  const o = fields(v, where, ["tracker", "revision"]);
  return { tracker: text(o, "tracker", where), revision: text(o, "revision", where) };
}

function parseDocument(o: Obj, where: string, attachment: (v: unknown, where: string) => string, source: (t: string) => string): DocumentBody {
  const citations = o.citations === undefined ? [] : validatedMap(list(o, "citations", where), (c, j) => {
    const cw = `${where}: citation ${j + 1}`;
    const co = fields(c, cw, ["ref", "source"]);
    if (typeof co.ref !== "string" || !REF.test(co.ref)) refuse(cw, "ref must be lowercase letters, digits, and hyphens");
    return { ref: co.ref as string, source: safeLinks(text(co, "source", cw), cw) };
  });
  const seen = new Set<string>();
  for (const [j, c] of citations.entries()) {
    if (seen.has(c.ref)) reject(`${where}: citation ${j + 1}`, `ref ${c.ref} is already a citation of this Document`);
    seen.add(c.ref);
  }
  const cited = (t: string, w: string) => {
    for (const m of t.matchAll(CITE)) if (!seen.has(m[1]!)) reject(w, `[@${m[1]}] names no citation of this Document; add { ref: "${m[1]}", source } to citations`, [...seen]);
    return safeLinks(t, w);
  };
  const sections = validatedMap(list(o, "sections", where), (sec, j) => {
    const sw = `${where}: section ${j + 1}`;
    const so = fields(sec, sw, ["heading", "blocks"]);
    const blocks = validatedMap(list(so, "blocks", sw), (b, k): Block => {
      const bw = `${sw}: block ${k + 1}`;
      const forms = isObj(b) ? ["prose", "list", "steps", "table", "code", "figure"].filter((x) => b[x] !== undefined) : [];
      if (forms.length !== 1) refuse(bw, "must have exactly one of prose, list, steps, table, code, or figure");
      switch (forms[0]) {
        case "prose": {
          const bo = fields(b, bw, ["prose"]);
          return { prose: cited(text(bo, "prose", bw), bw) };
        }
        case "list": {
          const bo = fields(b, bw, ["list"], ["ordered"]);
          if (bo.ordered !== undefined && typeof bo.ordered !== "boolean") refuse(bw, "ordered must be true or false");
          return { list: texts(bo, "list", bw).map((t) => cited(t, bw)), ordered: bo.ordered === true };
        }
        case "steps": {
          const bo = fields(b, bw, ["steps"]);
          return { steps: validatedMap(list(bo, "steps", bw), (step, l) => {
            const tw = `${bw}: step ${l + 1}`;
            const st = fields(step, tw, ["title", "text"]);
            return { title: cited(text(st, "title", tw), `${tw}: title`), text: cited(text(st, "text", tw), `${tw}: text`) };
          }) };
        }
        case "table": {
          const tw = `${bw}: table`;
          const to = fields(fields(b, bw, ["table"]).table, tw, ["columns", "rows"]);
          const columns = texts(to, "columns", tw).map(label => safeLinks(label, tw));
          const rows = validatedMap(list(to, "rows", tw), (row, l) => {
            const rw = `${tw}: row ${l + 1}`;
            const { cells } = fields(row, rw, ["cells"]);
            if (!Array.isArray(cells) || cells.length !== columns.length || cells.some(cell => typeof cell !== "string")) refuse(rw, `cells must list ${columns.length} strings, one per column`);
            return { cells: (cells as string[]).map(cell => cited(cell, rw)) };
          });
          return { table: { columns, rows } };
        }
        case "code": {
          const bo = fields(b, bw, ["code"], ["language", "source"]);
          const code = text(bo, "code", bw);
          if (bo.language !== undefined && (typeof bo.language !== "string" || !LANGUAGE.test(bo.language))) refuse(bw, "language must be a language name such as ts or python");
          if (bo.language === "mermaid") {
            try { parseMermaid(code); }
            catch (e) { refuse(bw, `is not Mermaid that Pele parses: ${(e as Error).message}`); }
          }
          return { code, ...(bo.language !== undefined ? { language: bo.language as string } : {}), ...(bo.source !== undefined ? { source: text(bo, "source", bw) } : {}) };
        }
        default: {
          const bo = fields(b, bw, ["figure"]);
          return { figure: attachment(bo.figure, `${bw}: figure`) };
        }
      }
    });
    return { heading: text(so, "heading", sw), blocks };
  });
  const limitations = o.limitations === undefined ? [] : texts(o, "limitations", where).map((t) => safeLinks(t, `${where}: limitations`));
  const sources = o.sources === undefined ? [] : texts(o, "sources", where).map((t) => source(safeLinks(t, `${where}: sources`)));
  return { sections, citations: citations.map((c) => ({ ref: c.ref, source: source(c.source) })), limitations, sources };
}

const DEMO_LIMITS = { values: 16, states: 32, actions: 32, transitions: 16, depth: 4 };
const TYPE_WORD: Record<string, string> = { number: "a number", boolean: "true or false", string: "text" };

function parseDemo(raw: unknown, where: string): Demo {
  const o = fields(raw, where, ["states", "start", "actions"], ["values"]);
  const named = (k: string, what: string, max: number, required: string[], optional: string[] = []) => {
    const xs = list(o, k, where);
    if (xs.length > max) refuse(`${where}: ${k}`, `a demo has at most ${max} ${k}`);
    const seen = new Set<string>();
    return xs.map((x, j) => {
      const w = `${where}: ${what} ${j + 1}`;
      const xo = fields(x, w, ["name", ...required], optional);
      if (typeof xo.name !== "string" || !REF.test(xo.name)) refuse(w, "name must be lowercase letters, digits, and hyphens");
      const name = xo.name as string;
      if (seen.has(name)) refuse(w, `${what} ${name} is already a ${what} of this demo`);
      seen.add(name);
      return { xo, name, w: `${where}: ${what} ${name}` };
    });
  };

  const values = o.values === undefined ? [] : named("values", "value", DEMO_LIMITS.values, ["label", "initial"]).map(({ xo, name, w }) => {
    const initial = xo.initial;
    if (!(typeof initial === "boolean" || typeof initial === "string" || (typeof initial === "number" && Number.isFinite(initial)))) refuse(w, "initial must be a number, true or false, or a string");
    return { name, label: text(xo, "label", w), initial: initial as DemoLiteral };
  });
  const typeOfValue = new Map(values.map((v) => [v.name, typeof v.initial]));
  const valueType = (name: unknown, w: string): string => {
    if (typeof name !== "string" || !typeOfValue.has(name)) refuse(w, `${JSON.stringify(name)} names no value of this demo`);
    return typeOfValue.get(name as string)!;
  };
  const states = named("states", "state", DEMO_LIMITS.states, ["label"], ["description"]).map(({ xo, name, w }) => ({
    name, label: text(xo, "label", w), ...(xo.description !== undefined ? { description: safeLinks(text(xo, "description", w), w) } : {}),
  }));
  const stateNames = new Set(states.map((st) => st.name));
  const state = (v: unknown, w: string): string => {
    if (typeof v !== "string" || !stateNames.has(v)) refuse(w, `${JSON.stringify(v)} is not a state of this demo`);
    return v as string;
  };
  const start = state(o.start, `${where}: start`);

  const condition = (raw: unknown, w: string, depth: number): Condition => {
    if (depth > DEMO_LIMITS.depth) refuse(w, `conditions nest at most ${DEMO_LIMITS.depth} deep`);
    if (!isObj(raw)) refuse(w, `must be a condition: { "value": "<name>", <op>: <literal> }, { "all": [...] }, { "any": [...] }, or { "not": {...} }; a demo evaluates no source code`);
    const c = raw as Obj;
    for (const k of ["all", "any"] as const)
      if (c[k] !== undefined) {
        fields(c, w, [k]);
        return { [k]: validatedMap(list(c, k, w), (x, j) => condition(x, `${w}: ${k} ${j + 1}`, depth + 1)) } as Condition;
      }
    if (c.not !== undefined) {
      fields(c, w, ["not"]);
      return { not: condition(c.not, `${w}: not`, depth + 1) };
    }
    const ops = Object.keys(c).filter((k) => k !== "value");
    if (c.value === undefined || ops.length !== 1 || !(DEMO_OPS as readonly string[]).includes(ops[0]!)) refuse(w, `a comparison is { "value": "<name>", <op>: <literal> } with one op of ${listed([...DEMO_OPS])}, got ${ops.length ? ops.join(", ") : "none"}`);
    const op = ops[0] as DemoOp;
    const type = valueType(c.value, w);
    const to = c[op];
    if (op !== "eq" && op !== "ne" && type !== "number") refuse(w, `${c.value} holds ${TYPE_WORD[type]}; ${op} compares numbers only`);
    if (typeof to !== type || (type === "number" && !Number.isFinite(to))) refuse(w, `${c.value} holds ${TYPE_WORD[type]}, so ${op} compares it with ${TYPE_WORD[type]}, got ${JSON.stringify(to)}`);
    return { value: c.value as string, op, to: to as DemoLiteral };
  };

  const effect = (e: unknown, name: string, w: string): Effect => {
    const type = valueType(name, w);
    if (isObj(e) && e.add !== undefined) {
      fields(e, w, ["add"]);
      if (type !== "number") refuse(w, `${name} holds ${TYPE_WORD[type]}, so add cannot change it`);
      if (typeof e.add !== "number" || !Number.isFinite(e.add)) refuse(w, "add must be a number");
      return { add: e.add as number };
    }
    if (isObj(e) && e.toggle !== undefined) {
      fields(e, w, ["toggle"]);
      if (type !== "boolean") refuse(w, `${name} holds ${TYPE_WORD[type]}, so toggle cannot change it`);
      if (e.toggle !== true) refuse(w, "toggle must be true");
      return { toggle: true };
    }
    if (isObj(e) || Array.isArray(e)) refuse(w, `an effect is a literal, { "add": <number> }, or { "toggle": true }`);
    if (typeof e !== type || (type === "number" && !Number.isFinite(e))) refuse(w, `${name} holds ${TYPE_WORD[type]}, got ${JSON.stringify(e)}; a demo evaluates no expressions`);
    return { set: e as DemoLiteral };
  };

  const actions = named("actions", "action", DEMO_LIMITS.actions, ["label", "transitions"]).map(({ xo, name, w }) => {
    const ts = list(xo, "transitions", w);
    if (ts.length > DEMO_LIMITS.transitions) refuse(w, `an action has at most ${DEMO_LIMITS.transitions} transitions`);
    const transitions = ts.map((t, j): Transition => {
      const tw = `${w}: transition ${j + 1}`;
      const to = fields(t, tw, [], ["from", "when", "to", "set"]);
      const out: Transition = {};
      if (to.from !== undefined) out.from = texts(to, "from", tw).map((x) => state(x, `${tw}: from`));
      if (to.when !== undefined) out.when = condition(to.when, `${tw}: when`, 1);
      if (to.to !== undefined) out.to = state(to.to, `${tw}: to`);
      if (to.set !== undefined) {
        if (!isObj(to.set) || Object.keys(to.set).length === 0) refuse(`${tw}: set`, "must be an object that names one or more values");
        out.set = Object.fromEntries(Object.entries(to.set as Obj).map(([k, e]) => [k, effect(e, k, `${tw}: set ${k}`)]));
      }
      return out;
    });
    return { name, label: text(xo, "label", w), transitions };
  });

  const reached = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const at = queue.shift()!;
    for (const a of actions)
      for (const t of a.transitions)
        if (!t.from || t.from.includes(at)) {
          const next = t.to ?? at;
          if (!reached.has(next)) {
            reached.add(next);
            queue.push(next);
          }
        }
  }
  const unreached = states.filter((st) => !reached.has(st.name)).map((st) => st.name);
  if (unreached.length) refuse(where, `no transition from ${start} reaches ${all(unreached)}; add a transition to ${unreached.length === 1 ? "it" : "them"} or remove ${unreached.length === 1 ? "it" : "them"}`);
  return { values, states, start, actions };
}

function localRefs<T extends { ref: string }>(xs: T[], where: string, what: string): T[] {
  const seen = new Set<string>();
  xs.forEach((x, j) => {
    if (seen.has(x.ref)) reject(`${where}: ${what} ${j + 1}`, `ref ${x.ref} is already a ${what} of this Result`);
    seen.add(x.ref);
  });
  return xs;
}
function localRef(o: Obj, where: string): string {
  if (typeof o.ref !== "string" || !REF.test(o.ref)) refuse(where, "ref must be lowercase letters, digits, and hyphens");
  return o.ref as string;
}
function oneOf(v: unknown, refs: string[], where: string, what: string): string {
  if (typeof v !== "string" || !refs.includes(v)) reject(where, `${JSON.stringify(v)} names no ${what} of this Result; the ${what}s are ${listed(refs)}`, refs);
  return v as string;
}
const safeText = (o: Obj, k: string, where: string) => safeLinks(text(o, k, where), where);
const optSafeText = (o: Obj, k: string, where: string) => (o[k] === undefined ? undefined : safeText(o, k, where));
function num(o: Obj, k: string, where: string): number {
  const v = o[k];
  if (typeof v !== "number" || !Number.isFinite(v)) refuse(where, `${k} must be a number, got ${JSON.stringify(v)}; give the unit in the measurement's unit`);
  return v as number;
}

function parseComparison(o: Obj, where: string, attachment: (v: unknown, where: string) => string): ComparisonBody {
  const alternatives = localRefs(validatedMap(list(o, "alternatives", where), (a, j): Alternative => {
    const aw = `${where}: alternative ${j + 1}`;
    const ao = fields(a, aw, ["ref", "name"], ["summary", "attachments"]);
    const summary = optSafeText(ao, "summary", aw);
    return {
      ref: localRef(ao, aw), name: safeText(ao, "name", aw), ...(summary !== undefined ? { summary } : {}),
      ...(ao.attachments !== undefined ? { attachments: texts(ao, "attachments", aw).map((x) => attachment(x, `${aw}: attachments`)) } : {}),
    };
  }), where, "alternative");
  if (alternatives.length < 2) refuse(where, "alternatives must list two or more alternatives to compare");
  const criteria = localRefs(validatedMap(list(o, "criteria", where), (c, j): Criterion => {
    const cw = `${where}: criterion ${j + 1}`;
    const co = fields(c, cw, ["ref", "name"], ["description"]);
    const description = optSafeText(co, "description", cw);
    return { ref: localRef(co, cw), name: safeText(co, "name", cw), ...(description !== undefined ? { description } : {}) };
  }), where, "criterion");
  const altRefs = alternatives.map((a) => a.ref);
  const critRefs = criteria.map((c) => c.ref);
  const pairs = new Set<string>();
  const assessments = validatedMap(list(o, "assessments", where), (x, j): Assessment => {
    const xw = `${where}: assessment ${j + 1}`;
    const xo = fields(x, xw, ["alternative", "criterion", "finding"], ["evidence", "score"]);
    const alternative = oneOf(xo.alternative, altRefs, `${xw}: alternative`, "alternative");
    const criterion = oneOf(xo.criterion, critRefs, `${xw}: criterion`, "criterion");
    if (pairs.has(`${alternative}/${criterion}`)) reject(xw, `${alternative} is already assessed on ${criterion}; give each alternative one assessment per criterion`)
    pairs.add(`${alternative}/${criterion}`);
    const evidence = optSafeText(xo, "evidence", xw);
    return { alternative, criterion, finding: safeText(xo, "finding", xw), ...(evidence !== undefined ? { evidence } : {}), ...(xo.score !== undefined ? { score: xo.score as number } : {}) };
  });
  const vw = `${where}: verdict`;
  const vo = fields(o.verdict, vw, ["outcome", "reason"], ["alternative"]);
  if (!VERDICTS.includes(vo.outcome as never)) refuse(vw, `outcome must be ${listed([...VERDICTS])}, got ${JSON.stringify(vo.outcome)}`);
  const outcome = vo.outcome as ComparisonBody["verdict"]["outcome"];
  if (outcome === "chosen" && vo.alternative === undefined) refuse(vw, "a chosen verdict names the alternative it chose");
  if (outcome !== "chosen" && vo.alternative !== undefined) refuse(vw, `a ${outcome} verdict chooses no alternative; use outcome chosen to name one`);
  const chosen = vo.alternative === undefined ? undefined : oneOf(vo.alternative, altRefs, `${vw}: alternative`, "alternative");
  return {
    alternatives, criteria, assessments, verdict: { outcome, ...(chosen !== undefined ? { alternative: chosen } : {}), reason: safeText(vo, "reason", vw) },
    ...(o.max_score !== undefined ? { max_score: o.max_score as number } : {}),
    ...(o.method !== undefined ? { method: safeText(o, "method", where) } : {}),
    ...(o.limits !== undefined ? { limits: safeText(o, "limits", where) } : {}),
  };
}

function parseMetrics(o: Obj, where: string): MetricsBody {
  const rawSeries = o.series === undefined ? [] : list(o, "series", where);
  const series = localRefs(validatedMap(rawSeries, (x, j) => {
    const sw = `${where}: series ${j + 1}`;
    const so = fields(x, sw, ["ref", "label"], ["baseline"]);
    if (so.baseline !== undefined && so.baseline !== true) refuse(sw, "baseline must be true, or left out");
    return { ref: localRef(so, sw), label: safeText(so, "label", sw), ...(so.baseline === true ? { baseline: true as const } : {}) };
  }), where, "series");
  if (series.filter((x) => x.baseline).length > 1) reject(where, "at most one series is the baseline that deltas are measured from");
  const refs = rawSeries.every(x => isObj(x) && typeof x.ref === "string" && REF.test(x.ref))
    ? rawSeries.map(x => (x as Obj).ref as string) : undefined;
  const measurements = localRefs(validatedMap(list(o, "measurements", where), (m, j): Measurement => {
    const mw = `${where}: measurement ${j + 1}`;
    const mo = fields(m, mw, ["ref", "name", "unit"], ["values", "better", "verdict", "chart", "bars", "note", "finding", "x_unit"]);
    if (mo.better !== undefined && mo.better !== "lower" && mo.better !== "higher") reject(mw, `better must be lower or higher, got ${JSON.stringify(mo.better)}`, ["lower", "higher"], "better");
    if (mo.verdict !== undefined && !MEASURE_VERDICTS.includes(mo.verdict as never)) reject(mw, `verdict must be ${listed([...MEASURE_VERDICTS])}, got ${JSON.stringify(mo.verdict)}`, MEASURE_VERDICTS, "verdict");
    const seen = new Set<string>();
    const values = mo.bars !== undefined ? [] : validatedMap(list(mo, "values", mw), (v, k): Measured => {
      const vw = `${mw}: value ${k + 1}`;
      const vo = fields(v, vw, ["series"], ["missing", "value", "points", "samples", "uncertainty"]);
      const missing = vo.missing !== undefined;
      const s = refs ? oneOf(vo.series, refs, `${vw}: series`, "series") : text(vo, "series", vw);
      if (seen.has(s)) refuse(vw, `series ${s} already has a value in this measurement`);
      seen.add(s);
      if (missing) {
        fields(vo, vw, ["series", "missing"]);
        return { series: s, missing: safeText(vo, "missing", vw) };
      }
      fields(vo, vw, ["series"], ["value", "points", "samples", "uncertainty"]);
      const value = vo.value === undefined ? undefined : num(vo, "value", vw);
      let uncertainty: Uncertainty | undefined;
      if (vo.uncertainty !== undefined) {
        const uw = `${vw}: uncertainty`;
        const range = isObj(vo.uncertainty) && vo.uncertainty.plusminus === undefined;
        const uo = fields(vo.uncertainty, uw, range ? ["low", "high", "of"] : ["plusminus", "of"]);
        const of = safeText(uo, "of", uw);
        if (range) {
          const [low, high] = [num(uo, "low", uw), num(uo, "high", uw)];
          if (low > high) reject(uw, `low ${low} is above high ${high}`)
          uncertainty = { low, high, of };
        } else {
          const plusminus = num(uo, "plusminus", uw);
          if (plusminus < 0) reject(uw, "plusminus must be 0 or more")
          uncertainty = { plusminus, of };
        }
      }
      return { series: s, ...(value === undefined ? {} : { value }), ...(vo.points !== undefined ? { points: vo.points as MetricPoint[] } : {}), ...(vo.samples !== undefined ? { samples: vo.samples as number | number[] } : {}), ...(uncertainty ? { uncertainty } : {}) };
    });
    return {
      ref: localRef(mo, mw), name: safeText(mo, "name", mw), unit: safeText(mo, "unit", mw), values,
      ...(mo.chart !== undefined ? { chart: mo.chart as Measurement["chart"] } : {}),
      ...(mo.bars !== undefined ? { bars: mo.bars as Bar[] } : {}),
      ...(mo.note !== undefined ? { note: safeText(mo, "note", mw) } : {}),
      ...(mo.finding !== undefined ? { finding: mo.finding as ChartFacts["finding"] } : {}),
      ...(mo.x_unit !== undefined ? { x_unit: safeText(mo, "x_unit", mw) } : {}),
      ...(mo.better !== undefined ? { better: mo.better as "lower" | "higher" } : {}), ...(mo.verdict !== undefined ? { verdict: mo.verdict as Measurement["verdict"] } : {}),
    };
  }), where, "measurement");
  const environment = optSafeText(o, "environment", where);
  return { workload: safeText(o, "workload", where), ...(environment !== undefined ? { environment } : {}), outcome: safeText(o, "outcome", where), series, measurements };
}

const CAPTION_LIMIT = 80;
const graphemes = new Intl.Segmenter();
function caption(o: Obj, where: string): string {
  const t = safeText(o, "caption", where);
  if (/[\r\n]/.test(t) || [...graphemes.segment(t)].length > CAPTION_LIMIT) {
    refuse(where, `caption is the figure's title: one line of at most ${CAPTION_LIMIT} characters; put the rest in description`);
  }
  return t;
}

function parseAttachment(o: Obj, where: string, stage: string, id: string, time: string, io: Io): Attachment {
  const type = o.type as AttachmentType;
  if (!ATTACHMENT_TYPES.includes(type)) refuse(where, `type must be ${listed([...ATTACHMENT_TYPES])}, got ${JSON.stringify(o.type)}`);
  const description = optSafeText(o, "description", where);
  const base = { id, stage, type, time, caption: caption(o, where), ...(description !== undefined ? { description } : {}), origin: safeText(o, "origin", where) };
  if (type === "artifact") {
    fields(o, where, ["kind", "type", "caption", "origin", "launch", "revision"], ["ref", "description", "url", "runtime", "bundle", "unavailable"]);
    const revision = text(o, "revision", where);
    const runtime = o.runtime as Attachment["runtime"];
    if (runtime !== undefined && !["html", "local-app", "terminal"].includes(runtime)) refuse(where, "runtime must be html, local-app, or terminal");
    if (o.url !== undefined && (typeof o.url !== "string" || !/^https?:\/\/[^\s]+$/i.test(o.url))) refuse(where, "url must be an http:// or https:// URL");
    if (runtime === "local-app") {
      let url: URL;
      try { url = new URL(text(o, "url", where)); } catch { return refuse(where, "a local-app needs a loopback http URL"); }
      if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.username || url.password || !url.port) refuse(where, "a local-app URL must use http://127.0.0.1:<port> with no credentials");
    }
    let bundle: Attachment["bundle"];
    if (runtime === "html") {
      const b = fields(o.bundle, `${where}: bundle`, ["entry", "files"]);
      const path = (v: string) => {
        if (!/^[A-Za-z0-9_-][A-Za-z0-9._/-]*$/.test(v) || v.split("/").some((part) => !part || part === "." || part === "..")) refuse(where, "bundle paths must be relative paths with no traversal");
        return v;
      };
      const files = validatedMap(list(b, "files", where), (raw, i) => {
        const w = `${where}: bundle file ${i + 1}`;
        const f = fields(raw, w, ["path", "source"]);
        const c = io.capture(text(f, "source", w), "artifact", w);
        return { path: path(text(f, "path", w)), file: c.file, size: c.size };
      });
      const entry = path(text(b, "entry", where));
      if (!/\.html?$/i.test(entry) || !files.some((f) => f.path === entry)) refuse(where, "bundle entry must name a registered HTML file");
      if (new Set(files.map((f) => f.path)).size !== files.length) refuse(where, "bundle file paths must be unique");
      bundle = { entry, files };
    } else if (o.bundle !== undefined) refuse(where, "bundle belongs only to runtime html");
    return {
      ...base,
      availability: o.unavailable !== undefined ? "unavailable" : bundle ? "captured" : "external",
      launch: safeLinks(text(o, "launch", where), where), revision: bundle ? createHash("sha256").update(stableJson(bundle)).digest("hex") : revision,
      ...(runtime ? { runtime } : {}), ...(bundle ? { bundle } : {}), ...(o.url !== undefined ? { url: o.url as string } : {}),
      ...(o.unavailable !== undefined ? { reason: text(o, "unavailable", where) } : {}),
    };
  }
  fields(o, where, ["kind", "type", "caption", "origin"], ["ref", "description", "path", "unavailable", ...(type === "mermaid" ? ["focus", "narrow_path"] : [])]);
  if (o.narrow_path !== undefined && o.path === undefined) refuse(where, "narrow_path needs a captured Mermaid path");
  if ((o.path === undefined) === (o.unavailable === undefined)) refuse(where, "needs exactly one of path, the file to capture, or unavailable, the reason there is none");
  const focus = o.focus === undefined ? undefined : texts(o, "focus", where);
  if (focus && (focus.length > 2 || focus.some((f) => !/^[A-Za-z0-9_][A-Za-z0-9_.:-]*$/.test(f)))) refuse(where, "focus must list one or two Mermaid ids, each of letters, digits, _, ., :, or -");
  const marked = focus ? { focus } : {};
  if (o.unavailable !== undefined) return { ...base, availability: "unavailable", reason: text(o, "unavailable", where), ...marked };
  const c = io.capture(text(o, "path", where), type, where, focus);
  const narrow = o.narrow_path === undefined ? undefined : io.capture(text(o, "narrow_path", where), type, `${where}.narrow_path`, focus);
  return { ...base, availability: "captured", ...c, ...marked, ...(narrow ? { narrow } : {}) };
}

export function visualKind(raw: unknown, where: string): Exclude<VisualKind, "prose"> {
  if (typeof raw !== "string" || raw === "prose" || !Object.hasOwn(VISUAL_KINDS, raw)) refuse(where, `kind must name a Visual kind other than prose: ${listed(Object.keys(VISUAL_KINDS).filter((k) => k !== "prose"))}`);
  return raw as Exclude<VisualKind, "prose">;
}

export function readerNeeds(raw: unknown, where: string): ReaderNeed[] {
  const o = { needs: raw };
  return validatedMap(list(o, "needs", where), (raw, i) => {
    const w = `${where}: needs ${i + 1}`;
    const n = fields(raw, w, ["need", "kind"]);
    const kind = text(n, "kind", w);
    if (!Object.hasOwn(VISUAL_KINDS, kind)) refuse(w, `kind must be ${listed(Object.keys(VISUAL_KINDS))}`);
    return { need: text(n, "need", w), kind: kind as VisualKind };
  });
}

function decidingFigure(s: State, f: Figure, options: number, io: Io): string | undefined {
  const a = "attachment" in f && s.attachments.find(a => a.id === f.attachment);
  if (!a || a.type !== "mermaid" || !a.file) return "use a captured Mermaid flowchart for the deciding figure";
  return checkOptionArrows(io, s.flow.id, a.file, options) ?? (a.narrow && checkOptionArrows(io, s.flow.id, a.narrow.file, options));
}

function checkOptionArrows(io: Io, flow: string, file: string, options: number): string | undefined {
  let model: ReturnType<typeof parseMermaid>;
  try {
    const source = io.diagramSource(flow, file);
    if (!source) return "the deciding figure needs a readable Mermaid capture";
    model = parseMermaid(source);
  } catch { return "the deciding figure needs a readable Mermaid capture"; }
  if (model.type !== "flowchart") return "use a Mermaid flowchart with the options as arrows";
  if (model.nodes.size > 6) return "use at most six nodes in the deciding figure";
  const letters = new Set(Array.from({ length: options }, (_, i) => letter(i)));
  const seen = new Set<string>();
  let style: string | undefined;
  for (const edge of model.edges) {
    const label = edge.text?.trim();
    if (!label || !letters.has(label) || !["arrow_point", "double_arrow_point"].includes(edge.type ?? "")) continue;
    seen.add(label);
    const next = JSON.stringify([edge.type, edge.stroke, edge.style, edge.classes, edge.interpolate]);
    if (style !== undefined && style !== next) return "draw all option arrows in the same style";
    style = next;
  }
  for (const label of letters) if (!seen.has(label)) return `label an arrow with option letter ${label}`;
}

function parseQuestion(raw: unknown, where: string, id: string, stage: string, round: string, resolve: (v: unknown, wanted: string | Wanted, where: string) => string, figure: (raw: unknown, id: string, where: string) => Figure): Question {
  const o = fields(raw, where, ["title", "description", "brief", "options", "needs"], ["ref", "short_name", "again", "reopens", "reopened_by_answer", "reopened_by_message", "today", "terms", "topics", "results", "example", "figures", "table", "multi", "clears", "bigger"]);
  if (o.multi !== undefined && typeof o.multi !== "boolean") refuse(where, "multi must be true or false");
  const options = validatedMap(list(o, "options", where), (op, i) => {
    const ow = `${where}: option ${i + 1}`;
    const oo = fields(op, ow, ["label", "does", "gains", "costs"], ["recommended", "as_today", "preview"]);
    const label = text(oo, "label", ow);
    if (/^[A-Z]\.\s/.test(label)) reject(ow, `label starts with "${label.slice(0, 3)}"; give the label alone, the script adds the option letter`)
    return { label: `${letter(i)}. ${label}`, does: text(oo, "does", ow), gains: texts(oo, "gains", ow), costs: texts(oo, "costs", ow), ...(oo.recommended !== undefined ? { recommended: text(oo, "recommended", ow) } : {}), ...(typeof oo.as_today === "boolean" ? { as_today: oo.as_today } : {}), ...(oo.preview !== undefined ? { preview: figure(oo.preview, `${id}-option-${i + 1}-preview`, `${ow}: preview`) } : {}) };
  });
  if (options.length > 26) refuse(where, "options must be 26 or fewer");
  const pairs = (k: string, a: string, b: string) =>
    o[k] === undefined ? undefined : validatedMap(list(o, k, where), (x, j) => {
      const xw = `${where}: ${k} ${j + 1}`;
      const xo = fields(x, xw, [a, b]);
      return { [a]: text(xo, a, xw), [b]: text(xo, b, xw) };
    });
  const bw = `${where}: brief`;
  const b = fields(o.brief, bw, ["unblocks", "undo"], ["asked_again_because", "again_note", "no_recommendation", "no_as_today", "ask_reason", "evidence_checked"]);
  const brief: DecisionBrief = { unblocks: text(b, "unblocks", bw), undo: text(b, "undo", bw) };
  if (typeof b.ask_reason === "string" && Object.hasOwn(ASK_REASONS, b.ask_reason) && typeof b.evidence_checked === "string") {
    brief.ask_reason = b.ask_reason as AskReason;
    brief.evidence_checked = b.evidence_checked;
  }
  if (b.asked_again_because !== undefined) brief.asked_again_because = text(b, "asked_again_because", bw);
  if (b.again_note !== undefined) brief.again_note = text(b, "again_note", bw);
  if (b.no_recommendation !== undefined) brief.no_recommendation = text(b, "no_recommendation", bw);
  if (b.no_as_today !== undefined) brief.no_as_today = text(b, "no_as_today", bw);
  const q: Question = { id, stage, round, q: 0, title: text(o, "title", where), description: text(o, "description", where), options, needs: readerNeeds(o.needs, where), brief };
  if (o.short_name !== undefined) q.short_name = text(o, "short_name", where);
  if (o.multi !== undefined) q.multi = o.multi === true;
  if (typeof o.bigger === "boolean") q.bigger = o.bigger;
  if (o.clears !== undefined) q.clears = resolve(o.clears, "blocker", `${where}: clears`);
  if (o.figures !== undefined) {
    const figures = q.figures = validatedMap(list(o, "figures", where), (f, j) => figure(f, `${id}-figure-${j + 1}`, `${where}: figure ${j + 1}`));
    for (let i = 0; i < figures.length; i++) {
      const first = figures[i]!, next = figures[i + 1];
      if (first.kind === "before-after" && next?.kind === "before-after") {
        if (next.problem) reject(where, "put problem on the first figure of the before-after pair");
        i++;
      } else if (first.problem) reject(where, "problem requires a before-after pair");
    }
  }
  if (o.table !== undefined) {
    const table = fields(o.table, `${where}: table`, ["columns", "rows"]);
    q.table = {
      columns: texts(table, "columns", where),
      rows: validatedMap(list(table, "rows", where), (row, i) => {
        const at = `${where}: table row ${i + 1}`;
        return { cells: texts(fields(row, at, ["cells"]), "cells", at) };
      }),
    };
    if (!q.needs!.some(n => n.kind === "comparison-table")) reject(where, "no need names kind comparison-table");
  }
  if (o.again !== undefined) q.again = resolve(o.again, "question", `${where}: again`);
  if (o.reopens !== undefined) {
    q.reopens = resolve(o.reopens, "assumed pick", `${where}: reopens`);
    if ((o.reopened_by_answer === undefined) === (o.reopened_by_message === undefined)) {
      refuse(where, "reopens needs exactly one source: reopened_by_answer, the question whose answer or note asked for it, or reopened_by_message, the user's exact words from chat");
    }
    if (o.reopened_by_answer !== undefined) q.reopened_by_answer = resolve(o.reopened_by_answer, "question", `${where}: reopened_by_answer`);
    else q.reopened_by_message = text(o, "reopened_by_message", where);
  } else if (o.reopened_by_answer !== undefined || o.reopened_by_message !== undefined) refuse(where, "reopened_by_answer and reopened_by_message require reopens");
  const today = pairs("today", "text", "source") as Fact[] | undefined;
  if (today) q.today = today;
  const terms = pairs("terms", "term", "text") as Term[] | undefined;
  if (terms) q.terms = terms;
  if (o.topics !== undefined) q.topics = texts(o, "topics", where).map((t) => resolve(t, "topic", `${where}: topics`));
  if (o.results !== undefined) q.entries = texts(o, "results", where).map((t) => resolve(t, RESULT_OR_ENTRY, `${where}: results`));
  const example = optText(o, "example", where);
  if (example) q.example = example;
  const shown = [
    ...(q.figures ?? []).map((f) => ({ f, preview: false })),
    ...q.options.flatMap((o) => o.preview ? [{ f: o.preview, preview: true }] : []),
  ];
  for (const { f, preview } of shown) {
    if (f.kind === undefined) { reject(where, `figure ${f.id} must declare its Visual kind`); continue; }
    if (f.kind === "option-preview" && !preview) reject(where, "kind option-preview goes only on an option preview");
    if (!q.needs!.some((n) => n.kind === f.kind)) reject(where, `no need names kind ${f.kind}`);
  }
  for (const n of q.needs!) {
    if (n.kind === "prose" || (n.kind === "comparison-table" && q.table)) continue;
    if (!shown.some(({ f }) => f.kind === n.kind)) reject(where, `no visual or option preview on this question is a ${n.kind}`);
  }
  return q;
}

function refuseRepeatedQuestionText(questions: Question[], where: string): void {
  if (questions.length < 2) return;
  const seen = new Map<string, { question: number; field: string }>();
  const repeated: string[] = [];
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i]!;
    const check = (kind: string, field: string, value: string) => {
      const key = `${kind}:${value.replace(/\b([FQ])\d+\b/g, "$1#")}`;
      const earlier = seen.get(key);
      if (!earlier) seen.set(key, { question: i, field });
      else if (earlier.question !== i)
        repeated.push(`question ${earlier.question + 1} (${questions[earlier.question]!.title}) ${earlier.field} and question ${i + 1} (${q.title}) ${field}`);
    };
    check("description", "description", q.description);
    for (const field of ["unblocks", "undo", "asked_again_because", "no_recommendation"] as const) {
      const value = q.brief![field];
      if (value !== undefined) check(`brief.${field}`, `brief.${field}`, value);
    }
    for (let j = 0; j < q.needs!.length; j++) check("needs", `needs ${j + 1}`, q.needs![j]!.need);
    for (let j = 0; j < q.options.length; j++) {
      const option = q.options[j]!;
      check("does", `option ${j + 1} does`, option.does);
      if (option.recommended !== undefined) check("recommended", `option ${j + 1} recommended`, option.recommended);
      for (const kind of ["gains", "costs"] as const)
        for (let k = 0; k < option[kind].length; k++) check(kind, `option ${j + 1} ${kind} ${k + 1}`, option[kind][k]!);
    }
  }
  if (repeated.length) refuse(where, `repeated question text (ignoring F/Q finding numbers): ${repeated.join("; ")}. Put shared context in the Background and write each question's own situation and tradeoffs.`);
}

function assignQNumbers(s: State, qs: Question[], stage: string, where: string): void {
  const fresh = new Map(qs.map((q) => [q.id, q]));
  for (const q of qs) {
    if (q.again === undefined) continue;
    const seen = [q.id];
    for (let t = fresh.get(q.again); t; t = t.again === undefined ? undefined : fresh.get(t.again)) {
      if (seen.includes(t.id)) refuse(`${where}`, `questions ${seen.join(", ")} ask each other again, a cycle; again names an earlier question`);
      seen.push(t.id);
    }
    if (fresh.has(q.again)) refuse(where, `${q.id} asks ${q.again} again, which is in the same round; again names a question of an earlier round`);
  }
  let max = Math.max(0, ...s.questions.filter((q) => q.stage === stage).map((q) => q.q));
  for (const q of qs) {
    if (q.again === undefined) {
      q.q = ++max;
      continue;
    }
    const earlier = s.questions.find((x) => x.id === q.again) ?? refuse(where, `${q.id} asks ${q.again} again, which does not exist`);
    if (earlier.stage === stage) {
      q.q = earlier.q;
      continue;
    }
    const from = stageOf(s, earlier.stage, where);
    if (from.state !== "finished") refuse(where, `${q.id} asks ${earlier.id} again, but its Stage ${from.id} is still in progress; across Stages, again names a question of a finished Stage`);
    const latest = latestAsks(s, from.id).get(earlier.q)!;
    if (latest.id !== earlier.id) refuse(where, `${q.id} asks ${earlier.id} again, but ${latest.id} is the latest ask of Q${earlier.q} in Stage ${from.id}; ask that one again`);
    q.q = ++max;
  }
}

/** The latest ask of each Q number in a Stage, by Q number. */
export function latestAsks(s: State, stage: string): Map<number, Question> {
  const seqOf = new Map(s.rounds.map((r) => [r.id, r.seq]));
  const latest = new Map<number, Question>();
  for (const q of s.questions.filter((x) => x.stage === stage).sort((a, b) => seqOf.get(a.round)! - seqOf.get(b.round)!)) latest.set(q.q, q);
  return new Map([...latest].sort(([a], [b]) => a - b));
}

type ResultLink = { id: string; kind: "result" | "entry"; result: string; title: string; anchor: string; entry?: string };

function resultLink(s: State, id: string): ResultLink | undefined {
  for (const r of s.results) {
    if (r.id === id) return { id, kind: "result", result: r.id, title: r.title, anchor: r.id };
    const e = r.entries.find((e) => `${r.id}/${e.id}` === id);
    if (e) return { id, kind: "entry", result: r.id, title: r.title, anchor: `${r.id}-${e.id}`, entry: e.id };
  }
  return undefined;
}

function checkLinks(s: State, report: (id: string, suffix: string, message: string, allowed?: string[]) => void): void {
  const topics = new Set(s.topics.map((t) => t.id));
  const targets = s.results.flatMap((r) => [r.id, ...r.entries.map((e) => `${r.id}/${e.id}`)]);
  for (const q of s.questions) {
    for (const [i, t] of (q.topics ?? []).entries()) if (!topics.has(t)) report(q.id, `.topics[${i}]`, `topic ${t} does not exist`, [...topics]);
    for (const [i, id] of (q.entries ?? []).entries()) if (!resultLink(s, id)) report(q.id, `.results[${i}]`, `Result or Result entry ${id} does not exist; name a whole Result as <result ref or id>, or an entry as <result ref or id>/<entry ref or id>`, targets);
    if (q.reopens === undefined) continue;
    const a = s.assumed.find((x) => x.id === q.reopens);
    if (!a) { report(q.id, ".reopens", `Assumed pick ${q.reopens} does not exist`, s.assumed.map(a => a.id)); continue; }
    if (a.stage !== q.stage && stageOf(s, a.stage, `question ${q.id}`).state !== "finished") report(q.id, ".reopens", `Assumed pick ${a.id} belongs to Stage ${a.stage}, which is still in progress; reopen it from that Stage`);
    const other = s.questions.find((x) => x.reopens === a.id && x.id !== q.id);
    if (other) report(q.id, ".reopens", `Assumed pick ${a.id} is already reopened by ${other.id}; ask that question again instead`);
  }
  const attachments = new Set(s.attachments.map((a) => a.id));
  const used = new Set<string>();
  for (const answer of s.answers) for (const note of answer.notes ?? []) for (const id of note.images ?? []) {
    if (!s.attachments.some(a => a.id === id && a.type === "image")) report(answer.question, ".notes", `note image ${id} must name an image attachment`);
    used.add(id);
  }
  for (const [id, figures] of figureOwners(s)) for (const f of figures) for (const attachment of figureAttachments(f)) {
    if (!attachments.has(attachment)) report(id, ".figures", `attachment ${attachment} does not exist`, [...attachments]);
    used.add(attachment);
  }
  for (const r of [...s.results, ...s.history]) if (r.artifact && s.attachments.find((a) => a.id === r.artifact)?.type !== "artifact") report(r.id, ".artifact", "artifact must name a runnable artifact attachment", s.attachments.filter(a => a.type === "artifact").map(a => a.id));
  for (const r of [...s.results, ...s.history])
    for (const a of attachmentsOf(r)) {
      if (!attachments.has(a)) report(r.id, ".attachments", `attachment ${a} does not exist`, [...attachments]);
      used.add(a);
    }
  for (const a of s.attachments) if (!used.has(a.id)) report(a.id, "", "is attached to no Result; name it in a Result's or Timeline event's attachments or a Document figure");
}

function correctionEndpoint(s: State, id: string, where: string): CorrectionEndpoint {
  const link = resultLink(s, id);
  if (link) {
    const result = s.results.find(r => r.id === link.result)!;
    return { id: link.id, result: result.id, stage: result.stage, revision: result.revision ?? 1, ...(result.edit === undefined ? {} : { edit: result.edit }), changed: link.entry ? result.entries.find(e => e.id === link.entry)!.changed : result.changed };
  }
  const key = endpointKey(id) ?? refuse(where, `Correction target ${id} has no supported scoped selector`);
  const base = key.kind === "block" ? key.id : key.kind === "decision" ? key.close : key.question;
  let kind: Exclude<CorrectionEndpoint["kind"], "result" | undefined> | undefined;
  let stage: string | undefined;
  if (key.kind === "reading" && readingAt(s, id)) {
    kind = "reading"; stage = s.questions.find(q => q.id === key.question)?.stage;
  } else if (key.kind === "context") {
    kind = "context"; stage = s.questions.find(q => q.id === key.question)?.stage;
  } else if (key.kind === "decision") {
    const close = s.closes.find(c => c.id === key.close && c.decisions.some(d => d.question === key.question));
    if (close) { kind = "decision"; stage = close.stage; }
  } else if (key.kind === "block") {
    const note = s.readings?.find(r => r.id === id);
    const background = s.backgrounds.find(b => b.id === id);
    const topic = s.topics.find(t => t.id === id);
    const assumed = s.assumed.find(a => a.id === id);
    if (note) { kind = "reading"; stage = note.stage; }
    else if (background) { kind = "background"; stage = background.stage; }
    else if (topic) {
      kind = "topic"; stage = topic.stage ?? s.reading.publications.find(p => p.id === id)?.stage;
      if (!stage) refuse(where, `Topic ${id} has no recorded Stage ownership; a Correction cannot infer its original Stage`);
    }
    else if (assumed) { kind = "assumed"; stage = assumed.stage; }
  }
  if (!kind || !stage) return refuse(where, `Correction target ${id} must name a Result or Result entry, Background, Topic with recorded Stage, Assumed pick, reading, question/context, question/reading, or close/question`);
  const publication = s.reading.publications.find(p => p.id === base)?.publication ?? 0;
  return { id, kind, stage, revision: 1, changed: publication };
}

function correctionViews(s: State): CorrectionView[] {
  const relations = s.corrections ?? [];
  const successors = successorsOf(s);
  const ask = (id: string): string => {
    const q = s.questions.find(x => x.id === id);
    if (!q) return id;
    const asks = s.questions.filter(x => x.stage === q.stage && x.q === q.q);
    return asks.length > 1 ? `Q${q.q} (attempt ${asks.indexOf(q) + 1})` : `Q${q.q}`;
  };
  const named = (e: CorrectionEndpoint): string => {
    const key = endpointKey(e.id);
    if (key?.kind === "reading") return `Answer reading for ${ask(key.question)}`;
    if (key?.kind === "context") return `Context for ${ask(key.question)}`;
    if (key?.kind === "decision") return `Summary decision for ${ask(key.question)}`;
    if (e.kind === "reading") return `Answer reading for ${ask(s.readings?.find(r => r.id === e.id)?.question ?? e.id)}`;
    if (e.kind === "background") return s.backgrounds.find(b => b.id === e.id)?.title ?? e.id;
    if (e.kind === "topic") return s.topics.find(t => t.id === e.id)?.title ?? e.id;
    if (e.kind === "assumed") return `Assumed: ${s.assumed.find(a => a.id === e.id)?.decision ?? e.id}`;
    return e.id;
  };
  const link = (e: CorrectionEndpoint): CorrectionLink => {
    if (e.result === undefined) return { ...e, anchor: e.id.replace("/", "-"), title: named(e) };
    const current = s.results.find(r => r.id === e.result);
    const same = (r: Result) => r.id === e.result && (r.revision ?? 1) === e.revision && r.edit === e.edit;
    const anchor = current && same(current) ? e.result : `${e.result}-r${e.revision}${e.edit === undefined ? "" : `-edit${e.edit}`}`;
    const entry = e.id === e.result ? undefined : e.id.slice(e.result.length + 1);
    const title = (current && same(current) ? current : s.history.find(same) ?? current)?.title;
    return { ...e, anchor: `${anchor}${entry === undefined ? "" : `-${entry}`}`, title: title === undefined ? e.id : entry === undefined ? title : `${title}, entry ${entry}` };
  };
  return relations.map(c => ({ ...c, target: link(c.target), replacement: link(c.replacement), head: link(lastCorrection(successors, c.target.id)!.replacement) }));
}

/** Every attachment a Result shows, including figures, alternatives' evidence, and event evidence. */
export function attachmentsOf(r: Result): string[] {
  const figures = (r.document?.sections ?? []).flatMap((sec) => sec.blocks.flatMap((b) => ("figure" in b ? [b.figure] : [])));
  const sides = (r.comparison?.alternatives ?? []).flatMap((a) => a.attachments ?? []);
  return [...new Set([...figures, ...sides, ...(r.artifact ? [r.artifact] : []), ...(r.attachments ?? []), ...r.entries.flatMap((e) => (e.attachments as string[] | undefined) ?? [])])];
}

function figureAttachments(f: Figure): string[] {
  return "attachment" in f ? [f.attachment] : "html" in f ? f.attachments ?? [] : [];
}
/** Figure owners also count as attachment uses, so migrated evidence is not lost on the next contribution. */
export function figureOwners(s: Pick<State, "questions" | "backgrounds" | "results" | "history">): [string, Figure[]][] {
  return [
    ...s.questions.map((q): [string, Figure[]] => [q.id, [...(q.figures ?? []), ...q.options.flatMap((o) => o.preview ? [o.preview] : [])]]),
    ...s.backgrounds.map((b): [string, Figure[]] => [b.id, b.figures ?? []]),
    ...[...s.results, ...s.history].flatMap((r) => r.entries.map((e): [string, Figure[]] => [`${r.id}/${e.id}`, (e.figures as Figure[] | undefined) ?? []])),
  ];
}

/** The source file, revision, and known lines of one Code/diff entry. */
export type CodeLocation = { file: string; revision?: string; lines?: { first: number; last: number }; hunks?: (Hunk & { anchor: string })[] };
function codeLocation(e: Entry, anchor: string): CodeLocation {
  const loc: CodeLocation = { file: e.file as string, ...(e.revision !== undefined ? { revision: e.revision as string } : {}) };
  if (typeof e.line === "number") loc.lines = { first: e.line, last: e.line + linesOf(e.code as string).length - 1 };
  if (typeof e.diff === "string") loc.hunks = (parseDiff(e.diff) as { hunks: Hunk[] }).hunks.map((h, i) => ({ anchor: `${anchor}-h${i + 1}`, ...h }));
  return loc;
}

/** `picks` holds option labels only for an explicit pick; `why` says why an unresolved answer is not consent. */
export type AnswerView = CorrectionNotice & { state: AnswerState; why?: ResponseStatus | NonConsent; id?: string; time?: string; response?: AskResponse; notes?: PickNote[]; reading?: Reading; recorded_reading?: Reading; picks?: string[]; legacy?: Answer["legacy"] };
export type QuestionView = Question & { context: CorrectionNotice; result_links: ResultLink[]; answer: AnswerView; open: boolean; latest: boolean; retired?: { reason: string; time?: string }; decided_in?: string; asked_again_by: string[] };
export type DocView = {
  sections: { anchor: string; heading: string; blocks: Block[] }[];
  citations: { anchor: string; n: number; ref: string; source: string; text: string; cited_in: string[] }[]; citationsAnchor: string;
  limitations: string[]; limitationsAnchor: string;
  sources: string[]; sourceTexts: string[]; sourcesAnchor: string;
  figures: string[];
};
export type ComparisonView = Pick<ComparisonBody, "max_score" | "method" | "limits"> & {
  alternatives: (Alternative & { anchor: string })[];
  criteria: (Criterion & { anchor: string })[];
  /** One cell per alternative and criterion, in criteria order; a cell with no assessment is a gap. */
  cells: { alternative: string; criterion: string; anchor: string; assessment?: Assessment }[];
  verdict: ComparisonBody["verdict"] & { anchor: string };
};
/** One series' value of one measurement. `missing` holds the producer's reason, or no reason when it gave no value. */
export type ValueView = {
  series: string; label: string; baseline: boolean; anchor: string;
  value?: number; points?: MetricPoint[]; samples?: number | number[]; uncertainty?: Uncertainty; missing?: { reason?: string };
  /** Difference from the baseline series' value, and that difference as a percentage of it, when both were measured. */
  delta?: number; relative?: number; delta_unavailable?: true;
};
export type MetricsView = Omit<MetricsBody, "measurements"> & {
  baseline?: string;
  measurements: (Omit<Measurement, "values" | "chart"> & { anchor: string; chart?: Measurement["chart"] | { max: number }; values: ValueView[] })[];
};
export type ResultView = Omit<Result, "entries" | "document" | "comparison" | "metrics"> & CorrectionNotice & {
  /** The id this rendering of the Result anchors at: the Result id, or `<id>-r<n>` for an earlier revision. */
  anchor: string;
  revision: number;
  questions: string[];
  entries: (Entry & CorrectionNotice & { anchor: string; questions: string[]; location?: CodeLocation })[];
  doc?: DocView;
  comparison?: ComparisonView;
  metrics?: MetricsView;
  review?: ReviewRow[];
  shown: Attachment[];
  history: ResultView[];
};
export type AssumedView = Assumed & CorrectionNotice & { reopened_by?: string };
export type CloseView = Omit<Close, "decisions"> & { decisions: (Decision & CorrectionNotice & { current_answer: AnswerState; current_reading?: Reading; current_text: string; affected: boolean })[] };
export type StageView = Stage & {
  label: string;
  children: string[];
  background?: Background & CorrectionNotice & { sourceTexts: string[] };
  results: ResultView[];
  readings: (ReadingNote & CorrectionNotice)[];
  assumed: AssumedView[];
  items: ({ type: "round"; round: Round; questions: QuestionView[] } | { type: "close"; close: CloseView; latest: boolean })[];
  asked: QuestionView[];
  open_questions: number;
};
type PathState = "finished" | "in-progress" | "to-come" | "not-run";
type PathStep = { id: string; skills: string[]; state: PathState; stages: Pick<Stage, "id" | "skill" | "state">[] };
type MattPath = { grill: PathStep; spec: PathStep; branches: { id: string; steps: PathStep[] }[] };

const MATT_FLOW = {
  grill: { id: "grill", skills: ["grill-with-docs", "grill-me"] },
  spec: { id: "to-spec", skills: ["to-spec"] },
  branches: [
    { id: "one-session", steps: [{ id: "implement", skills: ["implement"] }] },
    { id: "multi-session", steps: [
      { id: "to-tickets", skills: ["to-tickets"] },
      { id: "implement-spec", skills: ["implement-spec"] },
    ] },
  ],
};

function mattPath(stages: Stage[]): MattPath | undefined {
  const matching = (step: { skills: string[] }) => stages.filter((st) => step.skills.includes(st.skill));
  const branchRan = (branch: typeof MATT_FLOW.branches[number]) => branch.steps.some((step) => matching(step).length);
  const selected = MATT_FLOW.branches.filter(branchRan);
  const specRan = matching(MATT_FLOW.spec).length > 0;
  if (!matching(MATT_FLOW.grill).length && !specRan && !selected.length) return;
  let latestBranch: string | undefined;
  let latestOrder = -1;
  for (const stage of stages) {
    if (stage.order <= latestOrder) continue;
    const branch = selected.find((b) => b.steps.some((step) => step.skills.includes(stage.skill)));
    if (branch) { latestBranch = branch.id; latestOrder = stage.order; }
  }
  const stepView = (step: { id: string; skills: string[] }, skipped: boolean): PathStep => {
    const recorded = matching(step).map(({ id, skill, state }) => ({ id, skill, state }));
    const state: PathState = recorded.some((st) => st.state === "in-progress") ? "in-progress"
      : recorded.length ? recorded.every((st) => st.state === "finished") ? "finished" : "not-run"
      : skipped ? "not-run" : "to-come";
    return { id: step.id, skills: recorded.length ? [...new Set(recorded.map((st) => st.skill))] : step.skills, state, stages: recorded };
  };
  const grill = stepView(MATT_FLOW.grill, specRan || selected.length > 0);
  const spec = stepView(MATT_FLOW.spec, selected.length > 0);
  const branches = (selected.length ? selected : MATT_FLOW.branches).map((branch) => ({
    id: branch.id,
    steps: branch.steps.flatMap((step, i) => {
      if (selected.length && branch.id !== latestBranch && !matching(step).length) return [];
      return [stepView(step, branch.steps.slice(i + 1).some((later) => matching(later).length > 0))];
    }),
  }));
  return { grill, spec, branches };
}
export type View = {
  flow: State["flow"]; revision: number; stages: StageView[]; lifecycle: Lifecycle[];
  reading: ReadingOrder;
  corrections: CorrectionView[];
  path?: MattPath;
  wayfinder?: WayfinderMap & { history: WayfinderMap[] };
  plan?: Plan;
  next: string[];
  topics: (Topic & CorrectionNotice & { sourceTexts: string[]; questions: string[] })[];
  sources: (Source & { cited_by: string[] })[];
  questions: Map<string, QuestionView>;
  attachments: (Attachment & { used_by: string[] })[];
  progress: ProgressView;
  migrated?: State["migrated"];
};

const words = (skill: string) => skill.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

function stageLabels(stages: Stage[]): Map<string, string> {
  const base = new Map(stages.map((st) => [st.id, st.ticket ? `${words(st.skill)} ${st.ticket.startsWith("#") ? st.ticket : `#${st.ticket}`}` : words(st.skill)]));
  const total = new Map<string, number>();
  for (const b of base.values()) total.set(b, (total.get(b) ?? 0) + 1);
  const seen = new Map<string, number>();
  return new Map(stages.map((st) => {
    const b = base.get(st.id)!;
    const n = (seen.get(b) ?? 0) + 1;
    seen.set(b, n);
    return [st.id, n === 1 ? b : `${b} ${n}`];
  }));
}

function answerView(s: State, q: Question, notice: CorrectionNotice): AnswerView {
  const a = s.answers.find((x) => x.question === q.id);
  const state = answerState(s, q.id);
  if (!a) return { state, ...notice };
  const reading = currentReading(s, q.id);
  const recorded = { ...notice, ...(a.id ? { id: a.id } : {}), ...(a.time ? { time: a.time } : {}), ...(a.response ? { response: a.response } : {}), ...(reading ? { reading } : {}), ...(notice.correction && a.reading ? { recorded_reading: a.reading } : {}), ...(a.legacy ? { legacy: a.legacy } : {}) };
  if (state === "picked") return { state, ...recorded, ...(a.notes ? { notes: a.notes } : {}), picks: a.response!.picks!.map((p) => optionLabel(q, p)) };
  if (state === "resolved" || state === "written" || a.legacy) return { state, ...recorded };
  return { state, why: reading && reading.outcome !== "resolved" ? reading.outcome : a.response!.status, ...recorded };
}

function comparisonView(c: ComparisonBody, anchor: string): ComparisonView {
  const alternatives = c.alternatives.map((a, j) => ({ ...a, anchor: `${anchor}-a${j + 1}` }));
  const criteria = c.criteria.map((k, i) => ({ ...k, anchor: `${anchor}-k${i + 1}` }));
  const cells = criteria.flatMap((k, i) => alternatives.map((a, j) => {
    const assessment = c.assessments.find((x) => x.alternative === a.ref && x.criterion === k.ref);
    return { alternative: a.ref, criterion: k.ref, anchor: `${anchor}-k${i + 1}-a${j + 1}`, ...(assessment ? { assessment } : {}) };
  }));
  const { max_score, method, limits } = c;
  return { alternatives, criteria, cells, max_score, method, limits, verdict: { ...c.verdict, anchor: `${anchor}-verdict` } };
}

function decimalPlaces(n: number): number {
  const [mantissa, exponent = "0"] = String(n).split(/e/i);
  return Math.max(0, (mantissa!.split(".")[1]?.length ?? 0) - Number(exponent));
}

function metricsView(m: MetricsBody, anchor: string): MetricsView {
  const baseline = m.series.find((x) => x.baseline)?.ref;
  const measurements = m.measurements.map((me, i) => {
    const at = `${anchor}-m${i + 1}`;
    if (me.bars) return { ...me, anchor: at, values: [] };
    const of = (series: string) => me.values.find((v) => v.series === series);
    const base = baseline === undefined ? undefined : of(baseline);
    const b = base && "value" in base ? base.value : undefined;
    const values = m.series.map((sr, j): ValueView => {
      const row = { series: sr.ref, label: sr.label, baseline: sr.baseline === true, anchor: `${at}-s${j + 1}` };
      const v = of(sr.ref);
      if (!v || "missing" in v) return { ...row, missing: v ? { reason: v.missing } : {} };
      const out: ValueView = { ...row, ...(v.value === undefined ? {} : { value: v.value }), ...(v.points ? { points: v.points } : {}), ...(v.samples !== undefined ? { samples: v.samples } : {}), ...(v.uncertainty ? { uncertainty: v.uncertainty } : {}) };
      if (b !== undefined && v.value !== undefined && !row.baseline) {
        const difference = v.value - b;
        const precision = Math.max(decimalPlaces(v.value), decimalPlaces(b));
        const delta = Number(precision <= 100 ? difference.toFixed(precision) : difference.toPrecision(14));
        if (Number.isFinite(delta)) {
          out.delta = delta;
          const relative = (delta / Math.abs(b)) * 100;
          if (b !== 0 && Number.isFinite(relative)) out.relative = relative;
        } else out.delta_unavailable = true;
      }
      return out;
    });
    const measured = values.flatMap((v) => (v.value === undefined ? [] : [v.value]));
    const drawable = measured.length > 0 && measured.every((x) => x >= 0);
    const { values: _, ...rest } = me;
    return { ...rest, anchor: at, values, ...(!me.chart && drawable ? { chart: { max: Math.max(...measured) || 1 } } : {}) };
  });
  return { ...m, ...(baseline ? { baseline } : {}), measurements };
}

function questionActivity(s: State, stages: Stage[]) {
  const asked = new Map(stages.map(stage => [stage.id, [...latestAsks(s, stage.id).values()]]));
  const retired = new Map(s.retirements.map(retirement => [retirement.question, retirement]));
  const open = new Map<string, Question>();
  const asking = new Map(s.questions.map((question, i) => [question.id, i]));
  for (let i = stages.length - 1; i >= 0; i--) {
    const stage = stages[i]!;
    if (stage.state !== "in-progress" || closedAt(s)) continue;
    const left = asked.get(stage.id)!.filter(({ id }) => !retired.has(id) && !settled(answerState(s, id)));
    // A round keeps the order of its form, and the round with the lowest Q number comes first.
    const lowest = new Map<string, number>();
    for (const { round, q } of left) lowest.set(round, Math.min(q, lowest.get(round) ?? q));
    left.sort((a, b) => lowest.get(a.round)! - lowest.get(b.round)! || asking.get(a.id)! - asking.get(b.id)!);
    for (const question of left) open.set(question.id, question);
  }
  return { asked, retired, open };
}

function wayfinderView(s: State): View["wayfinder"] {
  return s.wayfinder?.length ? { ...s.wayfinder.at(-1)!, history: s.wayfinder.slice(0, -1) } : undefined;
}

export function view(s: State): View {
  const corrections = correctionViews(s);
  const notice = (id: string): CorrectionNotice => ({
    correction: corrections.find(c => c.target.id === id),
    corrects: corrections.filter(c => c.replacement.id === id),
  });
  const sourceText = new Map(s.sources.map((x) => [x.id, x.text]));
  const ordered = s.stages.toSorted((a, b) => a.order - b.order);
  const labels = stageLabels(ordered);
  const activity = questionActivity(s, ordered);
  const decidedIn = new Map<string, string>();
  for (const c of [...s.closes].sort((a, b) => a.seq - b.seq)) for (const d of c.decisions) decidedIn.set(d.question, c.id);
  const latestIds = new Set([...activity.asked.values()].flatMap(asked => asked.map(q => q.id)));
  const questions = new Map<string, QuestionView>();
  for (const q of s.questions) {
    const answer = answerView(s, q, notice(endpointId({ kind: "reading", question: q.id })));
    const latest = latestIds.has(q.id);
    const retired = activity.retired.get(q.id);
    const qv: QuestionView = { ...q, context: notice(endpointId({ kind: "context", question: q.id })), result_links: (q.entries ?? []).flatMap((id) => { const link = resultLink(s, id); return link ? [link] : []; }), answer, latest, open: activity.open.has(q.id), asked_again_by: s.questions.filter((x) => x.again === q.id).map((x) => x.id) };
    if (retired) qv.retired = { reason: retired.reason, time: retired.time };
    if (decidedIn.has(q.id)) qv.decided_in = decidedIn.get(q.id);
    questions.set(q.id, qv);
  }
  const linking = (entry: string) => s.questions.filter((q) => q.entries?.includes(entry)).map((q) => q.id);
  const attachment = new Map(s.attachments.map((a) => [a.id, a]));
  const resultView = (r: Result, anchor: string, current: boolean): ResultView => {
    const { document: d, comparison: c, metrics: m, ...rest } = r;
    const rv: ResultView = {
      ...rest, ...notice(r.id), anchor, revision: r.revision ?? 1, shown: attachmentsOf(r).map((a) => attachment.get(a)!), history: [],
      questions: current ? linking(r.id) : [],
      entries: r.entries.map((e) => {
        const ea = `${anchor}-${e.id}`;
        return { ...e, ...notice(`${r.id}/${e.id}`), anchor: ea, questions: current ? linking(`${r.id}/${e.id}`) : [], ...(r.shape === "code" ? { location: codeLocation(e, ea) } : {}) };
      }),
    };
    if (r.axes) rv.review = r.axes.flatMap((axis): ReviewRow[] => {
      const findings = r.entries.filter((e) => e.axis === axis.axis);
      return findings.length ? findings.map((e) => ({
        ...axis, finding: e.title as string, impact: e.impact as string, location: e.location as string, blocking: e.blocking as boolean, target: `${anchor}-${e.id}`,
      })) : [{ ...axis }];
    });
    if (d) {
      const sections = d.sections.map((sec, i) => ({ ...sec, anchor: `${anchor}-s${i + 1}` }));
      const citesIn = (ref: string) => sections.filter((sec) => sec.blocks.some((b) => ("prose" in b ? [b.prose] : "list" in b ? b.list : "steps" in b ? b.steps.flatMap((step) => [step.title, step.text]) : "table" in b ? b.table.rows.flatMap((row) => row.cells) : []).some((t) => [...t.matchAll(CITE)].some((m) => m[1] === ref)))).map((sec) => sec.anchor);
      rv.doc = {
        sections,
        citations: d.citations.map((c, i) => ({ anchor: `${anchor}-c${i + 1}`, n: i + 1, ref: c.ref, source: c.source, text: sourceText.get(c.source)!, cited_in: citesIn(c.ref) })), citationsAnchor: `${anchor}-citations`,
        limitations: d.limitations, limitationsAnchor: `${anchor}-limitations`,
        sources: d.sources, sourceTexts: d.sources.map((x) => sourceText.get(x)!), sourcesAnchor: `${anchor}-sources`,
        figures: d.sections.flatMap((sec) => sec.blocks.flatMap((b) => ("figure" in b ? [b.figure] : []))),
      };
    }
    if (c) rv.comparison = comparisonView(c, anchor);
    if (m) rv.metrics = metricsView(m, anchor);
    if (current) rv.history = s.history.filter((h) => h.id === r.id).map((h) => resultView(h, `${r.id}-r${h.revision ?? 1}${h.edit === undefined ? "" : `-edit${h.edit}`}`, false));
    return rv;
  };
  const stages = ordered.map((st): StageView => {
    const bg = s.backgrounds.find((b) => b.stage === st.id);
    const results = s.results.filter((r) => r.stage === st.id).map((r) => resultView(r, r.id, true));
    const closes = s.closes.filter((c) => c.stage === st.id);
    const lastClose = closes.at(-1)?.id;
    const seqOfRound = (r: Round) => r.seq;
    const items = [
      ...s.rounds.filter((r) => r.stage === st.id).map((round) => ({ type: "round" as const, seq: seqOfRound(round), round, questions: s.questions.filter((q) => q.round === round.id).map((q) => questions.get(q.id)!) })),
      ...closes.map((close) => ({
        type: "close" as const, seq: close.seq, latest: close.id === lastClose,
        close: { ...close, decisions: close.decisions.map(d => {
          const id = endpointId({ kind: "decision", close: close.id, question: d.question });
          const head = correctionHead(s, id), key = endpointKey(head);
          const current = key?.kind === "decision" ? s.closes.find(c => c.id === key.close)?.decisions.find(d => d.question === key.question) : undefined;
          const answer = questions.get(d.question)!.answer;
          return { ...d, ...notice(id), current_answer: answer.state, ...(answer.reading ? { current_reading: answer.reading } : {}), current_text: current?.text ?? d.text, affected: head !== id || !!answer.correction };
        }) },
      })),
    ].sort((a, b) => a.seq - b.seq).map(({ seq: _, ...item }) => item);
    const asked = activity.asked.get(st.id)!.map(q => questions.get(q.id)!);
    return {
      ...st, label: labels.get(st.id)!, children: s.stages.filter((x) => x.parent === st.id).map((x) => x.id), results, items,
      readings: (s.readings ?? []).filter(r => r.stage === st.id).map(r => ({ ...r, ...notice(r.id) })),
      assumed: s.assumed.filter((a) => a.stage === st.id).map((a) => {
        const by = s.questions.find((q) => q.reopens === a.id)?.id;
        return { ...a, ...notice(a.id), ...(by ? { reopened_by: by } : {}) };
      }),
      asked,
      open_questions: st.state === "in-progress" ? asked.filter((q) => q.open).length : 0,
      ...(bg ? { background: { ...bg, ...notice(bg.id), sourceTexts: bg.sources.map((x) => sourceText.get(x)!) } } : {}),
    };
  });
  const citers = (id: string) => [
    ...s.backgrounds.filter((b) => b.sources.includes(id)).map((b) => b.id),
    ...s.topics.filter((t) => t.sources.includes(id)).map((t) => t.id),
    ...s.questions.filter((q) => q.today?.some((f) => f.source === id)).map((q) => q.id),
    ...s.results.filter((r) => r.document && (r.document.sources.includes(id) || r.document.citations.some((c) => c.source === id))).map((r) => r.id),
  ];
  const wayfinder = wayfinderView(s);
  return {
    flow: s.flow, revision: s.revision, stages, questions, progress: progressView(s), lifecycle: s.lifecycle, ...(s.migrated ? { migrated: s.migrated } : {}),
    reading: s.reading, corrections,
    path: mattPath(s.stages),
    ...(wayfinder ? { wayfinder } : {}),
    ...(s.plan ? { plan: s.plan } : {}),
    next: [...activity.open.keys()],
    topics: s.topics.map((t) => ({ ...t, ...notice(t.id), sourceTexts: t.sources.map((x) => sourceText.get(x)!), questions: s.questions.filter((q) => q.topics?.includes(t.id)).map((q) => q.id) })),
    sources: s.sources.map((x) => ({ ...x, cited_by: citers(x.id) })),
    attachments: s.attachments.map((a) => ({
      ...a,
      used_by: [...new Set([
        ...[...s.results, ...s.history].filter((r) => attachmentsOf(r).includes(a.id)).map((r) => r.id),
        ...figureOwners(s).filter(([, fs]) => fs.some((f) => figureAttachments(f).includes(a.id))).map(([id]) => id),
      ])],
    })),
  };
}

/** The `show` snapshot: ids, numbers, states, labels, and links, with no presentation markup. */
export function snapshot(v: View) {
  const sources = new Map(v.sources.map(source => [source.id, source.text]));
  return {
    flow: v.flow, revision: v.revision, open: v.lifecycle.at(-1)?.event !== "closed", lifecycle: v.lifecycle, ...(v.migrated ? { migrated: { from: v.migrated.from, sha256: v.migrated.sha256, time: v.migrated.time, anchors: v.migrated.anchors } } : {}),
    next: v.next,
    reading: v.reading, corrections: v.corrections,
    ...(v.path ? { path: v.path } : {}),
    ...(v.wayfinder ? { wayfinder: v.wayfinder } : {}),
    ...(v.plan ? { plan: v.plan } : {}),
    stages: v.stages.map((st) => ({
      id: st.id, label: st.label, skill: st.skill, ...(st.ticket ? { ticket: st.ticket } : {}), ...(st.parent ? { parent: st.parent } : {}), children: st.children,
      state: st.state, order: st.order, opened: st.opened, ...(st.finished ? { finished: st.finished } : {}),
      status: st.status, result: st.result, meaning: st.meaning, answers: st.answers, stops: st.stops,
      open_questions: st.open_questions,
      background: st.background?.id,
      background_correction: st.background?.correction, background_corrects: st.background?.corrects,
      readings: st.readings,
      ...(st.background?.figures ? { background_figures: st.background.figures } : {}),
      results: st.results.map((r) => ({
        id: r.id, shape: r.shape, revision: r.revision, ...(r.edit === undefined ? {} : { edit: r.edit }), ...(r.captured ? { captured: r.captured } : {}), ...(r.canonical ? { canonical: r.canonical } : {}), changed: r.changed,
        ...(r.demo ? { demo: { start: r.demo.start, states: r.demo.states.map((x) => x.name), actions: r.demo.actions.map((x) => x.name), values: r.demo.values.map((x) => x.name) } } : {}),
        ...(r.rows ? { rows: r.rows } : {}),
        ...(r.artifact ? { artifact: r.artifact } : {}),
        ...(r.review ? { review: r.review } : {}),
        ...(r.proofs ? { proofs: r.proofs } : {}),
        ...(r.script ? { script: r.script } : {}),
        ...(r.label ? { label: r.label } : {}),
        ...(r.changes ? { changes: r.changes } : {}),
        ...(r.columns ? { columns: r.columns } : {}),
        revisions: [...r.history, r].filter((x, i, all) => !all.slice(i + 1).some((later) => later.revision === x.revision)).map((x) => ({ revision: x.revision, ...(x.captured ? { captured: x.captured } : {}), ...(x.canonical ? { canonical: x.canonical } : {}), attachments: x.shown.map((a) => a.id) })),
        history: r.history.map((x) => ({ anchor: x.anchor, revision: x.revision, ...(x.edit === undefined ? {} : { edit: x.edit }), ...(x.changes ? { changes: x.changes } : {}), ...(x.canonical ? { canonical: x.canonical } : {}), attachments: x.shown.map((a) => a.id) })),
        attachments: r.shown.map((a) => a.id),
        questions: r.questions,
        correction: r.correction, corrects: r.corrects,
        entries: r.entries.map(({ anchor: _, ...e }) => ({ ...e, id: `${r.id}/${e.id}`, questions: e.questions })),
        ...(r.doc ? {
          document: {
            sections: r.doc.sections.map((sec) => sec.anchor),
            citations: r.doc.citations.map((c) => ({ anchor: c.anchor, n: c.n, source: c.source, cited_in: c.cited_in })),
            figures: r.doc.figures, limitations: r.doc.limitations.length, limitations_anchor: r.doc.limitationsAnchor, sources: r.doc.sources,
          },
        } : {}),
        ...(r.comparison ? {
          comparison: {
            max_score: r.comparison.max_score, method: r.comparison.method, limits: r.comparison.limits,
            alternatives: r.comparison.alternatives.map((a) => ({ ref: a.ref, anchor: a.anchor, attachments: a.attachments ?? [] })),
            criteria: r.comparison.criteria.map((k) => ({ ref: k.ref, anchor: k.anchor })),
            cells: r.comparison.cells.map((x) => ({ alternative: x.alternative, criterion: x.criterion, anchor: x.anchor, assessed: x.assessment !== undefined, score: x.assessment?.score })),
            verdict: { outcome: r.comparison.verdict.outcome, ...(r.comparison.verdict.alternative ? { alternative: r.comparison.verdict.alternative } : {}), anchor: r.comparison.verdict.anchor },
          },
        } : {}),
        ...(r.metrics ? {
          metrics: {
            ...(r.metrics.baseline ? { baseline: r.metrics.baseline } : {}),
            measurements: r.metrics.measurements.map((me) => ({
              ref: me.ref, anchor: me.anchor, unit: me.unit, ...(me.better ? { better: me.better } : {}), ...(me.verdict ? { verdict: me.verdict } : {}),
              ...(me.bars ? { bars: me.bars, name: me.name, chart: "bars" } : { chart: typeof me.chart === "string" ? me.chart : me.chart !== undefined }),
              ...(me.note ? { note: me.note } : {}), ...(me.finding ? { finding: me.finding } : {}), ...(me.x_unit ? { x_unit: me.x_unit } : {}),
              values: me.values.map(({ label: _, missing, ...x }) => ({ ...x, ...(missing ? { missing: true } : {}) })),
            })),
          },
        } : {}),
      })),
      assumed: st.assumed.map((a) => ({ id: a.id, example: a.example, correction: a.correction, corrects: a.corrects, ...(a.reopened_by ? { reopened_by: a.reopened_by } : {}) })),
      rounds: st.items.filter((i) => i.type === "round").map(({ round, questions }) => ({
        id: round.id, n: round.n, time: round.time, ...(round.now !== undefined ? { now: round.now } : {}), questions: questions.map((q) => q.id),
      })),
      questions: st.items.flatMap((i) => (i.type === "round" ? i.questions : [])).map((q) => ({
        id: q.id, q: q.q, latest: q.latest, open: q.open, answer: q.answer, ...(q.retired ? { retired: q.retired } : {}),
        ...(q.short_name ? { short_name: q.short_name } : {}),
        context: q.context,
        ...(q.brief ? { brief: q.brief } : {}),
        ...(q.today ? { today: q.today.map(({ text, source }) => ({ text, source: sources.get(source) ?? source })) } : {}),
        ...(q.multi !== undefined ? { multi: q.multi } : {}),
        ...(q.clears ? { clears: q.clears } : {}), ...(q.bigger !== undefined ? { bigger: q.bigger } : {}),
        ...(q.again ? { again: q.again } : {}), asked_again_by: q.asked_again_by, ...(q.reopens ? { reopens: q.reopens } : {}),
        ...(q.reopened_by_answer ? { reopened_by_answer: q.reopened_by_answer } : {}), ...(q.reopened_by_message ? { reopened_by_message: q.reopened_by_message } : {}),
        results: q.entries ?? [], result_links: q.result_links, topics: q.topics ?? [], ...(q.decided_in ? { decided_in: q.decided_in } : {}),
        ...(q.figures ? { figures: q.figures } : {}),
        ...(q.table ? { table: q.table } : {}),
        ...(q.needs ? { needs: q.needs } : {}),
        ...(q.options.some((o) => o.preview || o.recommended || o.as_today !== undefined) ? { options: q.options.map(({ label, preview, recommended, as_today }) => ({
          label, ...(preview ? { preview } : {}), ...(recommended !== undefined ? { recommended } : {}), ...(as_today !== undefined ? { as_today } : {}),
        })) } : {}),
      })),
      closes: st.items.filter((i) => i.type === "close").map((i) => ({
        id: i.close.id, time: i.close.time, decisions: i.close.decisions, assumed: i.close.assumed,
      })),
    })),
    topics: v.topics.map((t) => ({ id: t.id, questions: t.questions, ...(t.charts ? { charts: t.charts } : {}), ...(t.correction ? { correction: t.correction } : {}), ...(t.corrects.length ? { corrects: t.corrects } : {}) })),
    sources: v.sources.map((x) => ({ id: x.id, cited_by: x.cited_by })),
    attachments: v.attachments.map((a) => ({
      id: a.id, stage: a.stage, type: a.type, availability: a.availability, time: a.time, used_by: a.used_by,
      ...(a.revision ? { revision: a.revision } : {}), ...(a.file ? { file: `assets/${a.file}`, size: a.size } : {}), ...(a.from ? { from: a.from } : {}), ...(a.focus ? { focus: a.focus } : {}),
      ...(a.narrow ? { narrow: { ...a.narrow, file: `assets/${a.narrow.file}` } } : {}),
      ...(a.type === "artifact" ? { launch: a.launch, ...(a.runtime ? { runtime: a.runtime } : {}), ...(a.url ? { url: a.url } : {}), ...(a.reason ? { reason: a.reason } : {}), ...(a.bundle ? { bundle: a.bundle } : {}) } : {}),
    })),
    progress: progressSnapshot(v.progress),
  };
}
