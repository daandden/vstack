import { decisionNumber } from "./answerHistory";
import { foldedQuestionOutcome, isDecided, type Flow, type QuestionView, type StageView } from "./flow";
import { day, questionRow } from "./finished";
import { ticketMap } from "./running";
import { ticketName as ticketId } from "./stopped";

const URGENCY = ["failed", "waiting", "in-progress", "unknown", "finished"] as const;
type Standing = { state: (typeof URGENCY)[number]; word: string };
type Step = Standing & { id: string; label: string; note?: string };
const ROWS = 10;

export function shippedOn(flow: Pick<Flow, "progress">) {
  const { reached } = flow.progress;
  return reached?.value === "shipped" ? day(reached.time) : undefined;
}

export function standingOf(flow: Flow, stage: StageView): Standing {
  if (stage.state === "finished") return { state: "finished", word: "finished" };
  if (flow.closed) return { state: "unknown", word: "stopped" };
  const first = flow.waiting.queue.find(item => ("stop" in item ? item.id : "q" in item ? item.q.stage : item.blocker.stage) === stage.id);
  if (!first) return { state: "in-progress", word: "in progress" };
  if ("q" in first) return { state: "waiting", word: "needs you" };
  return { state: "failed", word: "stop" in first ? "stopped" : "blocked" };
}

export const isOver = (flow: Flow) => flow.closed || !flow.activeStage && !!shippedOn(flow);

function delivery(flow: Flow) {
  const { reached, prs } = flow.progress;
  const shipped = shippedOn(flow);
  if (!reached || !shipped) return;
  const merged = prs.filter(pr => pr.state === "merged").map(pr => {
    const number = pr.url.match(/\/(?:pull|pull-requests|merge_requests)\/(\d+)/)?.[1];
    return { id: pr.id, title: pr.title ?? "Pull request", url: pr.url, text: number ? `#${number} · merged` : "merged" };
  });
  return { lines: reached.have_now, prs: merged, proof: merged.length ? [] : reached.evidence, shipped };
}

export function plannedSteps(flow: Flow) {
  const stages = flow.stages.filter(stage => stage.state === "not-started").map(({ id, label }) => ({ id, label }));
  const { plan } = flow;
  const name = (text: string) => text.toLowerCase().replaceAll("-", " ").trim();
  const started = flow.stages.filter(stage => plan && stage.order > plan.after).map(stage => name(stage.skill));
  const steps = plan?.next?.filter(step => {
    const at = started.indexOf(name(step));
    if (at >= 0) started.splice(at, 1);
    return at < 0;
  }) ?? [];
  if (stages.length || steps.length) return { stages, text: steps.length ? `${stages.length ? ", " : ""}${steps.join(", ")}` : "" };
}

