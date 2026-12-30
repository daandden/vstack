import type { Attachment, QuestionView, ResultView, SessionStop, StageView, View } from "#flow/model.ts";
import type { Runtimes } from "#flow/live.ts";
import type { Content, Observations } from "#flow/host-api.ts";
import { currentStop, mergeWaiting, stageWorkName, waitingQuestion } from "#flow/reader-attention.ts";
import { inline, SHAPE_LABELS, shortReadingTime, TASK_LABELS } from "./format";
import { statusLine, type ReadFailure } from "./page";
import { activeQuiz } from "./quiz";
import { quizId } from "#flow/quiz.ts";
import { decisionNumber, missingAnswer, standingDecisions } from "./answerHistory";
import { reviewStatus } from "./review";
import { reportedQuestion, roundFor } from "./round";
import { mediaSection } from "./resultFiles";
import { changesAfter, finishedSections, finishedStatus } from "./finished";
import { earlierAnswers, runningWork } from "./running";
import { closedStatus, reopenedStatus, stoppedSession, ticketName as ticketId } from "./stopped";
import { shippedOn } from "./overview";
import type { PickerPresence } from "#flow/host-api.ts";

export function hasRows(result: ResultView) {
  return !!result.demo || !!result.rows || result.shape === 'table' || result.shape === 'comparison' || result.shape === 'timeline' || !!mediaSection(result);
}

export type { Attachment, QuestionView, ResultView, StageView, Runtimes, Observations, Content };
export { stageWorkName };
export type ReadingBlock = View["reading"]["historical"][number];
type Entry = ReadingBlock & Partial<Pick<View["reading"]["publications"][number], "position" | "publication">>;
type Round = Extract<StageView["items"][number], { type: "round" }>["round"];
export type ReadingSection =
  | { type: "round"; id: string; round: Round; blocks: Entry[] }
  | { type: "assumed"; id: string; blocks: Entry[]; count: number }
  | { type: "entry"; id: string; block: Entry };
export type ContentsRow = { id: string; label: string; number?: number; hint?: string; waiting?: boolean };
type StageEntries = { historical: Entry[]; publications: Entry[] };
type WaitingItem = ReturnType<typeof waitingQuestion<QuestionView>>;
type WaitingStage = { stage: StageView; name: string; items: WaitingItem[]; count: number; stop?: SessionStop };
type FlowIndex = Omit<Content, "next" | "reading"> & {
  closed: boolean;
  question: Map<string, QuestionView>;
  latestAttempt: Map<string, QuestionView>;
  stage: Map<string, StageView>;
  aliases: Map<string, string>;
};

export type Flow = ReturnType<typeof flowOf>;

