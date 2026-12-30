import type { WayfinderTicket } from "#flow/model.ts";
import type { Check } from "#flow/progress.ts";
import { currentStop } from "#flow/reader-attention.ts";
import type { Content, QuestionView, StageView } from "./flow";
import { shortReadingTime } from "./format";
import { ticketName as ticketId } from "./stopped";

const ticketStates = {
  resolved: ["done", "green"], claimed: ["in progress", "blue"], blocked: ["waits", "subtext0"],
  frontier: ["not started", "subtext0"], "out-of-scope": ["out of scope", "subtext0"],
} as const;
const MAP_COLUMNS = 3, MAP_TICKETS = 8, MAP_TITLE = 30, MAP_STATUS = 33;

export function ticketMap(flow: WorkFlow, tickets: WayfinderTicket[], halted: boolean) {
  const ids = new Map(tickets.map((t, i) => [t.id, `t${i}`]));
  const source = ["flowchart LR"];
  const waits = (id?: string) => !!id && (flow.question.get(id)?.open || flow.progress.blockers.some(b => b.id === id && b.user && !b.resolved));
  const nodes = tickets.map(ticket => {
    const id = ids.get(ticket.id)!;
    source.push(`${id}[${id}<br/>status]`);
    const waiting = !flow.closed && ticket.state !== "resolved" && ticket.state !== "out-of-scope" && waits(ticket.waits_for);
    const stopped = halted && ticket.state === "claimed";
    const [state, colour] = waiting ? ["waits for you", "peach"] as const : stopped ? ["stopped", "subtext0"] as const : ticketStates[ticket.state];
    const activity = waiting ? state : ticket.state === "claimed" && !stopped ? ticket.now ?? state : ticket.now ? `${state}, ${ticket.now}` : state;
    const number = ticketId(ticket.id);
    const after = ticket.blockers.length ? ` · after ${ticket.blockers.map(ticketId).join(", ")}` : "";
    return {
      id, ticket: ticket.id, title: ticket.title, number, activity, status: `${number} · ${activity}`, after, colour, state: ticket.state,
      link: /^https?:\/\//i.test(ticket.url) ? ticket.url : undefined, url: ticket.url,
    };
  });
  for (const t of tickets) for (const dep of t.blockers) source.push(`${ids.get(dep)} --> ${ids.get(t.id)}`);
  const depths = new Map<string, number>();
  const blockers = new Map(tickets.map(t => [t.id, t.blockers]));
  const depth = (id: string): number => {
    let value = depths.get(id);
    if (value === undefined) depths.set(id, value = 1 + Math.max(0, ...blockers.get(id)!.map(depth)));
    return value;
  };
  const fits = nodes.length <= MAP_TICKETS && nodes.every(n => n.title.length <= MAP_TITLE && n.status.length <= MAP_STATUS)
    && tickets.every(t => depth(t.id) <= MAP_COLUMNS);
  return { nodes, fits, source: source.join("\n"), name: nodes.map(n => `${n.title}, ${n.status}${n.after}`).join("; ") };
}
export type TicketMap = ReturnType<typeof ticketMap>;

