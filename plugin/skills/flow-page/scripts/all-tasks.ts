import type { AllTasks, TaskRow } from "./host-api.ts";
import { openTaskQuestions, taskView, type State } from "./model.ts";
import { blockerClearLabel, latestStatus, mergeWaiting, stageWorkName, waitingCount as countWaiting, waitingOrder, waitingQuestion } from "./reader-attention.ts";

type Activity = TaskRow["activity"] & { state: State };
const hour = 60 * 60_000;

export function allTasks(activities: Iterable<Activity>, urlOf: (id: string) => string, now: number): AllTasks {
  const groups: AllTasks["groups"] = { needsYou: [], working: [], stalled: [], quiet: [] };
  const oldestAt = new Map<string, number>();
  const lastKnown = new Map<string, number>();
  let waitingCount = 0;
  for (const { state, since, exact } of activities) {
    const task = taskView(state);
    const { id, title, created } = task.flow;
    const rounds = new Map(task.rounds.map(round => [round.id, round]));
    const items = [...task.open.values()].map(question => waitingQuestion(question, rounds.get(question.round)));
    const { oldest, count, covered } = mergeWaiting(items, task.blockers, rounds);
    const stage = task.stages.findLast(stage => stage.state === "in-progress");
    const agent = stage && { id: stage.id, name: stageWorkName(task, stage) };
    const lifecycle = task.lifecycle.at(-1);
    const closed = lifecycle?.event === "closed" ? lifecycle.time : undefined;
    const relatedBlocker = oldest && "q" in oldest && oldest.q.clears && covered.has(oldest.q.clears)
      ? task.blockers.find(blocker => blocker.id === oldest.q.clears) : undefined;
    const waitingStages = new Set(items.map(item => item.q.stage));
    const row: TaskRow = {
      id, title, url: urlOf(id), activity: { since, exact },
      waiting: { count, ...(oldest ? { oldest: { id: oldest.id, title: oldest.title, time: oldest.time, kind: "blocker" in oldest ? "blocker" : "question", hint: relatedBlocker && blockerClearLabel(relatedBlocker) } } : {}) },
      now: latestStatus(task.rounds), agent, closed, reached: task.reached,
      path: task.path,
      pathStages: Object.fromEntries(task.stages.map(({ id, label }) => [id, { label, waiting: waitingStages.has(id) }])),
    };
    if (oldest) {
      waitingCount += count;
      oldestAt.set(id, waitingOrder(oldest));
      groups.needsYou.push(row);
    } else if (agent && now - since >= hour) {
      groups.stalled.push(row);
    } else if (agent) {
      groups.working.push(row);
    } else {
      lastKnown.set(id, exact ? since : Date.parse(closed ?? task.stages.findLast(stage => stage.finished)?.finished ?? created));
      groups.quiet.push(row);
    }
  }
  groups.needsYou.sort((a, b) => oldestAt.get(a.id)! - oldestAt.get(b.id)! || a.id.localeCompare(b.id));
  groups.stalled.sort((a, b) => a.activity.since - b.activity.since || a.id.localeCompare(b.id));
  groups.working.sort((a, b) => b.activity.since - a.activity.since || a.id.localeCompare(b.id));
  groups.quiet.sort((a, b) => lastKnown.get(b.id)! - lastKnown.get(a.id)! || a.id.localeCompare(b.id));
  return { groups, waitingCount, asOf: now };
}

export function countOtherWaiting(activities: Iterable<Activity>, except: string): number {
  let total = 0;
  for (const { state } of activities) {
    if (state.flow.id === except) continue;
    total += countWaiting(openTaskQuestions(state), state.progress?.blockers);
  }
  return total;
}
