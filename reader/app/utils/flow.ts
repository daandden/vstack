import type { Attachment, QuestionView, ResultView, StageView, View } from "#flow/model.ts";
import type { Runtimes } from "#flow/live.ts";
import type { Content, Observations } from "#flow/host-api.ts";
import { inline } from "./format";

export type { Attachment, QuestionView, ResultView, StageView, Runtimes, Observations, Content };
export type ReadingBlock = View["reading"]["historical"][number];
type Entry = ReadingBlock & Partial<Pick<View["reading"]["publications"][number], "position" | "publication">>;
type Round = Extract<StageView["items"][number], { type: "round" }>["round"];
export type ReadingSection =
  | { type: "round"; id: string; round: Round; blocks: Entry[]; numbers: number[] }
  | { type: "assumed"; id: string; blocks: Entry[]; count: number }
  | { type: "entry"; id: string; block: Entry };
type Jump = { id: string; label: string; state?: string };
type StageEntries = { historical: Entry[]; publications: Entry[] };
type WaitingItem = { id: string; title: string; q: QuestionView; concern: boolean; lead?: string; status: string; timestamp: number; time?: string };
type Blocker = Content["progress"]["blockers"][number];
type WaitingBlocker = { id: string; title: string; blocker: Blocker; timestamp: number; time: string };
type WaitingStage = { stage: StageView; name: string; items: WaitingItem[]; count: number };
type FlowIndex = Omit<Content, "next" | "reading"> & {
  question: Map<string, QuestionView>;
  latestAttempt: Map<string, QuestionView>;
  stage: Map<string, StageView>;
  aliases: Map<string, string>;
};

export type Flow = ReturnType<typeof flowOf>;