export function flowOf({ next, reading, ...content }: Content) {
  const aliases = new Map<string, string>(Object.entries(content.migrated?.anchors ?? {}).filter(([old, target]) => old !== target));
  for (const st of content.stages) aliases.set(`tab-${st.id}`, st.id);
  for (const id of ["overview:topics", "overview:topics-row", "tab-topics"]) aliases.set(id, "topics");
  for (const id of ["overview:tickets", "overview:status"]) aliases.set(id, "overview:stands");
  for (const id of ["overview:decisions", "overview:visit-row", "overview:more-changes"]) aliases.set(id, "overview");
  for (const { id } of content.topics) {
    const anchor = `topics:${id}`;
    for (const suffix of ["-toggle", "-note", "-note-sources", "-note-sources-toggle", "-note-corrected", "-note-corrected-toggle"]) aliases.set(`${anchor}${suffix}`, anchor);
    aliases.set(`${id}-sources-toggle`, `${id}-sources`);
  }
  for (const stage of content.stages) for (const result of stage.results) {
    for (const version of [result, ...result.history]) {
      for (const id of version.attachments ?? []) {
        const anchor = `${version.anchor}-${id}`;
        aliases.set(`${anchor}-row`, anchor);
        aliases.set(`${anchor}-row-toggle`, anchor);
      }
      const section = mediaSection(version);
      if (section) aliases.set(`${section.anchor}-row-toggle`, section.anchor);
    }
    for (const q of result.quiz?.questions ?? []) aliases.set(quizId(result, q.ref), result.id);
    if (result.quiz) {
      for (const suffix of ['changes', 'compare', 'compare-toggle', 'earlier']) aliases.set(`${result.id}-${suffix}`, result.id);
      for (const old of result.history) aliases.set(`${result.id}-changes-${old.changed}`, result.id);
    }
    if (!result.metrics && !hasRows(result)) continue;
    for (const version of [result, ...result.history]) {
      aliases.set(`${version.anchor}-sources-toggle`, `${version.anchor}-sources`);
      if (version.shape === "table") {
        for (const suffix of ["filters", "search"]) aliases.set(`${version.anchor}-${suffix}`, version.anchor);
        version.columns?.forEach((_, i) => aliases.set(`${version.anchor}-cell${i}`, version.anchor));
      }
    }
    aliases.set(`${result.id}-row`, result.anchor);
    aliases.set(`${result.id}-row-toggle`, result.anchor);
  }
  const question = new Map(content.questions.map((q) => [q.id, q]));
  const byStage = new Map<string, Map<number, number>>();
  const latest = new Map<string, number>();
  const prompted = new Map<string, QuestionView[]>();
  // Later questions come first so a cross-Stage continuation is indexed before its earlier attempts.
  for (let i = content.questions.length - 1; i >= 0; i--) {
    const { id, again, stage, q, reopened_by_answer } = content.questions[i]!;
    if (reopened_by_answer) {
      const later = prompted.get(reopened_by_answer) ?? [];
      later.unshift(content.questions[i]!);
      prompted.set(reopened_by_answer, later);
    }
    let numbers = byStage.get(stage);
    if (!numbers) byStage.set(stage, numbers = new Map());
    const sameStage = numbers.get(q) ?? i;
    if (sameStage === i) numbers.set(q, i);
    const descendant = latest.get(content.questions[sameStage]!.id) ?? sameStage;
    if (descendant > i) latest.set(id, descendant);
    if (again && question.get(again)?.stage !== stage && descendant > (latest.get(again) ?? -1)) {
      latest.set(again, descendant);
    }
  }
  const index: FlowIndex = {
    ...content,
    closed: content.lifecycle.at(-1)?.event === "closed",
    question,
    latestAttempt: new Map([...latest].map(([id, index]) => [id, content.questions[index]!])),
    stage: new Map(content.stages.map((st) => [st.id, st])),
    aliases,
  };
  const rounds = new Map<string, Round>();
  for (const stage of index.stages) {
    for (const item of stage.items) {
      if (item.type !== "round") continue;
      const { round } = item;
      rounds.set(round.id, round);
      if (item.questions[0]) aliases.set(round.id, item.questions[0].id);
    }
  }
  const activeStage = index.stages.findLast(stage => stage.state === "in-progress");
  const waiting = projectWaiting(index, next, rounds);
  for (const id of waiting.covered) aliases.set(id, waiting.covering.get(id)!.id);
  const entries = new Map<string, StageEntries>();
  for (const st of index.stages) entries.set(st.id, { historical: [], publications: [] });
  const stageless: Entry[] = [];
  const byId = new Map<string, Entry>();
  for (const kind of ["historical", "publications"] as const) {
    for (const block of reading[kind]) {
      byId.set(block.id, block);
      if (block.stage) entries.get(block.stage)?.[kind].push(block);
      else if (kind === "historical") stageless.push(block);
    }
  }
  const stageEntries = new Map<string, ReturnType<typeof projectStageEntries> & { draft: boolean }>();
  const reviews = new Set<string>();
  const summaries = new Map<string, { assumed: StageView["assumed"]; decidedCount: number }>();
  for (const stage of index.stages) {
    const review = stage.results.find(r => r.review);
    if (review) reviews.add(review.id);
    const blocks = entries.get(stage.id)!;
    const nextQuestion = waiting.byStage.get(stage.id)?.items[0]?.q;
    const openEntry = (nextQuestion && byId.get(nextQuestion.id))
      ?? blocks.publications.findLast(b => b.kind === "result");
    stageEntries.set(stage.id, { ...projectStageEntries(index, stage, blocks, openEntry), draft: stage.state === "in-progress" });
    for (const item of stage.items) {
      if (item.type !== "close") continue;
      summaries.set(item.close.id, {
        assumed: stage.assumed.filter(a => item.close.assumed.includes(a.id)),
        decidedCount: item.close.decisions.filter(d => d.current_answer === "picked" || d.current_answer === "resolved").length,
      });
    }
  }
  const decided = projectDecided(index.stages);
  return {
    ...index,
    waiting,
    decided,
    prompted,
    firstReview: reviews.size > 1 ? byId.keys().find(id => reviews.has(id)) : undefined,
    stageEntries,
    rounds,
    activeStage,
    topicNotes: index.topics.filter(topic => {
      const entry = byId.get(topic.id);
      return !entry || entry.stage || entry.publication !== undefined;
    }).map(topic => ({ topic, anchor: `topics:${topic.id}` })),
    topicHistory: stageless.map(block => ({ id: block.id, label: blockLabel(index, block), block })),
    summaries,
    stageGroups: projectStageGroups(index.stages, waiting.byStage),
    visit: projectVisit(index, reading),
    progressLists: projectProgress(index.progress),
  };
}

