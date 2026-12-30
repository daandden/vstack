import type { Canonical, ResultView } from "#flow/model.ts";
import { diagramResult, type Flow } from "./flow";
import { bold, inline, prose, SHAPE_LABELS, shortReadingTime } from "./format";
import { mediaSection } from "./resultFiles";
import { excerptFor } from "./review";

const ORDINALS = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth"];
const versionName = (n: number) => ORDINALS[n - 1] ? `${ORDINALS[n - 1]} version` : `Version ${n}`;
const OLDER_SHOWN = 5;

/** A Document that reads as text. One that only holds a figure keeps its figure layout. */
export const isDocument = (r: ResultView) => !!r.doc && !diagramResult(r) && !mediaSection(r);

/** What a version changed and why, for each edit that made it. Empty when the version recorded nothing. */
export function changesOf(version: ResultView) {
  return (version.changes ?? []).map((change, i) => {
    const { repair, location, diff } = change;
    const finding = repair && version.entries.find(entry => entry.id === repair.entry);
    const text = change.what ?? change.added ?? `“${finding?.title ?? "The finding"}” is now ${repair?.state.replaceAll("-", " ")}.`;
    return {
      title: change.title, lead: change.added === undefined ? "What changed:" : "It added:",
      text: inline(/[.!?]$/.test(text) ? text : `${text}.`), why: inline(change.why),
      excerpt: diff === undefined ? undefined : excerptFor({ id: "change", changed: version.changed, anchor: `${version.anchor}-change-${i + 1}`, location, diff } as unknown as ResultView["entries"][number]),
    };
  });
}

/** The replaced versions of a Result, newest first. */
export function olderVersions(r: ResultView) {
  if (r.quiz || !r.history.length) return;
  const rows = r.history.map((version, i) => ({
    id: `${version.anchor}-version`, href: `#${version.anchor}`, name: versionName(i + 1),
    outcome: version.captured ? `${shortReadingTime(version.captured)} · replaced` : "replaced",
    changes: changesOf(version), summary: version.summary && prose(version.summary),
  })).reverse();
  const rest = rows.slice(OLDER_SHOWN);
  return { rows: rows.slice(0, OLDER_SHOWN), rest, more: rest.length ? `Show ${rest.length} older ${rest.length === 1 ? "version" : "versions"}` : undefined };
}

/** A tracker link the author wrote, which stands beside the way back. */
function trackerLink(c: Canonical | undefined) {
  return c && "tracker" in c && /^\[[^\]]+\]\([^)]+\)$/.test(c.tracker) ? { html: inline(c.tracker), title: `Captured at ${c.revision}` } : undefined;
}

/** An older version keeps the anchor that links to it already use. The current one stands beside its own card. */
const wholeId = (r: ResultView, version: ResultView) => version.anchor === r.id ? `${r.id}-whole` : version.anchor;

export function documentPage(r: ResultView, version = r) {
  const at = r.history.indexOf(version);
  const name = r.history.length ? versionName(at < 0 ? r.history.length + 1 : at + 1) : undefined;
  const kind = r.label ?? SHAPE_LABELS.document!;
  const noun = /^[A-Z][^A-Z]*$/.test(kind) ? kind.toLowerCase() : kind;
  return {
    label: name ? `${kind}, ${name.toLowerCase()}` : kind,
    time: version.captured && shortReadingTime(version.captured),
    summary: version.summary && bold(prose(version.summary)), changes: changesOf(version),
    /** The whole text has its own view once a newer version says what changed. */
    whole: r.history.length ? { id: wholeId(r, version), link: `Read the whole ${noun}`, back: r.changes?.length ? "back to what changed" : "back to the stage" } : undefined,
    replacedBy: at < 0 ? undefined : `${versionName(r.history.length + 1).toLowerCase()}`,
    tracker: trackerLink(version.canonical),
  };
}
export type DocumentPage = ReturnType<typeof documentPage>;

export function headingsOf({ doc }: ResultView) {
  if (!doc) return [];
  return [
    ...doc.sections.map(({ anchor, heading }) => ({ id: anchor, label: heading })),
    ...(doc.limitations.length ? [{ id: doc.limitationsAnchor, label: "Limits" }] : []),
    ...(doc.citations.length ? [{ id: doc.citationsAnchor, label: "Citations" }] : []),
  ];
}

export type OpenDocument = { stage: string; result: string; anchor: string; id: string };

/** The whole Document that holds `id`. A Document with one version stands open in its Stage, so it has none. */
export function documentAt(flow: Pick<Flow, "stages" | "aliases">, id: string): OpenDocument | undefined {
  const target = flow.aliases.get(id) ?? id;
  for (const stage of flow.stages) for (const r of stage.results) {
    if (!r.history.length || !target.startsWith(r.id) || !isDocument(r)) continue;
    const compared = r.history.find(old => target === `${r.id}-changes-${old.changed}`);
    const version = compared ?? [r, ...r.history].find(({ anchor }) => (anchor !== r.id && target === anchor)
      || target.startsWith(`${anchor}-`) && /^(?:whole|s\d|c\d|citations|limitations|sources|attachment)/.test(target.slice(anchor.length + 1)));
    if (version) return { stage: stage.id, result: r.id, anchor: version.anchor, id: wholeId(r, version) };
  }
}

export function openedDocument(flow: Flow, open: OpenDocument | undefined, stage: string) {
  if (open?.stage !== stage) return;
  const r = flow.stage.get(stage)?.results.find(result => result.id === open.result);
  const version = r && [r, ...r.history].find(({ anchor }) => anchor === open.anchor);
  if (version) return { r, version, page: documentPage(r, version) };
}

const LONG_LIST = 10, FIRST_ITEMS = 4;

/** The blocks of a section as the page draws them. */
export function documentBlocks(section: NonNullable<ResultView["doc"]>["sections"][number]) {
  return section.blocks.map((block, i) => {
    const id = `${section.anchor}-b${i + 1}`;
    if ("list" in block && block.list.length > LONG_LIST) {
      const rest = block.list.slice(FIRST_ITEMS);
      return { id, block, items: block.list.slice(0, FIRST_ITEMS), rest, more: `Show the other ${rest.length} points` };
    }
    if ("list" in block) return { id, block, items: block.list, rest: [] };
    if ("code" in block && block.source && block.language !== "mermaid") {
      const line = Number(/:(\d+)(?:-\d+)?$/.exec(block.source)?.[1] ?? 1);
      return { id, block, excerpt: excerptFor({ id, changed: 0, anchor: id, file: block.source, code: block.code, language: block.language, line } as unknown as ResultView["entries"][number]) };
    }
    return { id, block };
  });
}
