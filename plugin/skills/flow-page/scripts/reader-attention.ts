import type { Question, Round, Stage, View } from "./model.ts";
import type { Blocker } from "./progress.ts";

type WorkStage = Pick<Stage, "ticket"> & { label: string };

export function stageWorkName(flow: Pick<View, "wayfinder">, stage: WorkStage): string {
  if (!stage.ticket || !flow.wayfinder) return stage.label;
  const id = stage.ticket.replace(/^#/, "");
  const match = (ticket: { id: string }) => ticket.id.replace(/^#/, "") === id;
  return flow.wayfinder.tickets.find(match)?.title
    ?? flow.wayfinder.history.findLast(map => map.tickets.some(match))?.tickets.find(match)?.title
    ?? stage.label;
}

export function latestStatus(rounds: Iterable<Round>): string | undefined {
  let latest: Round | undefined;
  for (const round of rounds) if (!latest || round.seq >= latest.seq) latest = round;
  return latest?.now;
}

export function blockerClearLabel(blocker: Pick<Blocker, "tasks">): string {
  const count = new Set(blocker.tasks).size;
  return count ? `unblocks ${count} ${count === 1 ? "task" : "tasks"}` : "clears a blocker";
}

export function waitingQuestion<Q extends Pick<Question, "id" | "title">>(q: Q, round?: Round) {
  const timestamp = round?.time ? Date.parse(round.time) : NaN;
  return { id: q.id, title: q.title, q, timestamp, time: Number.isFinite(timestamp) ? round?.time : undefined };
}

export const waitingOrder = (item: { timestamp: number }) => Number.isFinite(item.timestamp) ? item.timestamp : Infinity;

type WaitQuestion = ReturnType<typeof waitingQuestion<Pick<Question, "id" | "title" | "round" | "clears">>>;
const waitsWithoutQuestion = (blocker: Blocker, covering: ReadonlySet<string> | ReadonlyMap<string, unknown>) =>
  !blocker.resolved && !covering.has(blocker.id);

export function waitingCount(questions: ReadonlyMap<string, Pick<Question, "clears">>, blockers?: readonly Blocker[]): number {
  if (!blockers?.length) return questions.size;
  const covering = new Set<string>();
  for (const question of questions.values()) if (question.clears) covering.add(question.clears);
  let count = questions.size;
  for (const blocker of blockers) if (waitsWithoutQuestion(blocker, covering)) count++;
  return count;
}

export function mergeWaiting<T extends WaitQuestion>(items: T[], blockers: Blocker[], rounds: ReadonlyMap<string, Round>) {
  const covering = new Map<string, T>();
  for (const item of items) if (item.q.clears && !covering.has(item.q.clears)) covering.set(item.q.clears, item);
  const queue: (T | { id: string; title: string; blocker: Blocker; time: string; timestamp: number })[] = [...items];
  const covered = new Set<string>();
  for (const blocker of blockers) {
    if (waitsWithoutQuestion(blocker, covering)) queue.push({ id: blocker.id, title: blocker.text, blocker, time: blocker.opened, timestamp: Date.parse(blocker.opened) });
    else if (!blocker.resolved) covered.add(blocker.id);
  }
  const seq = (item: typeof queue[number]) => ("q" in item ? rounds.get(item.q.round)?.seq : item.blocker.seq) ?? Infinity;
  queue.sort((a, b) => waitingOrder(a) - waitingOrder(b) || seq(a) - seq(b));
  return { queue, covering, covered, oldest: queue[0], count: queue.length };
}

export function catchUpNext(waitingTitle: string | undefined, agentName: string | undefined, starting = false) {
  if (waitingTitle !== undefined) return { actor: "You", action: waitingTitle };
  if (starting) return { actor: "Agent", action: "is starting this Stage" };
  if (agentName !== undefined) return { actor: "Agent", action: `working on ${agentName}` };
  return { action: "Nothing is waiting on you" };
}
