import type { Figure } from "#flow/model.ts";
import { prose, withoutQuestionNumber } from "./format";
import { askLabel, foldedQuestionOutcome, questionOutcome, type Flow, type QuestionView } from "./flow";
import { missingAnswer, pickNotes, reopenedDecision } from "./answerHistory";

function attempts(flow: Flow, current: QuestionView) {
  const stage = current.stage;
  const previous = [];
  while (current.again) {
    const question = flow.question.get(current.again);
    if (!question) break;
    const { response, legacy, picks } = question.answer;
    previous.push({
      question,
      notes: pickNotes(flow, question),
      picks: question.stage === stage ? picks?.map(label => label.replace(/^[A-Z]\.\s+/, "")).join(", ") : picks?.join(", "),
      words: response?.status === "answered" ? response.text : legacy?.other ?? legacy?.note,
      outcome: current.brief?.asked_again_because,
      status: foldedQuestionOutcome(question),
    });
    current = question;
  }
  return previous.reverse();
}

function questionFigures(flow: Flow, figures: Figure[] = []) {
  const groups = [];
  const media = (figure: Figure) => {
    const a = "attachment" in figure ? flow.attachments.find(a => a.id === figure.attachment) : undefined;
    return {
      figure, caption: a && withoutQuestionNumber(a.caption),
      note: a?.description && /^[^\r\n\u0085\u2028\u2029]{1,80}$/u.test(a.description) ? a.description : undefined,
    };
  };
  for (let i = 0; i < figures.length; i++) {
    const first = figures[i]!, next = figures[i + 1];
    const before = media(first);
    if (first.kind !== "before-after" || next?.kind !== "before-after") {
      groups.push({ id: first.id, ...before });
      continue;
    }
    const after = media(next);
    groups.push({
      id: first.id, caption: before.caption === after.caption ? before.caption : undefined,
      pair: [
        { ...before, label: "Today", problem: first.problem === "before" },
        { ...after, label: "With the change", problem: first.problem === "after" },
      ],
    });
    i++;
  }
  return groups;
}

export function questionFor(flow: Flow, q: QuestionView) {
  const previous = attempts(flow, q);
  const times = previous.length + 1;
  const repetition = times === 1 ? undefined : times === 2 ? "Asked again" : times === 3 ? "Third time" : `Asked ${times} times`;
  const stage = flow.stage.get(q.stage)!;
  const links: { anchor: string; title: string; entry?: string }[] = [];
  if (stage.background && stage.state !== "finished") links.push({ anchor: stage.background.id, title: `Background · ${stage.background.title}` });
  links.push(...q.result_links);
  for (const id of q.topics ?? []) {
    const topic = flow.topics.find(t => t.id === id);
    if (topic) links.push({ anchor: id, title: `Topic · ${topic.title}` });
  }
  const latest = flow.latestAttempt.get(q.id);
  const stageName = (other: QuestionView) => other.stage === q.stage ? "" : ` in ${flow.stage.get(other.stage)?.label}`;
  const description = q.multi && q.brief?.no_recommendation ? `${q.description} ${q.brief.no_recommendation}` : q.description;
  const reopened = reopenedDecision(flow, q);
  const missed = q.open && missingAnswer(q);
  const priorMiss = q.open && missingAnswer(previous.at(-1)?.question);
  const note = q.brief?.again_note;
  const separator = note?.startsWith(":") ? "" : times === 2 ? " " : ", ";
  const repeat = priorMiss ? `${repetition}: ${priorMiss}` : repetition && `${repetition}${note ? separator + note : ""}`;
  const number = [`Q${q.q}`, repeat, reopened?.number && `Was agent decision ${reopened.number}`, missed && `waits for you · ${missed}`, q.multi && "Pick all that apply"];
  return {
    number: number.filter(Boolean).join(" · "),
    previous: priorMiss ? previous.slice(0, -1) : previous, links,
    explanation: prose(description).replace(/<[^>]+>|\*\*([^*<>]+)\*\*/g, (match, text) => text ? `<strong>${text}</strong>` : match),
    noRecommendation: q.multi ? undefined : q.brief?.no_recommendation,
    exampleAfterAnswer: !!previous.length && !q.context.correction,
    figures: questionFigures(flow, q.figures),
    table: q.table,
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
    reopened, notes: pickNotes(flow, q),
    prompted: flow.prompted.get(q.id)?.map(other => ({ id: other.id, label: `Q${other.q}${stageName(other)}` })),
    options: q.options.map((option, index) => ({
      ...option,
      letter: String.fromCharCode(65 + index),
      title: q.needs ? option.label.replace(/^[A-Z]\.\s+/, "") : option.label,
      picked: q.answer.picks?.includes(option.label),
    })),
  };
}
