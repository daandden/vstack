export type ReadFailure = { offline: boolean; error?: string };

export function openingPage(failure?: ReadFailure, previous?: { title: string; goal?: string }) {
  if (!failure) return {
    title: "Flow page", view: "opening", goal: undefined, status: { state: "in-progress", lead: "Opening the page…" },
  } as const;
  return {
    title: previous?.title ?? "Flow page", view: "not available", goal: previous?.goal,
    status: { state: "failed", lead: "This page cannot be read.", detail: failure.error },
  } as const;
}

type Message = { sentence?: string; verdict?: string };
type Facts = {
  offline?: boolean;
  error?: string;
  closed?: StatusLine;
  stoppedSession?: Message;
  blocker?: Message & { user: boolean };
  question?: Message & { reading?: "ahead" | "back"; picker?: number; decisions?: string };
  quiz?: boolean;
  review?: Message;
  topics?: "empty" | "historical";
  emptyStage?: boolean;
  working?: Message;
  reopened?: { lead: string; detail: string };
  invitation?: boolean;
  finished?: Message & { decided?: string; shipped?: string };
};

export type StatusLine = {
  state: "failed" | "unknown" | "waiting" | "in-progress" | "finished";
  lead: string;
  detail?: string;
  decisions?: string;
  open?: { id: string; label: string };
};

export function statusLine(facts: Facts): StatusLine {
  if (facts.offline) return {
    state: "failed", lead: "The page server stopped.",
    detail: "You still see the last version, and you can still answer in the picker. The page updates by itself when the server is back.",
  };
  if (facts.error) return { state: "failed", lead: "This page could not be updated.", detail: facts.error };
  if (facts.closed) return facts.closed;
  if (facts.stoppedSession) return { state: "failed", lead: "Stopped, and only you can start it again.", detail: facts.stoppedSession.sentence };
  if (facts.blocker) return { state: "failed", lead: facts.blocker.user ? "Stuck, and only you can fix it." : "Stuck.", detail: facts.blocker.sentence };
  if (facts.question?.reading) return {
    state: "waiting", lead: facts.question.reading === "ahead" ? "You are reading ahead." : "You are reading an earlier question.",
    detail: `The picker still shows Q${facts.question.picker}. After you answer it, the page follows the picker again.`,
  };
  if (facts.question) return {
    state: "waiting", lead: facts.question.verdict ?? "You decide.", detail: facts.question.sentence, decisions: facts.question.decisions,
  };
  if (facts.quiz) return {
    state: "in-progress", lead: "A quiz is open in the picker.",
    detail: "You can skip it. The work goes on, and nothing is waiting on you.",
  };
  if (facts.topics === "historical") return { state: "unknown", lead: "These come from before stages were recorded, so their order is unknown." };
  if (facts.topics === "empty") return {
    state: "unknown", lead: "No topics yet.", detail: "The agent writes one when several questions depend on the same finding.",
  };
  if (!facts.review && facts.working && facts.reopened) return { state: "in-progress", ...facts.reopened };
  if (!facts.review && !facts.working && facts.finished?.shipped) {
    const { shipped, sentence } = facts.finished;
    return { state: "finished", lead: `Shipped on ${shipped}.`, detail: `${sentence ? `${sentence.replace(/[^.!?]$/, "$&.")} ` : ""}Nothing is waiting on you.` };
  }
  if (!facts.review && !facts.working && facts.finished?.decided) {
    return { state: "finished", lead: `Decided on ${facts.finished.decided}:`, detail: facts.finished.sentence };
  }
  const message = facts.review ?? facts.working ?? facts.finished;
  const state = facts.review ? "failed" : facts.working ? "in-progress" : "finished";
  const nothing = facts.emptyStage ? "Nothing to read yet." : "Nothing is waiting on you.";
  if (!message?.sentence) return { state, lead: message?.verdict ?? nothing };
  if (state === "in-progress" && facts.invitation && message.verdict) {
    return { state, lead: message.verdict, detail: message.sentence };
  }
  return {
    state, lead: message.verdict ?? message.sentence,
    detail: message.verdict ? `${message.sentence} ${nothing}` : nothing,
  };
}
