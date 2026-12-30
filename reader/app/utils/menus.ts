import type { PickerPresence } from "#flow/host-api.ts";
import { missingAnswer } from "./answerHistory";
import { documentPage, headingsOf, isDocument, openedDocument, type OpenDocument } from "./document";
import { finishedSections, questionRow, type FinishedSections } from "./finished";
import { blockLabel, foldedQuestionOutcome, isDecided, stageView, stageWorkName, type Flow, type QuestionView, type ReadingBlock, type ReadingSection, type ResultView, type StageView } from "./flow";
import { isOver, overviewFor, plannedSteps, standingOf } from "./overview";
import { reportedQuestion } from "./round";

export type MenuRow = {
  id: string; label: string; number?: string; note?: string;
  outcome?: string; state?: string; quoted?: boolean;
  change?: { id: string; name: string; text: string };
};
export type MenuGroup = { name: string; label?: string; rows: MenuRow[] };

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function stageRow(flow: Flow, stage: StageView): MenuRow {
  const work = stageWorkName(flow, stage);
  const row = { id: stage.id, label: stage.label, note: work === stage.label ? undefined : work };
  if (stage.state === "not-started") return { ...row, state: "unknown", outcome: "not started" };
  const { state, word } = standingOf(flow, stage);
  if (state === "finished") {
    const { decisions, results } = flow.decided.stageCounts.get(stage.id)!;
    const recorded = decisions ? `decided · ${count(decisions, "answer")}` : results ? count(results, "result") : word;
    return { ...row, state, outcome: stage.result ?? recorded };
  }
  if (state !== "waiting") return { ...row, state, outcome: word };
  const { items } = flow.waiting.byStage.get(stage.id)!;
  const asked = items.length > 3 ? count(items.length, "question") : items.map(({ q }) => `Q${q.q}`).join(", ");
  return { ...row, state, outcome: `${word} · ${asked}` };
}

export function stagesMenu(flow: Flow) {
  const over = isOver(flow);
  const notes = flow.topicNotes.length ? count(flow.topicNotes.length, "note")
    : flow.topicHistory.length ? `${flow.topicHistory.length} from before stages were recorded` : "none yet";
  const groups: MenuGroup[] = [{ name: "This task", rows: [
    { id: "overview", label: "Overview", outcome: over ? "how it got there" : "where it stands" },
    { id: "topics", label: "Topics", outcome: notes },
  ] }];
  // The planned line names the Stages that have not started, except in a task that is over.
  const stages = flow.stages.filter(stage => over || stage.state !== "not-started");
  const heading = "Stages, oldest first";
  if (stages.length) groups.push({ name: heading, label: heading, rows: stages.map(stage => stageRow(flow, stage)) });
  return { groups, planned: over ? undefined : plannedSteps(flow) };
}

function overviewContents(flow: Flow, changed: number): MenuGroup[] {
  const { delivery, stands, decided, later } = overviewFor(flow);
  const rows: MenuRow[] = [];
  if (delivery) rows.push({ id: "overview:delivery", label: "What you have now" });
  rows.push({ id: "overview:stands", label: stands.heading });
  if (changed) rows.push({ id: "overview:visit-row", label: "New since you last looked", outcome: String(changed) });
  if (decided.rows.length || decided.agent) rows.push({ id: "overview:decided", label: decided.heading });
  if (later?.length) rows.push({ id: "overview:later", label: "Later, not a ticket yet" });
  rows.push({ id: "overview:progress-row", label: "Progress" });
  return [{ name: "Overview", rows }];
}

/** Each open round, starting with the one on the card. Only a reported question says where the picker is. */
function openRounds(flow: Flow, stage: StageView, pickers: PickerPresence[], first?: string): MenuGroup[] {
  const picker = reportedQuestion(flow, stage.id, pickers);
  const rounds = Map.groupBy(stage.asked.filter(q => q.open), q => q.round);
  const ids = [...rounds.keys()];
  if (first && rounds.has(first)) ids.unshift(ids.splice(ids.indexOf(first), 1)[0]!);
  return ids.map(id => {
    const questions = rounds.get(id)!;
    const pending = questions.filter(q => !missingAnswer(q) && q.answer.state === "open");
    const shown = picker ? pending.findIndex(q => q.id === picker.id) : -1;
    const words = (q: QuestionView) => {
      if (!pending.includes(q)) return missingAnswer(q) ? foldedQuestionOutcome(q) : "waits for you";
      const at = pending.indexOf(q) - shown;
      return shown < 0 || at > 1 ? "waits for you" : at === 0 ? "in the picker now" : at === 1 ? "comes next" : "not sent yet";
    };
    const label = `Round ${flow.rounds.get(id)!.n}, open`;
    return { name: label, label, rows: questions.map(q => ({
      id: q.id, number: `Q${q.q}`, label: q.title, note: q.again ? "asked again" : undefined, state: "waiting", outcome: words(q),
    })) };
  });
}

function closing({ decisions, background, count }: FinishedSections): MenuGroup[] {
  const rows: MenuRow[] = [];
  if (decisions.length) rows.push({ id: decisions[0]!.pick.id, label: "Agent decisions", outcome: count, state: "agent-decided" });
  if (background) rows.push({ id: background.id, label: "Background" });
  return rows.length ? [{ name: "Decisions and background", rows }] : [];
}