export function pageFor(flow: Flow, tab: string, selected: string | undefined, failure: ReadFailure | undefined, pickers: PickerPresence[], update?: "ready" | "blocked") {
  const stage = flow.stage.get(tab);
  const view = stage ? stageWorkName(flow, stage) : tab === "topics" ? "Topics" : "Overview";
  const closed = closedStatus(flow);
  const waiting = flow.waiting;
  const stops = waiting.queue.filter(item => "stop" in item);
  const stopped = stops.find(item => item.id === tab) ?? stops[0];
  const picker = reportedQuestion(flow, tab, pickers);
  const focused = selected ? flow.question.get(selected) : picker;
  const question = focused && focused.open ? focused : waiting.byStage.get(tab)?.items[0]?.q ?? waiting.items[0]?.q;
  const reading = picker && focused?.open && picker.id !== focused.id && picker.round === focused.round
    ? flow.questions.indexOf(focused) > flow.questions.indexOf(picker) ? "ahead" : "back" : undefined;
  const action = flow.progress.blockers.find(b => b.user && !b.resolved);
  const blocker = action ?? waiting.queue.find(item => "blocker" in item)?.blocker;
  const owner = question ? flow.stage.get(question.stage) : stage ?? flow.activeStage ?? flow.stages.at(-1);
  const review = reviewStatus(owner);
  const latest = owner?.results.at(-1);
  const entries = flow.stageEntries.get(tab);
  const emptyStage = stage?.state === "in-progress" && !entries?.work && !entries?.historical.length && !entries?.publications.length;
  const topics = tab === "topics" && !flow.topicNotes.length ? flow.topicHistory.length ? "historical" : "empty" : undefined;
  const reopened = tab === "overview" ? reopenedStatus(flow) : undefined;
  const status = statusLine({
    ...failure, closed,
    stoppedSession: stopped && { sentence: stoppedSession(stopped.stop) },
    blocker: blocker && { sentence: blocker.text },
    quiz: !!owner?.results.some(r => activeQuiz(r, pickers) !== undefined),
    question: question && {
      sentence: flow.rounds.get(question.round)?.now, verdict: review ? undefined : owner?.status?.verdict, reading, picker: picker?.q,
      decisions: question.reopens ? flow.decided.standing.label : undefined,
    },
    emptyStage: emptyStage && !update, topics,
    review,
    working: owner?.state === "in-progress" ? owner.status ?? {} : undefined,
    reopened,
    invitation: !!latest && (!!latest.demo || !!latest.rows || !!mediaSection(latest)),
    finished: owner?.state !== "finished" ? undefined
      : !stage && shippedOn(flow) ? { shipped: shippedOn(flow), sentence: owner.result ?? owner.status?.sentence } : finishedStatus(owner),
  });
  const lifecycle = !!closed || !!stopped || status.lead === reopened?.lead;
  if (view === "Overview" && !failure && !closed) {
    if (stopped) status.open = { id: stopped.id, label: `Open ${flow.stage.get(stopped.id)!.label}` };
    else if (blocker) status.open = action ? { id: `${action.id}-action`, label: `Open ${flow.stage.get(action.stage)!.label}` } : { id: blocker.id, label: "See what it holds up" };
    else if (question) status.open = { id: question.id, label: `Open ${owner!.label} Q${question.q}` };
  }
  return {
    title: flow.flow.title, view, goal: flow.flow.goal, status, lifecycle,
    shippedInStatus: !stage && !closed && status.state === "finished",
    separateResult: stage?.state === "finished" && (closed || status.state !== "finished") && stage.result !== status.detail ? stage.result : undefined,
    compact: lifecycle || !!(failure || update || emptyStage || topics || stage?.state === "in-progress" && entries?.singleAnswer),
    historicalHeading: flow.topicHistory.length && !(topics === "historical" && status.state === "unknown" && !closed)
      ? "Older entries, order not recorded" : undefined,
    update: failure || !update ? undefined : update === "ready"
      ? "A newer version of this page loads when you move to another entry or reload."
      : "A reader update is waiting until this page can save where you were.",
    attention: waiting.oldest ? { label: `Needs you · ${waiting.count}`, target: stopped ? stopped.id : action ? `${action.id}-action` : waiting.oldest.id } : undefined,
  };
}

export type ReaderPage = ReturnType<typeof pageFor>;