type Numbered = Check & { run: NonNullable<Check["run"]> };
function checkSeries(checks: Numbered[], flow: WorkFlow, halted: boolean) {
  checks.sort((a, b) => b.run.number - a.run.number);
  const newest = checks[0]!;
  const total = newest.run.total;
  const heading = `${newest.name}, newest first.${total ? ` ${total} ${total === 1 ? "part" : "parts"} must pass.` : ""}`;
  const row = ({ id, outcome, evidence, run }: Numbered) => {
    const q = run.allowed_by && flow.question.get(run.allowed_by);
    const question = q && { id: q.id, label: `${q.stage === newest.reported.stage ? "" : `${flow.stage.get(q.stage)?.label} `}Q${q.q}` };
    const counts = run.passed === undefined ? "" : `, ${run.passed} of ${run.total} passed`;
    const permission = question ? `${run.scope ? " as you " : ""}allowed in ${question.label}` : "";
    const detail = `${run.scope ?? ""}${permission}`;
    return {
      id: `${id}-run`, label: `Check ${run.number}${run.reason ? `: ${run.reason}` : ""}`, evidence, question,
      state: outcome === "pending" ? halted ? "unknown" : "in-progress" : outcome === "passed" ? "finished" : "failed",
      count: `${outcome === "pending" ? halted ? "stopped" : "running" : outcome}${counts}${detail ? `, ${detail}` : ""}`,
    };
  };
  const rows = [];
  for (let i = 0; i < checks.length; i++) {
    const check = checks[i]!;
    const start = i;
    if (i >= 2 && check.outcome === "failed") {
      while (checks[i + 1]?.outcome === "failed" && checks[i + 1]!.run.number === checks[i]!.run.number - 1) i++;
    }
    if (start === i) rows.push(row(check));
    else {
      const older = checks.slice(start, i + 1);
      const comparable = older.every(c => c.run.passed !== undefined && c.run.total === check.run.total);
      const best = comparable ? Math.max(...older.map(c => c.run.passed!)) : undefined;
      rows.push({ id: `${checks[i]!.id}-older`, label: `Show checks ${checks[i]!.run.number} to ${check.run.number}`,
        count: best === undefined ? "failed" : `failed, the best had ${best} of ${check.run.total}`, state: "failed", older: older.map(row) });
    }
  }
  const { outcome, run } = newest;
  const result = outcome === "pending" ? `is ${halted ? "stopped" : "running"}` : outcome === "failed" && run.passed !== undefined ? `failed, ${run.passed} of ${run.total} passed` : outcome;
  return { id: `${checks.at(-1)!.id}-series`, name: newest.name, heading, rows, latest: { state: row(newest).state, text: `Check ${run.number} ${result}` } };
}
export type RunRow = Extract<ReturnType<typeof checkSeries>["rows"][number], { evidence: string[] }>;

export type WorkFlow = Pick<Content, "progress" | "wayfinder"> & { closed: boolean; question: Map<string, QuestionView>; stage: Map<string, StageView> };
export function runningWork(flow: WorkFlow, stage: StageView) {
  const { progress, closed } = flow;
  const halted = closed || !!currentStop(stage);
  const actions = progress.blockers.flatMap(b => {
    if (closed || !b.user || b.resolved || b.stage !== stage.id) return [];
    const waits = progress.tasks.filter(t => t.blocked_by.includes(b.id)).map(t => ({
      id: t.id, title: t.title, state: t.state === "pending" ? "not started" : "paused",
    }));
    return [{ ...b.user, id: `${b.id}-action`, since: shortReadingTime(b.opened), waits }];
  });
  if (stage.state !== "in-progress") return actions.length ? { actions, checks: [], map: undefined, completed: [] } : undefined;
  const runs = new Map<string, Numbered[]>();
  for (const check of progress.checks) {
    if (!check.run || check.reported.stage !== stage.id) continue;
    const group = runs.get(check.name) ?? [];
    group.push({ ...check, run: check.run });
    runs.set(check.name, group);
  }
  const tickets = flow.wayfinder?.stage === stage.id ? flow.wayfinder.tickets : undefined;
  const map = tickets?.length ? ticketMap(flow, tickets, halted) : undefined;
  const checks = Array.from(runs.values(), group => checkSeries(group, flow, halted));
  const completed = map ? progress.tasks.filter(t => t.stage === stage.id && t.state === "done").map(t => ({
    id: `${t.id}-done`, label: t.title, count: t.evidence[0], evidence: t.evidence,
  })) : [];
  if (actions.length || checks.length || map) return { actions, checks, map, completed };
}
export type RunningWork = NonNullable<ReturnType<typeof runningWork>>;

type Answer = { q: QuestionView; outcome: string; repetition?: string; quoted?: boolean };
export function earlierAnswers(stage: StageView, answers: Answer[]) {
  const through = stage.answers?.through;
  const end = through ? answers.findIndex(a => a.q.id === through) + 1 : 0;
  const count = end || (answers.length > 10 ? answers.length - 5 : 0);
  if (!count) return;
  const group = answers.splice(0, count);
  const first = group[0]!.q.q, last = group.at(-1)!.q.q;
  const label = count === 1 ? `Show Q${first}` : count === last - first + 1 ? `Show Q${first} to Q${last}` : "Show earlier answers";
  return { id: `${stage.id}-older-answers`, group, label,
    count: `${count} ${count === 1 ? "answer" : "answers"}${end ? `: ${stage.answers!.result}` : ""}` };
}
