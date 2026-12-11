import { mock } from "bun:test";

/** One judgment that the extension sent through the candidate of omp's judge chain. */
export interface JudgeCall {
  request: { state: any; questions: Record<string, any> };
  /** The signal passed to the candidate's judge call. */
  signal?: AbortSignal;
  /** The signal passed to withCandidate. */
  chainSignal?: AbortSignal;
  /** The deps passed to resolveJudge. */
  deps: any;
}

/**
 * The fake judge chain of `@oh-my-pi/pi-coding-agent/judgment`. `kind` is the backend kind that withCandidate reports.
 * `respond` answers each candidate judge call. Tests set these and read `calls` and `resolved`.
 */
export const judge: {
  kind: string;
  respond: (request: JudgeCall["request"], signal?: AbortSignal) => Promise<unknown>;
  calls: JudgeCall[];
  resolved: any[];
  journaled: unknown[];
} = {
  kind: "native",
  respond: async () => { throw new Error("No fake judge response"); },
  calls: [],
  resolved: [],
  journaled: [],
};

/** Resets the fake judge to a native backend that answers each question with the given P(yes). */
export function judgeAnswers(scores: Record<string, number>): void {
  judge.kind = "native";
  judge.calls = [];
  judge.resolved = [];
  judge.journaled = [];
  judge.respond = async () => ({ answers: Object.fromEntries(Object.entries(scores).map(([name, noul]) => [name, { type: "noul", noul }])) });
}

const judgmentCache = { name: "shared judgment cache" };

mock.module("@oh-my-pi/pi-coding-agent", () => ({ settings: {} }));
mock.module("@oh-my-pi/pi-coding-agent/judgment", () => ({
  hasNativeJudge: (_settings: unknown, registry: any) => registry.nativeJudge,
  journalJudgmentUsage: (sessionManager: unknown) => {
    judge.journaled.push(sessionManager);
    return () => {};
  },
  sharedJudgmentCache: () => judgmentCache,
  resolveJudge: (deps: any) => {
    judge.resolved.push(deps);
    return {
      withCandidate: async (fn: (candidate: unknown, kind: string) => Promise<unknown>, options: { signal?: AbortSignal } = {}) => {
        const candidate = {
          judge: (request: JudgeCall["request"], callOptions: { signal?: AbortSignal } = {}) => {
            judge.calls.push({ request, signal: callOptions.signal, chainSignal: options.signal, deps });
            return judge.respond(request, callOptions.signal);
          },
        };
        return fn(candidate, judge.kind);
      },
    };
  },
}));

/** One call the extension made to pi-ai's completeSimple. */
export interface TinyCall {
  model: unknown;
  context: { systemPrompt?: string[]; messages: { role: string; content: unknown }[] };
  options: { apiKey?: string; signal?: AbortSignal };
}

/** The stand-in for pi-ai's completeSimple. `reply` answers each call; tests set it and read `calls`. */
export const tiny: { reply: (call: TinyCall) => Promise<string>; calls: TinyCall[] } = {
  reply: async () => { throw new Error("No fake @tiny reply"); },
  calls: [],
};

/** Resets the stand-in to answer every call with `text`, or with what `reply` returns. */
export function tinyReplies(reply: string | ((call: TinyCall) => Promise<string>)): void {
  tiny.calls = [];
  tiny.reply = typeof reply === "string" ? async () => reply : reply;
}

mock.module("@oh-my-pi/pi-ai", () => ({
  completeSimple: async (model: unknown, context: TinyCall["context"], options: TinyCall["options"] = {}) => {
    const call = { model, context, options };
    tiny.calls.push(call);
    const text = await tiny.reply(call);
    return { role: "assistant", api: "fake", provider: "fake", model: "tiny", usage: { input: 1, output: 1 }, stopReason: "stop", content: [{ type: "text", text }] };
  },
}));