function projectWaiting(flow: FlowIndex, next: string[], rounds: ReadonlyMap<string, Round>) {
  const items: WaitingItem[] = [];
  const byStage = new Map<string, WaitingStage>();
  const groupOf = (id: string) => {
    let group = byStage.get(id);
    if (!group) {
      const stage = flow.stage.get(id)!;
      byStage.set(id, group = { stage, name: stageWorkName(flow, stage), items: [], count: 0 });
    }
    return group;
  };
  const stops = flow.closed ? [] : flow.stages.flatMap(stage => {
    const stop = stage.state === "in-progress" && currentStop(stage);
    if (!stop) return [];
    const group = groupOf(stage.id);
    group.stop = stop;
    group.count++;
    return [{ id: stage.id, title: group.name, stop, time: stop.time, timestamp: Date.parse(stop.time) }];
  });
  for (const id of next) {
    const q = flow.question.get(id);
    if (!q) continue;
    const group = groupOf(q.stage);
    const item = waitingQuestion(q, rounds.get(q.round));
    items.push(item);
    group.items.push(item);
    group.count++;
  }
  const waiting = mergeWaiting(items, flow.closed ? [] : flow.progress.blockers, rounds, stops);
  return { ...waiting, items, byStage, rank: new Map(waiting.queue.map((item, i) => [item.id, i])) };
}

export const isDecided = (q: QuestionView) => q.answer.state === "picked" || q.answer.state === "resolved";

function projectDecided(stages: StageView[]) {
  const groups = [];
  const assumed = [];
  const stageCounts = new Map<string, { results: number; decisions: number; terms: number }>();
  let count = 0;
  for (const stage of stages) {
    const questions = stage.asked.filter(isDecided);
    stageCounts.set(stage.id, {
      results: stage.results.length, decisions: questions.length,
      terms: stage.asked.reduce((n, q) => n + (q.terms?.length ?? 0), 0),
    });
    if (questions.length) groups.push({ stage, questions });
    count += questions.length;
    for (const pick of stage.assumed) assumed.push({ stage, pick });
  }
  return { groups, count, assumed, standing: standingDecisions(assumed), stageCounts };
}

function projectStageEntries(flow: FlowIndex, stage: StageView, blocks: StageEntries, openEntry?: Entry) {
  const finished = stage.state === "finished";
  const contents: ContentsRow[] = [];
  for (const group of [blocks.historical, blocks.publications]) {
    let decisions: Entry | undefined, background: Entry | undefined;
    for (let i = 0; i < group.length; i++) {
      const block = group[i]!;
      if (block.kind === "assumed") {
        if (finished) { decisions ??= block; continue; }
        let count = 1;
        while (group[i + 1]?.kind === "assumed") { i++; count++; }
        contents.push({ id: block.id, label: `${count} ${count === 1 ? "decision" : "decisions"} the agent made` });
      } else if (block.kind === "question") {
        const q = flow.question.get(block.id)!;
        if (q.latest && (finished || !flow.latestAttempt.has(q.id))) contents.push({ id: q.id, number: q.q, label: q.title, waiting: q.open });
      } else if (finished && block.kind === "background") {
        background = block;
      } else contents.push({ id: block.id, label: blockLabel(flow, block) });
    }
    if (decisions) contents.push({ id: decisions.id, label: "Agent decisions" });
    if (background) contents.push({ id: background.id, label: "Background" });
  }
  const only = blocks.publications.length === 1 && flow.question.get(blocks.publications[0]!.id);
  const singleAnswer = !!only && !only.again && only.answer.state === "picked"
    && !only.answer.notes?.length && only.answer.response?.text === undefined;
  const work = runningWork(flow, stage);
  if ((work || stage.answers || stage.asked.length > 10) && stage.results.some(r => r.id === openEntry?.id && r.shape === "timeline")) openEntry = undefined;
  return { ...blocks, openEntry, contents, singleAnswer: singleAnswer && !work, work };
}

function readingSections(flow: Flow, entries: Entry[]): ReadingSection[] {
  const ordered: ReadingSection[] = [];
  for (const block of entries) {
    const previous = ordered.at(-1);
    if (block.kind === "assumed") {
      if (previous?.type === "assumed") {
        previous.blocks.push(block);
        previous.count++;
      } else ordered.push({ type: "assumed", id: block.id, blocks: [block], count: 1 });
      continue;
    }
    const q = block.kind === "question" ? flow.question.get(block.id) : undefined;
    const round = q && flow.rounds.get(q.round);
    if (q && round) {
      if (previous?.type === "round" && previous.id === round.id) previous.blocks.push(block);
      else ordered.push({ type: "round", id: round.id, round, blocks: [block] });
    } else ordered.push({ type: "entry", id: block.id, block });
  }
  return ordered;
}

export function diagramResult(result: ResultView) {
  const doc = result.doc;
  if (!doc || doc.sections.length !== 1 || doc.limitations.length || doc.citations.length) return;
  const section = doc.sections[0]!;
  const block = section.blocks[0];
  if (!block || section.blocks.length !== 1 || !("figure" in block)) return;
  const figure = result.shown.find(a => a.id === block.figure);
  if (figure?.type === "mermaid" && figure.availability === "captured") return { section, figure };
}