export function flowOf({ next, reading, ...content }: Content) {
  const aliases = new Map<string, string>(Object.entries(content.migrated?.anchors ?? {}).filter(([old, target]) => old !== target));
  for (const st of content.stages) aliases.set(`tab-${st.id}`, st.id);
  const question = new Map(content.questions.map((q) => [q.id, q]));
  const byStage = new Map<string, Map<number, number>>();
  const latest = new Map<string, number>();
  // Later questions come first so a cross-Stage continuation is indexed before its earlier attempts.
  for (let i = content.questions.length - 1; i >= 0; i--) {
    const { id, again, stage, q } = content.questions[i]!;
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
    question,
    latestAttempt: new Map([...latest].map(([id, index]) => [id, content.questions[index]!])),
    stage: new Map(content.stages.map((st) => [st.id, st])),
    aliases,
  };
  const rounds = new Map<string, Round>();
  let latestRound: Round | undefined;
  for (const stage of index.stages) {
    for (const item of stage.items) {
      if (item.type !== "round") continue;
      const { round } = item;
      rounds.set(round.id, round);
      if (!latestRound || round.seq >= latestRound.seq) latestRound = round;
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
  const summaries = new Map<string, { assumed: StageView["assumed"]; decidedCount: number }>();
  for (const stage of index.stages) {
    const blocks = entries.get(stage.id)!;
    const nextQuestion = waiting.byStage.get(stage.id)?.items[0]?.q;
    const openEntry = (nextQuestion && byId.get(nextQuestion.id))
      ?? blocks.publications.findLast(b => b.kind === "result") ?? blocks.historical.findLast(b => b.kind === "result");
    stageEntries.set(stage.id, { ...projectStageEntries(index, blocks, openEntry), draft: stage.state === "in-progress" });
    for (const item of stage.items) {
      if (item.type !== "close") continue;
      summaries.set(item.close.id, {
        assumed: stage.assumed.filter(a => item.close.assumed.includes(a.id)),
        decidedCount: item.close.decisions.filter(d => d.current_answer === "picked" || d.current_answer === "resolved").length,
      });
    }
  }
  return {
    ...index,
    waiting,
    decided: projectDecided(index.stages),
    stageEntries,
    rounds,
    catchUp: { goal: index.flow.title, now: latestRound?.now, agent: activeStage },
    stageless,
    summaries,
    stageGroups: projectStageGroups(index.stages, waiting.byStage),
    visit: projectVisit(index, reading),
    progressLists: projectProgress(index.progress),
    contextLists: {
      backgrounds: index.stages.flatMap(stage => stage.background ? [{ stage, bg: stage.background }] : []),
      terms: index.questions.flatMap(q => (q.terms ?? []).map(t => ({ q, t }))),
      backlinks: index.questions.flatMap(q => q.result_links.map(link => ({ q, link }))),
    },
  };
}

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

function projectWaiting(flow: FlowIndex, next: string[], rounds: ReadonlyMap<string, Round>) {
  const items: WaitingItem[] = [];
  const byStage = new Map<string, WaitingStage>();
  const covering = new Map<string, QuestionView>();
  for (const id of next) {
    const q = flow.question.get(id);
    if (!q) continue;
    let group = byStage.get(q.stage);
    if (!group) {
      const stage = flow.stage.get(q.stage)!;
      byStage.set(q.stage, group = { stage, name: stageWorkName(flow, stage), items: [], count: 0 });
    }
    const round = rounds.get(q.round);
    const concern = questionHasConcern(flow, q);
    const lead = (q.brief ? round?.now : undefined)
      ?? sentences.segment(q.description.trim())[Symbol.iterator]().next().value?.segment.trim();
    const status = q.answer.state !== "open" ? foldedQuestionOutcome(q) : concern ? "Concern" : "Open";
    const timestamp = round?.time ? Date.parse(round.time) : NaN;
    const item = { id, title: q.title, q, concern, lead, status, timestamp, time: Number.isFinite(timestamp) ? round?.time : undefined };
    if (q.clears && !covering.has(q.clears)) covering.set(q.clears, q);
    items.push(item);
    group.items.push(item);
    group.count++;
  }
  const queue: (WaitingItem | WaitingBlocker)[] = [...items];
  const covered = new Set<string>();
  for (const blocker of flow.progress.blockers) {
    if (blocker.resolved) continue;
    if (covering.has(blocker.id)) covered.add(blocker.id);
    else queue.push({ id: blocker.id, title: blocker.text, blocker, time: blocker.opened, timestamp: Date.parse(blocker.opened) });
  }
  const order = (item: WaitingItem | WaitingBlocker) => Number.isFinite(item.timestamp) ? item.timestamp : Infinity;
  const seq = (item: WaitingItem | WaitingBlocker) => "q" in item ? rounds.get(item.q.round)?.seq ?? Infinity : Infinity;
  queue.sort((a, b) => order(a) - order(b) || seq(a) - seq(b));
  const rank = new Map(queue.map((item, i) => [item.id, i]));
  return { items, byStage, queue, rank, covering, covered, oldest: queue[0], count: queue.length };
}

const isDecided = (q: QuestionView) => q.answer.state === "picked" || q.answer.state === "resolved";

function projectDecided(stages: StageView[]) {
  const groups = [];
  const assumed = [];
  let count = 0;
  for (const stage of stages) {
    const questions = stage.asked.filter(isDecided);
    if (questions.length) groups.push({ stage, questions });
    count += questions.length;
    for (const pick of stage.assumed) assumed.push({ stage, pick });
  }
  return { groups, count, assumed };
}

function projectStageEntries(flow: FlowIndex, blocks: StageEntries, openEntry?: Entry) {
  const jump: Jump[] = [];
  let includedAssumed = false;
  for (const group of [blocks.historical, blocks.publications]) {
    for (const block of group) {
      if (block.kind === "assumed" && !includedAssumed) {
        jump.push({ id: `${block.id}-batch`, label: "Assumed picks" });
        includedAssumed = true;
      } else if (block.kind === "background" || block.kind === "result") {
        jump.push({ id: block.id, label: blockLabel(flow, block) });
      } else if (block.kind === "question") {
        const q = flow.question.get(block.id);
        if (!q?.latest || flow.latestAttempt.has(q.id)) continue;
        const state = q.open && questionHasConcern(flow, q) ? "Concern"
          : q.answer.state === "open" && q.open ? "Open" : foldedQuestionOutcome(q);
        jump.push({ id: q.id, label: `Q${q.q}. ${q.title}`, state });
      }
    }
  }
  return { ...blocks, openEntry, jump };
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
      if (previous?.type === "round" && previous.id === round.id) {
        previous.blocks.push(block);
        previous.numbers.push(q.q);
      } else ordered.push({ type: "round", id: round.id, round, blocks: [block], numbers: [q.q] });
    } else ordered.push({ type: "entry", id: block.id, block });
  }
  return ordered;
}

export function stageView(flow: Flow, stage: string, selected?: string) {
  const blocks = flow.stageEntries.get(stage)!;
  const id = selected ?? blocks.openEntry?.id;
  const publishedAt = id ? blocks.publications.findIndex(block => block.id === id) : -1;
  const historicalAt = id && publishedAt < 0 ? blocks.historical.findIndex(block => block.id === id) : -1;
  const card = blocks.publications[publishedAt] ?? blocks.historical[historicalAt];
  const earlierHistory = historicalAt < 0 ? blocks.historical : blocks.historical.slice(0, historicalAt);
  const earlierPublications = publishedAt < 0 ? (card ? [] : blocks.publications) : blocks.publications.slice(0, publishedAt);
  const later = publishedAt >= 0 ? blocks.publications.slice(publishedAt + 1)
    : historicalAt >= 0 ? [...blocks.historical.slice(historicalAt + 1), ...blocks.publications] : [];
  const decided = (entries: Entry[]) => entries.reduce((count, block) => {
    const q = block.kind === "question" && flow.question.get(block.id);
    return q && isDecided(q) ? count + 1 : count;
  }, 0);
  return {
    card,
    earlierCount: earlierHistory.length + earlierPublications.length,
    decidedCount: decided(earlierHistory) + decided(earlierPublications),
    earlierHistorical: readingSections(flow, earlierHistory),
    earlierPublished: readingSections(flow, earlierPublications),
    later: later.map(block => ({ block, title: blockLabel(flow, block) })),
    laterWaiting: later.reduce((count, block) => count + (flow.question.get(block.id)?.open ? 1 : 0), 0),
  };
}

