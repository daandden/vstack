type Message = { sentence?: string; verdict?: string };
type Facts = {
  offline?: boolean;
  closed?: string;
  stoppedSession?: Message;
  blocker?: Message;
  question?: Message & { reading?: "ahead" | "back"; picker?: number };
  review?: Message;
  working?: Message;
  invitation?: boolean;
  finished?: Message;
};

export type StatusLine = {
  state: "failed" | "unknown" | "waiting" | "in-progress" | "finished";
  lead: string;
  detail?: string;
};

export function statusLine(facts: Facts): StatusLine {
  if (facts.offline) return {
    state: "failed", lead: "The page server stopped.",
    detail: "You still see the last version, and you can still answer in the picker. The page updates by itself when the server is back.",
  };
  if (facts.closed) return { state: "unknown", lead: facts.closed };
  if (facts.stoppedSession) return { state: "failed", lead: "Stopped, and only you can start it again.", detail: facts.stoppedSession.sentence };
  if (facts.blocker) return { state: "failed", lead: "Stuck, and only you can fix it.", detail: facts.blocker.sentence };
  if (facts.question?.reading) return {
    state: "waiting", lead: facts.question.reading === "ahead" ? "You are reading ahead." : "You are reading an earlier question.",
    detail: `The picker still shows Q${facts.question.picker}. After you answer it, the page follows the picker again.`,
  };
  if (facts.question) return { state: "waiting", lead: facts.question.verdict ?? "You decide.", detail: facts.question.sentence };
  const message = facts.review ?? facts.working ?? facts.finished;
  const state = facts.review ? "failed" : facts.working ? "in-progress" : "finished";
  const nothing = "Nothing is waiting on you.";
  if (!message?.sentence) return { state, lead: message?.verdict ?? nothing };
  if (state === "in-progress" && facts.invitation && message.verdict) {
    return { state, lead: message.verdict, detail: message.sentence };
  }
  return {
    state, lead: message.verdict ?? message.sentence,
    detail: message.verdict ? `${message.sentence} ${nothing}` : nothing,
  };
}
