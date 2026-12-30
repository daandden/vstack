import type { Question, Round, SessionStop, Stage, View } from "./model.ts";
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

export function currentStop(stage: Pick<Stage, "stops">): SessionStop | undefined {
  const last = stage.stops?.at(-1);
  return last?.continued ? undefined : last;
}

export function waitingQuestion<Q extends Pick<Question, "id" | "title">>(q: Q, round?: Round) {
  const timestamp = round?.time ? Date.parse(round.time) : NaN;
  return { id: q.id, title: q.title, q, timestamp, time: Number.isFinite(timestamp) ? round?.time : undefined };
}

const waitingOrder = (item: { timestamp: number }) => Number.isFinite(item.timestamp) ? item.timestamp : Infinity;

type WaitStop = { id: string; title: string; stop: SessionStop; time: string; timestamp: number };
type WaitQuestion = ReturnType<typeof waitingQuestion<Pick<Question, "id" | "title" | "round" | "clears">>>;
type WaitBlocker = { id: string; title: string; blocker: Blocker; time: string; timestamp: number };

const URGENCY = { stopped: 0, blocker: 1, question: 2 } as const;
const urgency = (item: WaitQuestion | WaitStop | WaitBlocker) =>
  URGENCY["stop" in item ? "stopped" : "q" in item ? "question" : "blocker"];

export function orderWaiting<T extends WaitQuestion>(items: T[], blockers: Blocker[], rounds: ReadonlyMap<string, Round>, stops: WaitStop[]) {
  const covering = new Map<string, T>();
  for (const item of items) if (item.q.clears && !covering.has(item.q.clears)) covering.set(item.q.clears, item);
  const queue: (T | WaitStop | WaitBlocker)[] = [...items, ...stops];
  const covered = new Set<string>();
  for (const blocker of blockers) {
    if (blocker.resolved) continue;
    if (covering.has(blocker.id)) covered.add(blocker.id);
    else if (blocker.user) queue.push({ id: blocker.id, title: blocker.text, blocker, time: blocker.opened, timestamp: Date.parse(blocker.opened) });
  }
  const seq = (item: typeof queue[number]) => ("q" in item ? rounds.get(item.q.round)?.seq : "blocker" in item ? item.blocker.seq : undefined) ?? Infinity;
  queue.sort((a, b) => urgency(a) - urgency(b) || waitingOrder(a) - waitingOrder(b) || seq(a) - seq(b));
  return { queue, covering, covered, first: queue[0], count: queue.length };
}