function finishedRows(flow: Flow, history: FinishedSections): MenuGroup[] {
  const groups: MenuGroup[] = [];
  for (const item of history.rows) {
    if (item.type === "round") {
      const label = `Round ${item.round.n}`;
      groups.push({ name: label, label, rows: [] });
      continue;
    }
    if (!groups.length) groups.push({ name: "Entries", rows: [] });
    const { rows } = groups.at(-1)!;
    if (item.type === "entry") {
      rows.push({ id: item.id, label: blockLabel(flow, item.block), outcome: item.expanded ? undefined : item.summary });
      continue;
    }
    const { last, repetition, outcome, change, story } = item.repeated ?? questionRow(flow, [item.block]);
    rows.push({ id: last.id, number: `Q${last.q}`, label: last.title, note: item.repeated && repetition, outcome, change, state: story ? "written" : last.answer.state });
  }
  return [...groups.filter(group => group.rows.length), ...closing(history)];
}

function sectionRows(flow: Flow, sections: ReadingSection[]) {
  return sections.flatMap((part): MenuRow[] => part.type === "assumed"
    ? [{ id: part.id, label: `${count(part.count, "decision")} the agent made`, state: "agent-decided", outcome: "agent decided" }]
    : part.type === "round" ? part.blocks.flatMap(block => entryRow(flow, block)) : entryRow(flow, part.block));
}

function entryRow(flow: Flow, block: ReadingBlock): MenuRow[] {
  const q = flow.question.get(block.id);
  if (!q) return [{ id: block.id, label: block.kind === "background" ? "Background" : blockLabel(flow, block) }];
  // An open question already stands under its round, and a later attempt stands for an earlier one.
  if (q.open || flow.latestAttempt.has(q.id)) return [];
  return [{ id: q.id, number: `Q${q.q}`, label: q.title, outcome: foldedQuestionOutcome(q), state: isDecided(q) ? q.answer.state : "unknown" }];
}

function headingRows(version: ResultView, r = version): MenuGroup[] {
  const { label } = documentPage(r, version);
  return [{ name: label, label, rows: headingsOf(version) }];
}

/** The parts of a Stage in the order in which the page shows them. */
function stageContents(flow: Flow, stage: StageView, pickers: PickerPresence[]): MenuGroup[] {
  const view = stageView(flow, stage.id, undefined, pickers);
  const { history, work, card } = view;
  const groups: MenuGroup[] = [];
  const add = (name: string, rows: MenuRow[], label?: string) => { if (rows.length) groups.push({ name, label, rows }); };
  add("Now", [
    ...(work?.actions ?? []).map(action => ({ id: action.id, label: action.title, state: "failed", outcome: "needs you" })),
    ...(history && (stage.meaning || history.changes.length) ? [{ id: `${stage.id}-meaning`, label: "What it means now" }] : []),
  ]);
  const question = card && flow.question.get(card.id);
  groups.push(...openRounds(flow, stage, pickers, question?.round));
  add("Work", [
    ...(work?.map ? [{ id: `${stage.id}-work`, label: "Where it stands" }] : []),
    ...(work?.checks ?? []).map(({ id, name, latest }) => ({ id, label: name, state: latest.state, outcome: latest.text })),
  ]);
  const answers = [...view.older?.group ?? [], ...view.answers];
  add("Questions", answers.map(({ q, repetition, outcome, quoted }) => ({
    id: q.id, number: `Q${q.q}`, label: q.title, note: repetition, outcome, quoted, state: q.answer.state,
  })), "Questions");
  add("Finished work", [
    ...(work?.completed ?? []).map(task => ({ id: task.id, label: task.label, state: "finished", outcome: task.count })),
    ...view.timelines.map(({ block, label, count }) => ({ id: block.id, label, state: "in-progress", outcome: count })),
  ]);
  if (view.additional) groups.push(...finishedRows(flow, view.additional));
  const missing = card ? "Also without an answer" : "Without an answer";
  add(missing, view.unanswered.filter(({ q }) => !q.open).map(({ q, outcome }) => ({ id: q.id, number: `Q${q.q}`, label: q.title, state: "unknown", outcome })), missing);
  if (history) {
    if (history.historical) groups.push(...finishedRows(flow, history.historical));
    if (history.published) groups.push(...finishedRows(flow, history.published));
  } else add("Earlier in this Stage", sectionRows(flow, [...view.earlierHistorical, ...view.earlierPublished]), "Earlier in this Stage");
  if (card && !question) {
    add("Latest", entryRow(flow, card));
    const result = stage.results.find(r => r.id === card.id);
    if (result && !result.history.length && isDocument(result)) groups.push(...headingRows(result));
  }
  add("Later in this Stage", view.later.flatMap(({ block }) => entryRow(flow, block)), "Later in this Stage");
  return groups;
}

export function contentsMenu(flow: Flow, tab: string, pickers: PickerPresence[], changed: number, document?: OpenDocument): MenuGroup[] {
  const stage = flow.stage.get(tab);
  const opened = openedDocument(flow, document, tab);
  if (opened) return headingRows(opened.version, opened.r);
  if (stage) return stageContents(flow, stage, pickers);
  if (tab !== "topics") return overviewContents(flow, changed);
  const older = "Older entries, order not recorded";
  return [
    { name: "Topics", rows: flow.topicNotes.map(({ topic, anchor }) => ({ id: anchor, label: topic.title })) },
    { name: older, label: older, rows: flow.topicHistory.map(({ id, label }) => ({ id, label })) },
  ].filter(group => group.rows.length);
}
