// The scripted stub model behind drive.ts and tern-omp.ts: an OpenAI chat-completions server on a free 127.0.0.1 port,
// registered as stub/stub-model in <home>/.omp/agent/models.yml.
//
// Each request it gets is one line of the request log. It answers with the next reply, and with
// {"text": "stub: no reply left"} after the last one. Omp's own tool-less helper requests spend no reply.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Reply = { text: string } | { tool: string; args?: unknown };
/**
 * Replies for a drive with subagents that run at the same time. A request whose messages contain an agent's `match` gets
 * that agent's next reply, and any other request gets the next one of `main`. `<<name>>` in a reply is the last match of
 * the `capture` pattern's first group in the messages of its request, for a value that exists only during the drive.
 */
export type Script = { main: Reply[]; agents: { match: string; replies: Reply[] }[]; capture?: Record<string, string> };

const chunk = (delta: object, finish: string | null) =>
  `data: ${JSON.stringify({ id: "stub", object: "chat.completion.chunk", created: 0, model: "stub-model", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;

function helperReply(body: any): Reply | undefined {
  if (body?.tools !== undefined && !(Array.isArray(body.tools) && body.tools.length === 0)) return undefined;
  const lastUser = Array.isArray(body?.messages) ? body.messages.findLast((message: any) => message.role === "user") : undefined;
  const asked = typeof lastUser?.content === "string" ? lastUser.content : "";
  if (asked.startsWith("Compress into one routing hint")) return { text: "Use this tool when its description matches the task." };
  if (body?.messages?.length === 1 && asked.trim() === "What is 17 times 23? Answer with only the number.") return { text: "391" };
  const system = body?.messages?.[0];
  if (system?.role === "system" && typeof system.content === "string" &&
    system.content.startsWith("You find the ticket or spec id that a build run works on.")) return { text: "NONE" };
}

export function serveStubModel(home: string, requestLog: string, script: readonly Reply[] | Script, onTools?: (names: string[]) => void) {
  const { main, agents, capture = {} }: Script = "main" in script ? script : { main: [...script], agents: [] };
  let next = 0;
  /** How many replies each agent took. An agent without any never started. */
  const taken = agents.map(() => 0);
  const saidBy = (body: any): string => (body?.messages ?? []).map((message: any) => [
    typeof message.content === "string" ? message.content : (message.content ?? []).map((part: any) => part.text ?? "").join("\n"),
  ]).join("\n");
  /** The main agent's own task call also names every package, so only what a subagent was told first counts. */
  const agentOf = (body: any) => {
    const first = saidBy({ messages: (body?.messages ?? []).filter((message: any) => message.role === "user").slice(0, 1) });
    return agents.findIndex(({ match }) => first.includes(match));
  };
  const filled = (reply: Reply, body: any): Reply => {
    const said = saidBy(body);
    return JSON.parse(JSON.stringify(reply).replace(/<<(\w+)>>/g, (whole, name: string) => [...said.matchAll(new RegExp(capture[name] ?? "$^", "g"))].at(-1)?.[1] ?? whole));
  };
  const scripted = (body: any): Reply | undefined => {
    const agent = agentOf(body);
    const reply = agent < 0 ? main[next++] : agents[agent]!.replies[taken[agent]!++];
    return reply && filled(reply, body);
  };
  let calls = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const text = req.method === "POST" ? await req.text() : "";
      let body: any = text;
      try { body = text ? JSON.parse(text) : null; } catch {}
      appendFileSync(requestLog, JSON.stringify({ method: req.method, path: url.pathname, body }) + "\n");
      if (req.method !== "POST" || !url.pathname.endsWith("/chat/completions")) return new Response("not found", { status: 404 });
      if (Array.isArray(body?.tools)) onTools?.(body.tools.map((tool: { function?: { name?: string } }) => tool.function?.name ?? ""));
      const reply = helperReply(body) ?? scripted(body) ?? { text: "stub: no reply left" };
      const message = "tool" in reply
        ? { role: "assistant", content: null, tool_calls: [{ index: 0, id: `call_${++calls}`, type: "function", function: { name: reply.tool, arguments: JSON.stringify(reply.args ?? {}) } }] }
        : { role: "assistant", content: reply.text };
      const finish = "tool" in reply ? "tool_calls" : "stop";
      const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
      if (!body?.stream) {
        return Response.json({ id: "stub", object: "chat.completion", created: 0, model: "stub-model", choices: [{ index: 0, message, finish_reason: finish }], usage });
      }
      const sse = chunk(message, null) + chunk({}, finish)
        + `data: ${JSON.stringify({ id: "stub", object: "chat.completion.chunk", created: 0, model: "stub-model", choices: [], usage })}\n\n`
        + "data: [DONE]\n\n";
      return new Response(sse, { headers: { "Content-Type": "text/event-stream" } });
    },
  });
  mkdirSync(join(home, ".omp", "agent"), { recursive: true });
  writeFileSync(join(home, ".omp", "agent", "models.yml"), `providers:
  stub:
    baseUrl: http://127.0.0.1:${server.port}/v1
    apiKey: stub-dummy-key
    api: openai-completions
    models:
      - id: stub-model
        name: Stub Model
        input: [text]
        contextWindow: 200000
        maxTokens: 8192
`);
  return { port: server.port, served: () => next, agents: () => taken.filter(Boolean).length, stop: () => { server.stop(true); } };
}
