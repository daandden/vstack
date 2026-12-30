import type { ComputedRef, InjectionKey } from "vue";
import type { Flow, QuestionView } from "./flow";
import type { PickerPresence } from "#flow/host-api.ts";
import { missingAnswer } from "./answerHistory";

export const roundKey: InjectionKey<ComputedRef<ReturnType<typeof roundFor>>> = Symbol("round");

export function reportedQuestion(flow: Flow, stage: string, pickers: PickerPresence[]) {
  const id = pickers.findLast(p => p.stage === stage && p.question)?.question;
  const q = id && flow.question.get(id);
  return q && q.stage === stage && q.open && q.answer.state === "open" ? q : undefined;
}

export function roundFor(flow: Flow, q: QuestionView | undefined, picker?: QuestionView) {
  if (!q?.open) return;
  const missed = picker?.round !== q.round && (missingAnswer(q) || missingAnswer(q.again ? flow.question.get(q.again) : undefined));
  if (missed) {
    const waiting = flow.waiting.byStage.get(q.stage)?.items.map(item => item.q) ?? [];
    const position = waiting.findIndex(other => other.id === q.id);
    const next = waiting[position + 1];
    if (waiting.length < 2) return;
    return {
      id: q.id, label: `${position + 1} of ${waiting.length} without an answer`, reported: false, earlier: [],
      links: next ? [{ id: next.id, prefix: "next: ", label: `Q${next.q}${next.short_name ? `, ${next.short_name}` : ""}` }] : [],
    };
  }
  if (q.answer.state !== "open") return;
  const item = flow.stage.get(q.stage)?.items.find(i => i.type === "round" && i.round.id === q.round);
  if (item?.type !== "round" || item.questions.length < 2) return;
  const questions = item.questions;
  const position = questions.findIndex(other => other.id === q.id);
  const shown = picker?.round === q.round ? questions.findIndex(other => other.id === picker.id) : -1;
  const links: { id: string; label: string; prefix?: string }[] = [];
  let next = true;
  const earlier = [];
  for (const [index, other] of questions.entries()) {
    if (index === position || !other.open || other.answer.state !== "open") continue;
    const number = `Q${other.q}`;
    if (index === shown) {
      links.unshift({ id: other.id, label: `back to ${number}, in the picker now` });
    } else if (index < shown && index < position) {
      earlier.push({ id: other.id, label: `${number} ${other.short_name ?? other.title}` });
    } else {
      const prefix = index > position && next ? "next: " : "";
      if (prefix) next = false;
      links.push({ id: other.id, prefix, label: other.short_name ? `${number}, ${other.short_name}` : number });
    }
  }
  return { id: q.id, label: `${position + 1} of ${questions.length} in this round`, links, earlier, reported: shown >= 0 };
}
