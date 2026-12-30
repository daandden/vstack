import type { Attachment } from "#flow/model.ts";
export type Cites = Map<string, { anchor: string; n: number }>;

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function renderInline(s: string, links: "anchor" | "label"): string {
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|#)[^)\s]+)\)/g, (_, t, u) =>
      links === "label" ? t : `<a href="${u}"${u.startsWith("#") ? "" : ' rel="noreferrer"'}>${t}</a>`);
}

export function inlineLinkLabel(s: string): string {
  return renderInline(s, "label");
}

export function inline(s: string, cites?: Cites): string {
  const out = renderInline(s, "anchor");
  if (!cites) return out;
  return out.replace(/\[@([a-z0-9][a-z0-9-]*)\]/g, (m, ref) => {
    const c = cites.get(ref);
    return c ? `<a class="cite" href="#${c.anchor}" aria-label="Citation ${c.n}">[${c.n}]</a>` : m;
  });
}

export function prose(s: string, cites?: Cites): string {
  return s
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((block) => {
      const lines = block.split("\n").map((l) => l.trim());
      if (lines.every((l) => l.startsWith("- "))) return `<ul class="bullets">${lines.map((l) => `<li>${inline(l.slice(2), cites)}</li>`).join("")}</ul>`;
      return `<p>${inline(lines.join(" "), cites)}</p>`;
    })
    .join("");
}

/** Turns `**words**` into strong text, also around inline code and links. */
export const bold = (html: string) => html.replace(/<code>[^<]*<\/code>|<[^>]+>|\*\*((?:[^*<]|<code>[^<]*<\/code>|<a [^>]*>[^<]*<\/a>)+)\*\*/g,
  (match, text?: string) => text ? `<strong>${text}</strong>` : match);

export const withoutQuestionNumber = (caption: string) => caption.replace(/^Q\d+ · /, "");
export const UNKNOWN_EXAMPLE = "Unrecorded example identity, theme, or viewport: unknown.";

/** The attachment facts a figure's `Source` disclosure lists after its kind. */
export function sourceFacts(a: Attachment): { state: string; revision?: string; from?: string } {
  const state = a.availability === "unavailable" ? "Unavailable" : a.availability === "external" ? "Runs outside this page" : "Captured";
  const revision = a.revision && (a.availability === "captured" ? a.revision.slice(0, 12) : a.revision);
  return { state, ...(revision ? { revision } : {}), ...(a.from ? { from: a.from.path } : {}) };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatTime(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}, ${m[4]}:${m[5]}` : iso;
}

export function shortReadingTime(iso: string): string {
  const match = iso.match(/^\d{4}-(\d{2})-0?(\d{1,2})T(\d{2}:\d{2})/);
  return match ? `${match[2]} ${MONTHS[Number(match[1]) - 1]} ${match[3]}` : iso;
}

const eventClock = /^T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

function eventParts(iso: string) {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})(.*)$/);
  if (!m) return;
  const t = m[4]!.match(eventClock);
  return { year: m[1]!, day: `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}`, clock: t && `${t[1]}:${t[2]}${t[3] && t[3] !== "00" ? `:${t[3]}` : ""}`, offset: t?.[4] };
}

export function eventTime(iso: string): string {
  const p = eventParts(iso);
  if (!p) return iso;
  return p.clock ? `${p.day} ${p.year}, ${p.clock} ${p.offset === "Z" ? "UTC" : p.offset}` : `${p.day} ${p.year}`;
}

/** A Timeline row names the day only when it changes, and an offset only when it is not UTC. */
export function eventRowTime(iso: string, previous?: string): string {
  const p = eventParts(iso);
  if (!p) return iso;
  if (!p.clock) return `${p.day} ${p.year}`;
  if (previous?.startsWith(iso.slice(0, 10)) && previous.slice(10).match(eventClock)?.[4] === p.offset) return p.clock;
  return `${p.day} ${p.clock}${p.offset === "Z" ? "" : ` ${p.offset}`}`;
}

export const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Number((n / 1024).toFixed(1))} KB` : `${Number((n / 1024 / 1024).toFixed(1))} MB`);
export const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
export const demoValue = (v: number | boolean | string) => (typeof v === "boolean" ? (v ? "yes" : "no") : String(v));

export const STATE_LABELS: Record<string, string> = { "not-started": "Not started", "in-progress": "In progress", finished: "Finished" };
export const CLAIM_LABELS: Record<string, string> = { confirmed: "confirmed", cleared: "cleared", unproven: "unproven" };
export const TYPE_LABELS: Record<string, string> = { image: "Image", video: "Video", svg: "SVG figure", mermaid: "Mermaid diagram", file: "File", trace: "Trace", evidence: "Captured evidence", artifact: "Runnable artifact" };
export const TASK_LABELS: Record<string, string> = { pending: "To do", active: "Active", done: "Done", skipped: "Skipped", inapplicable: "Does not apply" };
export const END_LABELS: Record<string, string> = { commit: "Commit", "open-pr": "Open PR", "merge-ready": "Merge-ready", shipped: "Shipped" };
export const inlineEndLabel = (value: string) => END_LABELS[value]?.replace(/^./, first => first.toLowerCase());
export const PR_LABELS: Record<string, string> = { open: "Open", merged: "Merged", closed: "Closed" };
export const CHECK_LABELS: Record<string, string> = { passed: "Passed", failed: "Failed", pending: "Pending" };
export const OUTCOME_LABELS: Record<string, string> = { succeeded: "succeeded", failed: "failed", blocked: "blocked", skipped: "skipped", unknown: "outcome unknown", noted: "noted" };
export const AXIS_LABELS: Record<string, string> = { standards: "Standards", spec: "Spec", "blast-radius": "Blast radius" };
export const REVIEW_LABELS: Record<string, string> = { findings: "findings", clean: "clean", skipped: "skipped", unavailable: "unavailable", blocked: "blocked" };
export const VERDICT_LABELS: Record<string, string> = { chosen: "chosen", tie: "tie", inconclusive: "inconclusive" };
export const MEASURE_LABELS: Record<string, string> = { better: "reported better", worse: "reported worse", "no-difference": "reported no measurable difference", inconclusive: "reported inconclusive" };
const ENTRY_LETTERS: Record<string, string> = { code: "C", ledger: "L", review: "F", cards: "F" };
export const entryTag = (shape: string, id: string) => `${ENTRY_LETTERS[shape] ?? "E"}${id.slice(1)}`;
export const PROVENANCE: Record<string, string> = { picked: "your pick", written: "your recorded words", resolved: "read from your words", unresolved: "not your answer", open: "not answered" };
export const SHAPE_LABELS: Record<string, string> = { cards: "Cards", review: "Review", ledger: "Ledger", table: "Table", document: "Document", code: "Code", timeline: "Timeline", prototype: "Prototype", comparison: "Comparison", metrics: "Metrics", quiz: "Quiz", script: "Script", demo: "Demo" };
