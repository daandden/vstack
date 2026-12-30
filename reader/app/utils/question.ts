import { askLabel, foldedQuestionOutcome, questionOutcome, type Flow, type QuestionView } from "./flow";

function attempts(flow: Flow, current: QuestionView) {
  const previous = [];
  while (current.again) {
    const question = flow.question.get(current.again);
    if (!question) break;
    const { response, legacy, picks } = question.answer;
    previous.push({
      question,
      picks: picks?.join(", "),
      words: response?.status === "answered" ? response.text : legacy?.other ?? legacy?.note,
      outcome: current.brief?.asked_again_because,
      status: foldedQuestionOutcome(question),
    });
    current = question;
  }
  return previous.reverse();
}

export function questionFor(flow: Flow, q: QuestionView) {
  const previous = attempts(flow, q);
  const times = previous.length + 1;
  const repetition = times === 1 ? undefined : times === 2 ? "Asked again" : times === 3 ? "Third time" : `Asked ${times} times`;
  const stage = flow.stage.get(q.stage)!;
  const links: { anchor: string; title: string; entry?: string }[] = [];
  if (stage.background) links.push({ anchor: stage.background.id, title: `Background · ${stage.background.title}` });
  links.push(...q.result_links);
  for (const id of q.topics ?? []) {
    const topic = flow.topics.find(t => t.id === id);
    if (topic) links.push({ anchor: id, title: `Topic · ${topic.title}` });
  }
  const latest = flow.latestAttempt.get(q.id);
  const stageName = (other: QuestionView) => other.stage === q.stage ? "" : ` in ${flow.stage.get(other.stage)?.label}`;
  return {
    number: `Q${q.q}` + (repetition ? ` · ${repetition}${q.brief?.again_note ? `, ${q.brief.again_note}` : ""}` : ""),
    previous, links,
    facts: q.today?.map(({ text }) => {
      const lead = /^\*\*([^*]+)\*\*/.exec(text);
      return lead ? { lead: lead[1], text: text.slice(lead[0].length) } : { text };
    }) ?? [],
    outcome: q.open ? undefined : questionOutcome(q),
    latest: latest && { id: latest.id, label: askLabel(flow, latest.id) + stageName(latest), outcome: questionOutcome(latest) },
    otherAttempts: q.asked_again_by.filter(id => id !== latest?.id).map(id => {
      const other = flow.question.get(id)!;
      return { id, label: `Q${other.q}${stageName(other)}` };
    }),
    reopened: q.reopens ? flow.stages.flatMap(s => s.assumed).find(a => a.id === q.reopens) : undefined,
    options: q.options.map((option, index) => ({
      ...option,
      letter: String.fromCharCode(65 + index),
      title: q.needs ? option.label.replace(/^[A-Z]\.\s+/, "") : option.label,
      picked: q.answer.picks?.includes(option.label),
    })),
  };
}