export function stageView(flow: Flow, stage: string, selected: string | undefined, pickers: PickerPresence[]) {
  const blocks = flow.stageEntries.get(stage)!;
  const owner = flow.stage.get(stage)!;
  const finished = owner.state === "finished";
  const review = owner.results.find(result => result.review);
  const picker = reportedQuestion(flow, stage, pickers);
  const selectedQuestion = selected && flow.question.get(selected);
  const id = finished ? review?.id : (selectedQuestion && !selectedQuestion.open ? undefined : selected) ?? picker?.id ?? blocks.openEntry?.id;
  const publishedAt = id ? blocks.publications.findIndex(block => block.id === id) : -1;
  const historicalAt = id && publishedAt < 0 ? blocks.historical.findIndex(block => block.id === id) : -1;
  const card = blocks.publications[publishedAt] ?? blocks.historical[historicalAt];
  const current = card && flow.question.get(card.id);
  const round = roundFor(flow, current, picker);
  const answers: { q: QuestionView; outcome: string; repetition?: string; quoted?: boolean }[] = [];
  const timelines: { block: Entry; label: string; count: string }[] = [];
  const running = blocks.work || owner.answers || !current && owner.asked.length > 10 || owner.results.some(r => r.shape === "timeline");
  const extras: Entry[] = [];
  const unanswered: { q: QuestionView; outcome: string }[] = [];
  const outsideRound = (entries: Entry[]) => finished ? entries : entries.filter(entry => {
    if (entry.kind === "result") {
      const result = owner.results.find(r => r.id === entry.id);
      if (result?.shape === "timeline") {
        const n = result.entries.length;
        timelines.push({ block: entry, label: result.title, count: `${n} ${n === 1 ? "step" : "steps"} so far` });
        return false;
      }
    }
    if (card && !current) return true;
    if (running && (entry.kind === "background" || entry.kind === "assumed")) {
      extras.push(entry);
      return false;
    }
    const q = flow.question.get(entry.id);
    if (!q) return true;
    const reason = missingAnswer(q);
    if (!flow.latestAttempt.has(q.id) && (q.retired || q.open && reason || flow.closed && !isDecided(q))) {
      unanswered.push({ q, outcome: q.retired ? `taken back, ${q.retired.reason}` : foldedQuestionOutcome(q) });
      return false;
    }
    if (isDecided(q) && !flow.latestAttempt.has(q.id) && !current?.reopens && (running || !current?.again || q.round === current.round)) {
      const words = running && !q.answer.picks && q.answer.response?.text;
      const prior = running && q.again && flow.question.get(q.again);
      const repetition = prior && !prior.again ? "asked twice" : undefined;
      answers.push({ q, outcome: words ? `You: “${words}”` : foldedQuestionOutcome(q), quoted: !!words, repetition });
      return false;
    }
    return !round?.reported || !q.open || q.round !== current?.round || q.answer.state !== "open";
  });
  const earlierHistory = historicalAt < 0 ? blocks.historical : blocks.historical.filter(block => block !== card);
  const earlierPublications = outsideRound(publishedAt < 0 ? (card ? [] : blocks.publications) : blocks.publications.slice(0, publishedAt));
  const later = outsideRound(publishedAt >= 0 ? blocks.publications.slice(publishedAt + 1)
    : historicalAt >= 0 ? blocks.publications : []);
  const decided = (entries: Entry[]) => entries.reduce((count, block) => {
    const q = block.kind === "question" && flow.question.get(block.id);
    return q && isDecided(q) ? count + 1 : count;
  }, 0);
  const earlierHistorical = readingSections(flow, earlierHistory);
  const earlierPublished = readingSections(flow, earlierPublications);
  const older = earlierAnswers(owner, answers);
  const additional = extras.length ? finishedSections(flow, owner, readingSections(flow, extras)) : undefined;
  const history = finished ? {
    changes: changesAfter(flow, owner),
    historical: earlierHistorical.length ? finishedSections(flow, owner, earlierHistorical) : undefined,
    published: earlierPublished.length ? finishedSections(flow, owner, earlierPublished) : undefined,
  } : undefined;
  const countRows = (sections: ReadingSection[]) => sections.reduce((n, part) => n + (part.type === "round" ? part.blocks.length : 1), 0);
  return {
    card,
    round,
    showsResultStatus: !!card && flow.stage.get(stage)?.results.some(r => r.id === card.id && (r.review || r.quiz || r.script || r.shape === "code" || hasRows(r))),
    answers, older, timelines, additional, work: blocks.work,
    singleAnswer: blocks.singleAnswer,
    unanswered,
    answerHeading: round?.earlier.length || current && answers.length && answers.every(row => row.q.round === current.round) ? "Earlier in this round"
      : running && (answers.length || older || timelines.length || blocks.work?.completed.length) ? "Earlier in this stage" : undefined,
    earlierInContents: !finished && !earlierHistory.length && earlierPublications.every(block => {
      if (current?.reopens && block.kind === "assumed") return true;
      const q = flow.question.get(block.id);
      return q && (flow.latestAttempt.has(q.id) || (current?.again || current?.reopens) && isDecided(q));
    }),
    questionFirst: card?.kind === "question",
    earlierCount: countRows(earlierHistorical) + countRows(earlierPublished),
    decidedCount: decided(earlierHistory) + decided(earlierPublications),
    history, earlierHistorical, earlierPublished,
    later: later.map(block => ({ block, title: blockLabel(flow, block) })),
    laterWaiting: later.reduce((count, block) => count + (flow.question.get(block.id)?.open ? 1 : 0), 0),
  };
}

