import { linesOf, parseDiff, type DiffLine } from "#flow/code.ts";
import type { Figure, ResultView, StageView } from "#flow/model.ts";
import { AXIS_LABELS, inline, prose, shortReadingTime } from "./format";

type Entry = ResultView["entries"][number];

export function reviewStatus(stage: StageView | undefined) {
  if (!stage?.status?.verdict) return;
  const review = stage.results.find(result => result.review);
  if (review?.entries.some(entry => entry.blocking) || (stage.skill === "code-review" && stage.state === "in-progress")) return stage.status;
}

export function excerptFor(entry: Entry) {
  const anchor = entry.anchor;
  const diff = typeof entry.diff === "string";
  const file = String(entry.file ?? entry.location);
  const first = entry.line as number | undefined;
  const source: DiffLine[] = diff
    ? (parseDiff(entry.diff as string) as { lines: DiffLine[] }).lines
    : linesOf(entry.code as string).map((text, i) => ({ kind: "ctx", text, old: first === undefined ? undefined : first + i }));
  const lines = source.map((line, i) => {
    const { kind, old, new: next } = line;
    const marked = !diff && entry.mark === (first ?? 1) + i;
    const id = kind === "hunk" ? `${anchor}-h${line.hunk}` : old !== undefined ? `${anchor}-L${old}` : next !== undefined ? `${anchor}-R${next}` : undefined;
    return {
      id, old, next, other: old !== undefined && next !== undefined ? `${anchor}-R${next}` : undefined,
      kind: marked ? "marked" : kind, hidden: kind === "hunk" || kind === "meta",
      gutter: kind === "add" ? "+" : kind === "del" ? "-" : next ?? old,
      text: diff && (old !== undefined || next !== undefined) ? line.text.slice(1) : line.text,
    };
  });
  return { file, lines, language: entry.language as string | undefined, revision: entry.revision as string | undefined };
}

function findingFor(entry: Entry) {
  const repair = entry.repair as string | undefined;
  const location = String(entry.location);
  const action = String(entry.action);
  const evidence = String(entry.evidence);
  const showLocation = !entry.diff && !evidence.includes(location);
  const suggested = !entry.blocking;
  return {
    entry, id: entry.anchor, title: String(entry.title), repair: repair?.replaceAll("-", " "),
    state: repair === "being-fixed" ? "in-progress" : repair === "fixed" ? "finished" : "unknown",
    label: /^(finding|issue|suggestion)$/i.test(String(entry.label)) ? undefined : String(entry.label),
    impact: inline(String(entry.impact)), action: inline(action),
    inlineFix: suggested && (repair === "fixed" || repair === "not-tested" || repair === "skipped"),
    evidence: evidence === location && (entry.diff || action.includes(evidence)) ? undefined : inline(evidence),
    location: showLocation ? inline(location) : undefined,
    excerpt: entry.diff ? excerptFor(entry) : undefined, figures: entry.figures as Figure[] | undefined,
  };
}
export type Finding = ReturnType<typeof findingFor>;

export function reviewFor(result: ResultView, firstReview?: string) {
  const required = result.entries.filter(e => e.blocking);
  const optional = result.entries.filter(e => !e.blocking);
  const onlySuggestions = !required.length && !!optional.length;
  const groups = [required, optional].flatMap(entries => {
    if (!entries.length) return [];
    const blocking = entries === required;
    const count = blocking ? 7 : onlySuggestions ? 3 : 2;
    const rows = entries.map(findingFor);
    const rest = rows.slice(count);
    const fixed = rest.every(row => row.repair === "fixed");
    return [{
      id: `${result.anchor}-${blocking ? "required" : "suggestions"}`,
      label: onlySuggestions ? undefined : `${blocking ? "Must be fixed" : "Suggestions"} · ${entries.length}`,
      state: blocking ? "failed" : "unknown", rows: rows.slice(0, count), rest,
      more: rest.length ? `Show ${rest.length} more${fixed ? " that are fixed" : ""}` : undefined,
    }];
  });
  const axes = (result.axes ?? []).filter(axis => axis.status !== "findings" || axis.reason).map(axis => ({
    ...axis, name: AXIS_LABELS[axis.axis], state: axis.status === "clean" ? "finished" : axis.status === "blocked" ? "failed" : "unknown",
  }));
  const proofs = result.proofs && {
    ...result.proofs, entries: result.proofs.entries.map((proof, i) => ({
      id: `${result.anchor}-proof-${i + 1}`, label: proof.tested, outcome: proof.outcome,
      state: proof.outcome === "passed" ? "finished" : proof.outcome,
      text: prose([proof.detail, proof.failure, proof.evidence].filter(Boolean).join(" ")),
    })),
  };
  return { groups, axes, proofs, first: firstReview !== result.id ? firstReview : undefined, label: onlySuggestions ? "Suggestions" : "Code review" };
}

export function reviewHeader(result: ResultView, review?: ReturnType<typeof reviewFor>) {
  if (!review && result.shape !== "code") return;
  return {
    label: review?.label ?? result.label ?? "Code",
    time: result.captured && shortReadingTime(result.captured),
    summary: result.summary && prose(result.summary).replace(/^<p>\*\*([^*<]+)\*\*/, "<p><strong>$1</strong>"),
  };
}
