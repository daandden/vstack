import { decisionNumber } from "./answerHistory";
import { diagramResult, foldedQuestionOutcome, hasRows, isDecided, type Flow, type QuestionView, type ReadingSection, type StageView } from "./flow";
import { shortReadingTime } from "./format";

type Round = Extract<ReadingSection, { type: "round" }>;
type Block = Round["blocks"][number];
export const day = (time: string) => shortReadingTime(time).replace(/ \d\d:\d\d$/, "");

export function finishedStatus(stage: StageView) {
  if (!stage.result) return stage.status;
  if (stage.finished && (stage.assumed.length || stage.asked.some(q => isDecided(q) || q.answer.recorded_reading?.outcome === "resolved"))) {
    return { decided: day(stage.finished), sentence: stage.result };
  }
  return { verdict: stage.status?.verdict, sentence: stage.result };
}

function destination(flow: Flow, q: QuestionView) {
  return { id: q.id, name: `${flow.stage.get(q.stage)!.label} Q${q.q}` };
}

export function changesAfter(flow: Flow, stage: StageView) {
  const changes = new Map<string, string>();
  const later = (id: string) => {
    const q = flow.question.get(id)!;
    if (q.stage === stage.id || changes.has(id)) return;
    const owner = flow.stage.get(q.stage)!;
    const close = owner.items.find(item => item.type === "close" && item.close.id === q.decided_in);
    const decision = close?.type === "close" && close.close.decisions.find(d => d.question === id);
    const outcome = isDecided(q) && (decision ? decision.text : q.answer.reading?.outcome === "resolved" && q.answer.reading.decision);
    changes.set(id, outcome || `${destination(flow, q).name}: ${q.title} ${foldedQuestionOutcome(q)}`);
  };
  for (const q of stage.asked) for (const id of q.asked_again_by) later(id);
  for (const a of stage.assumed) if (a.reopened_by) later(a.reopened_by);
  for (const c of flow.corrections) if (c.target.stage === stage.id) changes.set(c.replacement.anchor, c.reason);
  return Array.from(changes, ([id, text]) => ({ id, text }));
}

export function questionRow<B extends { id: string }>(flow: Flow, blocks: B[]) {
  const questions = blocks.map(block => flow.question.get(block.id)!);
  const last = questions.at(-1)!;
  const first = flow.rounds.get(questions[0]!.round)!;
  const count = blocks.length;
  const repetition = count === 2 ? `asked twice, first in round ${first.n}` : `asked ${count} times`;
  const next = flow.latestAttempt.get(last.id);
  const change = next && {
    ...destination(flow, next),
    text: next.answer.picks ? `Changed to ${next.answer.picks.map(label => label.replace(/^[A-Z]\.\s+/, "")).join(", ")} in` : "Asked again in",
  };
  const { response, reading } = last.answer;
  const quote = reading?.outcome === "resolved" && response?.text?.includes(reading.basis) ? reading.basis : undefined;
  const words = questions.every(q => q.answer.response?.status === "answered" && q.answer.response.text && !q.answer.picks && !q.answer.correction && !q.context.correction);
  const story = words ? questions.map((q, i) => {
    const date = flow.rounds.get(q.round)?.time;
    const ordinal = ["First time", "Second time", "Third time"][i] ?? `Attempt ${i + 1}`;
    const reason = questions[i + 1]?.brief?.asked_again_because;
    const interpretation = q.answer.reading;
    return {
      id: q.id, when: `${ordinal}${date ? `, ${day(date)}` : ""}.`, description: q.description,
      words: q.answer.response!.text, reason,
      reading: interpretation?.outcome === "resolved" ? interpretation.decision : interpretation?.unresolved,
    };
  }) : undefined;
  return {
    blocks, last, repetition, change, story,
    outcome: story && quote ? `You: “${quote}${response?.text?.endsWith(quote) ? "" : "…"}”` : foldedQuestionOutcome(last),
    options: `${last.options.length} ${last.options.length === 1 ? "option" : "options"}${reading?.outcome === "resolved" && !reading.maps_to ? ", none matched your words" : ""}`,
  };
}
export type FinishedQuestion = ReturnType<typeof questionRow<Block>>;

export function finishedSections(flow: Flow, stage: StageView, sections: ReadingSection[]) {
  const attempts = new Map<number, Block[]>();
  const rows: ({ type: "round"; id: string; round: Round["round"] }
    | { type: "question"; id: string; block: Block; repeated?: FinishedQuestion }
    | { type: "entry"; id: string; block: Block; expanded: boolean; summary?: string })[] = [];
  const decisions = [];
  let background;
  const aliases = [];
  for (const part of sections) {
    if (part.type !== "round") continue;
    for (const b of part.blocks) {
      const { q } = flow.question.get(b.id)!;
      const group = attempts.get(q);
      if (group) group.push(b);
      else attempts.set(q, [b]);
    }
  }
  for (const part of sections) {
    if (part.type === "round") {
      rows.push({ type: "round", id: part.id, round: part.round });
      for (const block of part.blocks) {
        const group = attempts.get(flow.question.get(block.id)!.q)!;
        if (group.at(-1) !== block) continue;
        rows.push({ type: "question", id: block.id, block, repeated: group.length > 1 ? questionRow(flow, group) : undefined });
      }
    } else if (part.type === "assumed") {
      aliases.push(`${part.id}-batch`);
      for (const block of part.blocks) {
        const pick = stage.assumed.find(a => a.id === block.id)!;
        const next = pick.reopened_by && flow.question.get(pick.reopened_by);
        const [choice, ...detail] = pick.pick.split("\n");
        decisions.push({
          pick, number: decisionNumber(pick.id), choice: choice!, detail: detail.join("\n"),
          reopened: next ? { ...destination(flow, next), state: isDecided(next) ? "picked" : "waiting", text: isDecided(next) ? "You changed this in" : "Reopened in" } : undefined,
        });
      }
    } else if (part.block.kind === "background" && stage.background) {
      const bg = stage.background;
      background = { ...bg, sourceTexts: bg.sourceTexts.filter(text => text !== bg.summary) };
    } else {
      const result = stage.results.find(r => r.id === part.id);
      const expanded = !!result && !!(result.script || result.quiz || stage.results.at(-1) === result && (result.metrics || hasRows(result) || diagramResult(result)));
      rows.push({ ...part, expanded, summary: result?.summary });
    }
  }
  const example = decisions.find(d => d.pick.example && !d.reopened && !d.pick.correction)?.pick.example;
  return { rows, decisions, background, aliases, hasRounds: attempts.size > 0,
    count: `${decisions.length}${example ? `, for example: ${example}` : ""}` };
}
export type FinishedSections = ReturnType<typeof finishedSections>;
