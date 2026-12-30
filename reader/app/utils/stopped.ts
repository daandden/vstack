import type { SessionStop } from "#flow/model.ts";
import type { Content } from "./flow";
import { shortReadingTime } from "./format";

const names = new Intl.ListFormat("en", { type: "conjunction" });
export const ticketName = (id: string) => /^\d+$/.test(id) ? `#${id}` : id;
const list = (tickets: string[]) => names.format(tickets.map(ticketName));
const sentence = (text: string) => /[.!?]$/.test(text) ? text : `${text}.`;

export function stoppedSession({ working, kept }: SessionStop) {
  return [
    working.length ? `The agent was working on ${list(working)}.` : "",
    kept.length ? `${list(kept)} ${kept.length === 1 ? "is" : "are"} saved.` : "",
    "Open the session again and type “continue”.",
  ].filter(Boolean).join(" ");
}

export function closedStatus({ lifecycle, progress }: Pick<Content, "lifecycle" | "progress">) {
  const last = lifecycle.at(-1);
  if (last?.event !== "closed") return;
  const time = shortReadingTime(last.time);
  if (last.stopped) return {
    state: "unknown", lead: `You stopped this on ${time}.`, detail: `${sentence(last.stopped.why)} ${sentence(last.stopped.kept)}`,
  } as const;
  const prs = progress.prs.flatMap(pr => pr.state === "merged" ? /\/(\d+)\/?$/.exec(pr.url)?.[1] ?? [] : []);
  const shipped = progress.reached?.value === "shipped" ? `Shipped${prs.length ? ` with ${list(prs)}` : ""}. ` : "";
  return { state: "finished", lead: `Closed on ${time}.`, detail: `${shipped}You can still read everything.` } as const;
}

export function reopenedStatus({ lifecycle }: Pick<Content, "lifecycle">) {
  const last = lifecycle.at(-1);
  if (last?.event !== "reopened" || !last.purpose) return;
  return { lead: `Opened again on ${shortReadingTime(last.time)}`, detail: `for ${sentence(last.purpose)} Your earlier decisions still count.` };
}