function projectStageGroups(stages: StageView[], byStage: ReadonlyMap<string, WaitingStage>) {
  const waiting: WaitingStage[] = [];
  const working: StageView[] = [], pending: StageView[] = [];
  const finished = new Map<string, StageView[]>();
  for (const stage of stages) {
    const queue = byStage.get(stage.id);
    if (queue) waiting.push(queue);
    else if (stage.state === "in-progress") working.push(stage);
    else if (stage.state === "not-started") pending.push(stage);
    else {
      const ticket = stage.ticket?.replace(/^#/, "") ?? "";
      const group = finished.get(ticket);
      if (group) group.push(stage);
      else finished.set(ticket, [stage]);
    }
  }
  return { waiting, working, pending, finished };
}


function projectProgress(progress: Content["progress"]) {
  const tasks = new Map(progress.tasks.map(task => [task.id, task]));
  const blockers = new Map(progress.blockers.map(blocker => [blocker.id, blocker]));
  const resolvedByTask = new Map<string, Content["progress"]["blockers"]>();
  for (const blocker of progress.blockers) {
    if (!blocker.resolved) continue;
    for (const id of blocker.tasks) {
      const group = resolvedByTask.get(id);
      if (group) group.push(blocker);
      else resolvedByTask.set(id, [blocker]);
    }
  }
  let done = 0, active = 0, blocked = 0, skipped = 0, tasksLeft = 0;
  for (const task of progress.tasks) {
    if (task.state === "done") done++;
    if (task.state === "active") active++;
    if (task.state === "skipped" || task.state === "inapplicable") skipped++;
    if (task.blocked_by.length) blocked++;
  }
  for (const id of progress.remaining) if (tasks.has(id)) tasksLeft++;
  return {
    tasks, blockers, resolvedByTask, done, active, blocked, skipped, tasksLeft,
    work: tasks.size - skipped,
    blockersLeft: progress.remaining.length - tasksLeft,
  };
}

export type Visit = { revision: number; blocks: Record<string, string> };
type VisitEntry = { block: Entry; result?: ResultView };

/** Marks a saved visit that also holds ticket and task states, so an older saved visit reports none of them as changed. */
const WORK_STATES = "work-states";

function projectVisit(flow: FlowIndex, reading: Content["reading"]) {
  const blocks: Record<string, string> = {};
  const entries: VisitEntry[] = [];
  for (const group of [reading.historical, reading.publications]) {
    for (const block of group) {
      const stage = block.stage ? flow.stage.get(block.stage) : undefined;
      const result = block.kind === "result" ? stage?.results.find(r => r.id === block.id) : undefined;
      if (block.kind === "result") blocks[block.id] = String(result?.changed);
      else if (block.kind === "question") {
        const q = flow.question.get(block.id);
        blocks[block.id] = JSON.stringify([q?.answer, q?.retired, q?.asked_again_by, q?.decided_in]);
      } else if (block.kind === "assumed") blocks[block.id] = stage?.assumed.find(a => a.id === block.id)?.reopened_by ?? "";
      else blocks[block.id] = "";
      entries.push({ block, result });
    }
  }
  blocks[WORK_STATES] = "";
  for (const ticket of flow.wayfinder?.tickets ?? []) blocks[`ticket:${ticket.id}`] = ticket.state;
  for (const task of flow.progress.tasks) blocks[task.id] = task.state;
  return { blocks, entries };
}

export type VisitRow = { id: string; label: string; number?: string; text: string; href: string; state?: string; order: number };
const TICKET_NEWS = {
  resolved: ["is done", "finished"], claimed: ["is in progress", "in-progress"], blocked: ["waits for another ticket", "unknown"],
  frontier: ["can start", "unknown"], "out-of-scope": ["is out of scope", "unknown"],
} as const;
const TASK_NEWS = { done: "finished", active: "in-progress", pending: "unknown", skipped: "unknown", inapplicable: "unknown" } as const;

export function changesSinceVisit(flow: Flow, seen: Visit): VisitRow[] {
  const changed = (key: string, state: string, untouched: boolean) => Object.hasOwn(seen.blocks, key)
    ? seen.blocks[key] !== state : Object.hasOwn(seen.blocks, WORK_STATES) && !untouched;
  const tickets = (flow.wayfinder?.tickets ?? []).filter(({ id, state }) => changed(`ticket:${id}`, state, state === "frontier" || state === "blocked"))
    .map(ticket => ({ ...ticket, own: flow.stages.findLast(stage => stage.ticket?.replace(/^#/, "") === ticket.id.replace(/^#/, "")) }));
  // A settled ticket's row already stands for the answers of its own Stage.
  const settled = new Set(tickets.flatMap(({ state, own }) => state === "resolved" && own ? own.id : []));
  const rows = flow.visit.entries.flatMap(({ block, result }): VisitRow[] => {
    const { id, publication } = block;
    const isNew = publication !== undefined && publication > seen.revision;
    if (!isNew && !(Object.hasOwn(seen.blocks, id) && seen.blocks[id] !== flow.visit.blocks[id])) return [];
    if (flow.waiting.rank.has(id) || block.stage && settled.has(block.stage) && !result) return [];
    const stage = block.stage ? flow.stage.get(block.stage) : undefined;
    const word = isNew ? "new" : "revised";
    const row = { id, label: blockLabel(flow, block), href: `#${id}` };
    if (result) {
      const prior = Number(seen.blocks[id]);
      const version = !isNew && (result.history.find(h => h.changed === prior) ?? result.history.at(-1));
      const name = result.label ?? SHAPE_LABELS[result.shape];
      return [{ ...row, order: 0, text: `${name} ${isNew && result.corrects.length ? "corrected" : word}`, href: version ? `#${id}-changes-${version.changed}` : row.href }];
    }
    const q = flow.question.get(id);
    if (q) return [{ ...row, order: 3, text: `${stage!.label} Q${q.q} ${isDecided(q) ? "answered" : q.retired ? "taken back" : "asked"}`, state: isDecided(q) ? q.answer.state : "unknown" }];
    if (block.kind === "assumed") {
      const pick = stage!.assumed.find(a => a.id === id)!;
      return [{ ...row, label: pick.decision, order: 5, text: `${decisionNumber(id)} ${pick.reopened_by ? "reopened" : "decided by the agent"}`, state: "agent-decided" }];
    }
    const kind = { background: "Background", topic: "Topic note", close: "Summary", reading: "Reading" }[block.kind as "topic"];
    return [{ ...row, label: block.kind === "close" ? stage!.label : row.label, order: 4, text: `${kind} ${word}` }];
  });
  const questions = flow.wayfinder && flow.stage.get(flow.wayfinder.stage)?.skill === "wayfinder";
  const named = new Set<string>();
  for (const { id, state, title, url, own } of tickets) {
    named.add(title);
    const [news, dot] = TICKET_NEWS[state];
    const href = own ? `#${own.id}` : /^https?:/i.test(url) ? url : "#overview:stands";
    rows.push({ id: `ticket:${id}`, order: 1, state: dot, href, ...(questions
      ? { label: title, number: ticketId(id), text: state === "resolved" ? "decided" : news.replace(/^is /, "") }
      : { label: `${title} ${news}`, text: ticketId(id) }) });
  }
  for (const { id, title, state } of flow.progress.tasks) {
    if (named.has(title) || !changed(id, state, state === "pending")) continue;
    rows.push({ id, order: 2, label: title, text: TASK_LABELS[state]!.toLowerCase(), state: TASK_NEWS[state], href: `#${id}` });
  }
  return rows.sort((a, b) => a.order - b.order);
}

export const optionLabel = (q: QuestionView, letter: string) => q.options[letter.charCodeAt(0) - 65]?.label ?? letter;

type QuestionOutcome = { cls: string; html: string };

export function questionOutcome(q: QuestionView): QuestionOutcome & { previous?: QuestionOutcome } {
  if (q.asked_again_by.length) {
    return {
      cls: "text-flow-subtext",
      html: "Re-asked",
      previous: q.answer.state === "open" ? undefined : answerOutcome(q),
    };
  }
  return answerOutcome(q);
}

const NON_CONSENT = {
  headless: "Headless, not your answer",
  cancelled: "Cancelled, not your answer",
  "timed-out": "Timed out, not your answer",
  empty: "Empty response, not your answer",
};

const ROW_NON_CONSENT = {
  headless: "not answered: nobody was asked",
  cancelled: "not answered: cancelled",
  "timed-out": "not answered: timed out",
  empty: "not answered: empty",
};

const pickText = (q: QuestionView, picks: readonly string[], separator = ", ") =>
  (q.needs ? picks.map(label => label.replace(/^[A-Z]\.\s+/, "")) : picks).join(separator);

function creditedAnswer(q: QuestionView) {
  const a = q.answer;
  if (a.picks) return { kind: "pick", text: pickText(q, a.picks) } as const;
  if (a.legacy?.other !== undefined) return { kind: "legacy", text: a.legacy.other } as const;
  if (a.reading?.outcome === "resolved") return { kind: "reading", text: a.reading.decision } as const;
}

/** A question's state as one row reads it: "You: later", "Agent read your words: PikPak", "not answered: cancelled". */
export function foldedQuestionOutcome(q: QuestionView): string {
  const { answer: a } = q;
  const status = a.response?.status;
  const reading = a.reading;
  const missed = q.open && missingAnswer(q);
  if (missed) return `waits for you · ${missed}`;
  const outcome = a.picks ? `You: ${pickText(q, a.picks, " · ")}`
    : a.legacy?.other !== undefined ? `You: ${a.legacy.other}`
    : reading?.outcome === "resolved" ? `Agent read your words: ${reading.decision}`
    : status && status !== "answered" ? ROW_NON_CONSENT[status]
    : a.correction ? "reading corrected, still open"
    : reading?.outcome === "question" && q.asked_again_by.length ? "You asked a question"
    : reading ? "Your words, still open"
    : "not settled";
  if (!q.retired) return outcome;
  return outcome === "not settled" ? "retired" : `retired · ${outcome}`;
}

function answerOutcome(q: QuestionView): QuestionOutcome {
  const a = q.answer;
  const credited = creditedAnswer(q);
  if (credited?.kind === "pick") return { cls: "text-flow-yellow", html: `You: ${inline(credited.text)}` };
  if (credited?.kind === "legacy") return { cls: "text-flow-yellow", html: `Recorded answer: ${inline(credited.text)}` };
  if (credited?.kind === "reading" && a.state === "resolved") return { cls: "text-flow-teal", html: `${inline(credited.text)} <span class="quiet">(read from your words)</span>` };
  if (a.correction && a.state === "unresolved") return { cls: "text-flow-subtext", html: `Unresolved after correction${a.reading && a.reading.outcome !== "resolved" ? `: ${inline(a.reading.unresolved)}` : ""}` };
  if (a.state === "unresolved") {
    const status = a.response?.status;
    const nonConsent = status && status !== "answered" ? NON_CONSENT[status]
      : a.reading && a.reading.outcome !== "resolved" ? `Unresolved: ${inline(a.reading.unresolved)}` : q.asked_again_by.length ? "No decision recorded at this attempt" : "Not answered";
    return { cls: "text-flow-subtext", html: `${q.retired ? "Retired: " : ""}${nonConsent}` };
  }
  if (q.retired) return { cls: "text-flow-subtext", html: "Retired" };
  return { cls: "text-flow-subtext", html: "Open" };
}

/** A question's Q number, with its attempt when its Stage asked that Q number more than once: "Q1 (attempt 2)". */
export function askLabel(flow: Pick<FlowIndex, "question" | "questions">, id: string): string {
  const q = flow.question.get(id);
  if (!q) return id;
  let count = 0;
  let attempt = 0;
  for (const ask of flow.questions) {
    if (ask.stage !== q.stage || ask.q !== q.q) continue;
    count++;
    if (ask.id === q.id) attempt = count;
  }
  return count > 1 ? `Q${q.q} (attempt ${attempt})` : `Q${q.q}`;
}

function blockLabel(flow: FlowIndex, b: ReadingBlock): string {
  const st = b.stage ? flow.stage.get(b.stage) : undefined;
  if (b.kind === "question") return flow.question.get(b.id)?.title ?? b.id;
  if (b.kind === "result") {
    const r = st?.results.find((x) => x.id === b.id);
    return r?.jump ?? r?.title ?? b.id;
  }
  if (b.kind === "background") return st?.background?.jump ?? st?.background?.title ?? b.id;
  if (b.kind === "topic") return flow.topics.find((t) => t.id === b.id)?.title ?? b.id;
  if (b.kind === "assumed") return `Assumed: ${st?.assumed.find((a) => a.id === b.id)?.decision ?? b.id}`;
  if (b.kind === "reading") return `Answer reading: ${flow.question.get(st?.readings.find(r => r.id === b.id)?.question ?? "")?.title ?? b.id}`;
  return "Summary";
}
