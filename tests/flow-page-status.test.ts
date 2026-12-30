import { expect, test } from "bun:test";
import { card, cards, contribution, finish, flowPageFixture, question, round } from "./support/flow-page-fixture.ts";
import { editStoredFlow } from "./support/flow-store.ts";

const f = flowPageFixture();
const session = "writer";
const start = ["open", "--title", "Search", "--skill", "implement"];
const goal = ["--goal", "Find tickets by title."];
const status = ["--status", "Indexing tickets."];
const open = (...args: string[]) => f.run([...start, ...args], { session });

test("a new Flow needs its own goal and every new Stage needs a sentence before it can bind", () => {
  for (const args of [status, goal, [...status, "--goal", " "], [...goal, "--status", " "]]) {
    expect(open(...args).code).not.toBe(0);
    expect(f.run(["bound"], { session }).json.binding).toBeNull();
  }
  const { flow } = open(...goal, ...status).json;
  const first = f.show(flow);
  expect(first.flow.goal).toBe(goal[1]);
  expect(first.stages[0].status).toEqual({ sentence: status[1] });
  const stage = ["--flow", flow, "--skill", "code-review"];
  expect(f.run(["open", ...stage], { session }).code).not.toBe(0);
  expect(f.show(flow)).toEqual(first);
  expect(f.submit(session, finish()).code).toBe(0);
  expect(f.run(["close", "--flow", flow]).code).toBe(0);
  const closed = f.show(flow);
  expect(f.run(["reopen", "--for", "a repair", ...stage], { session }).code).not.toBe(0);
  expect(f.show(flow)).toEqual(closed);
  expect(f.run(["reopen", "--for", "a repair", ...stage, ...status, "--verdict", "Do not merge yet."], { session }).code).toBe(0);
  expect(f.show(flow).stages[1].status).toEqual({ sentence: status[1], verdict: "Do not merge yet." });
});

test("an older Flow accepts its missing goal without changing entries and requires a status for a Result only without an open question", () => {
  const { flow } = open(...goal, ...status).json;
  expect(f.submit(session, cards("before", card("slow"))).code).toBe(0);
  editStoredFlow(f.home, flow, s => { delete s.flow.goal; delete s.stages[0]!.status; });
  const old = f.show(flow);
  expect(old.flow.goal).toBeUndefined();
  expect(old.stages[0].status).toBeUndefined();
  const result = cards("after", card("fast"));
  for (const command of ["validate", "submit"]) {
    const refusal = f.run([command], { session, stdin: contribution({ kind: "goal", text: goal[1] }, result) });
    expect(refusal.code).not.toBe(0);
    expect(refusal.stderr).toContain("status");
    expect(f.show(flow)).toEqual(old);
  }
  expect(f.submit(session, { kind: "goal", text: goal[1] }).code).toBe(0);
  expect(f.show(flow).flow.goal).toBe(goal[1]);
  expect(f.show(flow).stages).toEqual(old.stages);
  expect(f.show(flow).reading).toEqual(old.reading);
  expect(f.submit(session, result, round(question("index"))).code).toBe(0);
  expect(f.show(flow).stages[0].status).toBeUndefined();
  const update = { kind: "status", sentence: "Index complete.", verdict: "Wait for checks." };
  const questionId = f.show(flow).next[0];
  const answer = { kind: "answer", question: questionId, response: { status: "answered", picks: ["A"] } };
  const final = cards("final", card("ready"));
  expect(f.submit(session, final, answer).code).not.toBe(0);
  expect(f.show(flow).next).toEqual([questionId]);
  expect(f.submit(session, final, answer, update).code).toBe(0);
  expect(f.show(flow).stages[0].status).toEqual({ sentence: update.sentence, verdict: update.verdict });
});