function projectStageGroups(stages: StageView[], byStage: ReadonlyMap<string, WaitingStage>) {
  const waiting: WaitingStage[] = [];
  const other: StageView[] = [];
  const finished = new Map<string, { stages: StageView[]; count: number }>();
  for (const stage of stages) {
    const queue = byStage.get(stage.id);
    if (queue) waiting.push(queue);
    else if (stage.state !== "finished") other.push(stage);
    else {
      const ticket = stage.ticket?.replace(/^#/, "") ?? "";
      const group = finished.get(ticket);
      if (group) {
        group.stages.push(stage);
        group.count++;
      } else finished.set(ticket, { stages: [stage], count: 1 });
    }
  }
  return { waiting, other, finished };
}

export function jumpEntries(flow: Flow, view: string): readonly Jump[] {
  if (view === "overview") return [
    ...(flow.waiting.count ? [{ id: "overview:decisions", label: "Needs you" }] : []),
    { id: "overview:progress-row", label: "Progress" },
    { id: "observations", label: "Observations" },
    ...(flow.wayfinder ? [{ id: "overview:tickets", label: "Tickets" }] : []),
    { id: "overview:decided", label: "Decided" },
  ];
  if (view === "topics") return flow.topics.map(t => ({ id: t.id, label: t.title }));
  return flow.stageEntries.get(view)?.jump ?? [];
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
  for (const blocker of flow.progress.blockers) blocks[blocker.id] = blocker.resolved?.text ?? "";
  return { blocks, entries };
}

export function changesSinceVisit(flow: Flow, seen: Visit) {
  const marked = new Set<string>();
  for (const item of flow.waiting.queue) if ("blocker" in item && !Object.hasOwn(seen.blocks, item.id)) marked.add(item.id);
  const entries = flow.visit.entries.flatMap(({ block, result }) => {
    const { id, publication } = block;
    const isNew = publication !== undefined && publication > seen.revision;
    if (!isNew && !(Object.hasOwn(seen.blocks, id) && seen.blocks[id] !== flow.visit.blocks[id])) return [];
    if (flow.waiting.rank.has(id)) {
      marked.add(id);
      return [];
    }
    const prior = Number(seen.blocks[id]);
    const version = !isNew && (result?.history.find(h => h.changed === prior) ?? result?.history.at(-1));
    const destination = version ? `${id}-changes-${version.changed}` : id;
    const label = blockLabel(flow, block);
    const stageLabel = block.stage ? flow.stage.get(block.stage)?.label : "Topic notes";
    return [{ id, label, stageLabel, destination, status: isNew ? "New" : "Revised", historical: publication === undefined }];
  });
  return { marked, entries };
}

export function questionHasConcern(flow: Pick<FlowIndex, "question">, q: QuestionView): boolean {
  return q.answer.reading?.outcome === "concern" || (!!q.again && flow.question.get(q.again)?.answer.reading?.outcome === "concern");
}

export function stageWorkName(flow: Pick<FlowIndex, "wayfinder">, stage: StageView): string {
  if (!stage.ticket || !flow.wayfinder) return stage.label;
  const id = stage.ticket.replace(/^#/, "");
  const match = (t: { id: string }) => t.id.replace(/^#/, "") === id;
  return flow.wayfinder.tickets.find(match)?.title
    ?? flow.wayfinder.history.findLast(map => map.tickets.some(match))?.tickets.find(match)?.title
    ?? stage.label;
}

export const optionLabel = (q: QuestionView, letter: string) => q.options[letter.charCodeAt(0) - 65]?.label ?? letter;

export function sourceText(flow: Flow, id: string): string {
  return flow.sources.find((x) => x.id === id)?.text ?? id;
}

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

function creditedAnswer(a: QuestionView["answer"]) {
  if (a.picks) return { kind: "pick", text: a.picks.join(", ") } as const;
  if (a.legacy?.other !== undefined) return { kind: "legacy", text: a.legacy.other } as const;
  if (a.reading?.outcome === "resolved") return { kind: "reading", text: a.reading.decision } as const;
}

export function foldedQuestionOutcome(q: QuestionView): string {
  const { answer: a } = q;
  const status = a.response?.status;
  const reading = a.reading;
  const credited = creditedAnswer(a);
  const outcome = credited?.kind === "pick" ? `Your pick: ${credited.text}`
    : credited?.kind === "legacy" ? `Recorded answer: ${credited.text}`
    : credited?.kind === "reading" ? `Agent read your words: ${credited.text}`
    : status && status !== "answered" ? NON_CONSENT[status]
    : reading?.outcome === "concern" ? "Concern"
    : reading?.outcome === "question" ? "Question, not settled"
    : a.correction ? "Unresolved after correction"
    : "Not settled";
  if (!q.retired) return outcome;
  return outcome === "Not settled" ? "Retired" : `Retired · ${outcome}`;
}

function answerOutcome(q: QuestionView): QuestionOutcome {
  const a = q.answer;
  const credited = creditedAnswer(a);
  if (credited?.kind === "pick") return { cls: "text-flow-yellow", html: `Your pick: ${inline(credited.text)}` };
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
