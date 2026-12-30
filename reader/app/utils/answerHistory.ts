import type { Flow, QuestionView, StageView } from "./flow";

export const decisionNumber = (id: string) => id.replace(/^assumed-(\d+)$/, "D$1");

export function standingDecisions(assumed: { pick: StageView["assumed"][number] }[]) {
  let count = 0, first = Infinity, last = 0;
  for (const { pick } of assumed) {
    if (pick.reopened_by || pick.correction) continue;
    const number = Number(pick.id.slice("assumed-".length));
    first = Math.min(first, number);
    last = Math.max(last, number);
    count++;
  }
  if (!count) return { count };
  if (count === 1) return { count, label: `D${first} still stands` };
  const label = last - first + 1 === count ? `D${first} to D${last}` : `${count} other agent decisions`;
  return { count, label: `${label} still stand` };
}

export function missingAnswer(q?: QuestionView) {
  switch (q?.answer.response?.status) {
    case "cancelled": return "you closed the picker";
    case "timed-out": return "timed out";
    case "empty": return "empty answer";
  }
}

export function pickNotes(flow: Flow, q: QuestionView) {
  return q.answer.notes?.map(note => ({
    text: note.text, reading: note.reading,
    option: q.answer.picks!.length > 1 ? note.option : undefined,
    images: note.images?.map(id => flow.attachments.find(a => a.id === id)!),
  }));
}

type Reopened = {
  decision: StageView["assumed"][number]; number?: string; lead?: string; pick?: string;
  source?: { id?: string; label: string; notes: NonNullable<ReturnType<typeof pickNotes>> };
};
export function reopenedDecision(flow: Flow, q: QuestionView): Reopened | undefined {
  if (!q.reopens) return;
  const decision = flow.decided.assumed.find(({ pick }) => pick.id === q.reopens)?.pick;
  if (!decision) return;
  const about = {
    decision, lead: decision.pick.startsWith("to ") ? "The agent had decided" : "The agent had decided:",
    pick: /[.!?]$/.test(decision.pick) ? decision.pick : `${decision.pick}.`,
    number: decisionNumber(decision.id),
  };
  const message = q.reopened_by_message;
  if (message) return { ...about, source: { label: "chat", notes: [{ text: message, reading: "", option: undefined, images: undefined }] } };
  const source = q.reopened_by_answer && flow.question.get(q.reopened_by_answer);
  if (!source) return { decision };
  const { response, reading } = source.answer;
  const notes = pickNotes(flow, source) ?? [];
  const text = response?.text;
  const interpretation = reading?.outcome === "resolved" ? reading.decision : reading?.unresolved;
  if (text) notes.push({ text, reading: interpretation ?? "", option: response.note_on, images: undefined });
  return { ...about, source: { id: source.id, label: `Q${source.q}`, notes } };
}