function decidedQuestion(flow: Flow, attempts: QuestionView[], ticket?: string) {
  const row = questionRow(flow, attempts);
  const { last, change } = row;
  const repeated = attempts.length > 1;
  const outcome = repeated ? row.outcome : foldedQuestionOutcome(last);
  return {
    id: `decided-${last.id}`, title: last.title, number: ticket ? undefined : `Q${last.q}`, ticket: ticket && ticketId(ticket.replace(/^#/, "")),
    repetition: !repeated ? undefined : attempts.length === 2 ? "asked twice" : `asked ${attempts.length} times`,
    outcome: change ? `${outcome}${/[.!?]$/.test(outcome) ? "" : "."}` : outcome, change,
    state: repeated && row.story ? "written" : last.answer.state, description: last.description,
    link: { id: last.id, label: `Open Q${last.q} in ${flow.stage.get(last.stage)!.label}` },
  };
}
export type DecidedQuestion = ReturnType<typeof decidedQuestion>;
type DecidedRow = { type: "question"; id: string; question: DecidedQuestion }
  | { type: "stage"; id: string; stage: string; label: string; state: "answers" | "finished"; count: string; result?: string; questions: DecidedQuestion[] };

function decidedRows(flow: Flow) {
  const attempts = Map.groupBy(flow.questions, q => `${q.stage}/${q.q}`);
  const answers = (n: number) => `${n} ${n === 1 ? "answer" : "answers"}`;
  return flow.stages.flatMap((stage): DecidedRow[] => {
    const ticket = stage.skill === "wayfinder" ? stage.ticket : undefined;
    const questions = stage.asked.filter(isDecided).map(q => decidedQuestion(flow, attempts.get(`${stage.id}/${q.q}`)!, ticket));
    if (ticket) return questions.map(question => ({ type: "question", id: question.id, question }));
    const row = { type: "stage", id: `decided-${stage.id}`, stage: stage.id, label: stage.label, questions } as const;
    // A group summary can cover only the first answers, so it speaks for the Stage only when it covers the last one.
    const covered = stage.answers?.through === flow.questions.findLast(q => q.stage === stage.id && isDecided(q))?.id;
    const result = covered ? stage.answers?.result ?? stage.result : stage.result ?? stage.answers?.result;
    if (questions.length) return [{ ...row, state: "answers", count: answers(questions.length), result }];
    const review = stage.results.findLast(r => r.review);
    if (!review || stage.state !== "finished") return [];
    const found = review.entries.length;
    return [{ ...row, state: "finished", count: stage.result ?? `${found} ${found === 1 ? "problem" : "problems"} found` }];
  });
}

export function overviewFor(flow: Flow) {
  const { wayfinder } = flow;
  const over = isOver(flow);
  const questions = !!wayfinder && flow.stage.get(wayfinder.stage)?.skill === "wayfinder";
  const decided = decidedRows(flow);
  const map = wayfinder?.tickets.length ? ticketMap(flow, wayfinder.tickets, flow.closed || !!flow.waiting.byStage.get(wayfinder.stage)?.stop) : undefined;

  const steps: Step[] = [];
  for (const stage of flow.stages) {
    if (stage.state === "not-started") continue;
    const step: Step = { id: stage.id, label: stage.label, ...standingOf(flow, stage) };
    if (questions && stage.skill === "wayfinder") {
      step.label = "Wayfinder";
      const at = steps.findIndex(other => other.label === "Wayfinder");
      if (at >= 0) {
        if (URGENCY.indexOf(step.state) <= URGENCY.indexOf(steps[at]!.state)) steps[at] = step;
        continue;
      }
    }
    steps.push(step);
  }
  const owner = map && steps.find(step => step.state !== "finished" && (questions ? step.label === "Wayfinder" : step.id === wayfinder!.stage));
  if (owner && map && (questions || !map.fits)) {
    const work = map.nodes.filter(node => node.state !== "out-of-scope");
    const done = `${work.filter(node => node.state === "resolved").length} of ${work.length} ${questions ? "decided" : "done"}`;
    owner.note = questions ? `settles the open questions before the spec · ${done}` : `· ${done}`;
  }

  let rows, more;
  if (map && !map.fits) {
    const answered = new Set(decided.map(row => row.type === "question" && row.question.ticket));
    const open = map.nodes.filter(node => node.state !== "resolved");
    const settled = map.nodes.filter(node => node.state === "resolved" && !(questions && answered.has(node.number)));
    rows = open.slice(0, ROWS);
    const rest = [...open.slice(ROWS), ...settled];
    if (rest.length) more = { nodes: rest, label: `Show ${rest.length} ${rest.length === settled.length ? "finished" : "more"} ${rest.length === 1 ? "ticket" : "tickets"}` };
  }

  const named = (step: Step) => ({ ...step, name: `${step.label}, ${step.word}` });
  const { assumed, standing } = flow.decided;
  const example = assumed.find(({ pick }) => pick.example && !pick.reopened_by && !pick.correction)?.pick.example;
  const agent = assumed.length ? {
    count: `${standing.count}${example ? `, for example: ${example}` : ""}`,
    rows: assumed.map(({ pick }) => {
      const next = pick.reopened_by && flow.question.get(pick.reopened_by);
      return { id: pick.id, number: decisionNumber(pick.id), decision: pick.decision, pick: pick.pick.split("\n")[0]!,
        reopened: next ? { id: next.id, label: `Reopened in ${flow.stage.get(next.stage)!.label} Q${next.q}` } : undefined };
    }),
  } : undefined;

  return {
    delivery: delivery(flow), later: flow.plan?.later,
    stands: {
      heading: over ? "How it got there" : "Where it stands",
      steps: steps.filter(step => step !== owner || !owner.note).map(named), current: owner?.note ? named(owner) : undefined,
      planned: over ? undefined : plannedSteps(flow), map: map && { ...map, nodes: rows ?? map.nodes }, more,
    },
    decided: { heading: over ? "Decided" : "Decided so far", rows: decided, agent },
  };
}
export type Overview = ReturnType<typeof overviewFor>;
