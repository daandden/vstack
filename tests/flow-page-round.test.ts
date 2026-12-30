import { expect, test } from "bun:test";
import { answer, contribution, flowPageFixture, picked, question, round } from "./support/flow-page-fixture.ts";

const { openFlow, run, show, submit } = flowPageFixture();
const session = "s-1";
const owner = question("owner", { short_name: "release owner" });
const window = question("window", { short_name: "rollout time", multi: true });

test("only a round of several questions requires a short name on each question", () => {
  const { flow } = openFlow();
  const before = show(flow);
  const unnamed = question("scope", { short_name: undefined });
  for (const short_name of [undefined, "  "]) {
    const stdin = contribution(round(owner, { ...unnamed, short_name }));
    const refused = run(["validate"], { session, stdin });
    expect(refused.code).toBe(1);
    expect(refused.json.diagnostics[0].path).toBe("$.items[0].questions[1].short_name");
    expect(run(["submit"], { session, stdin })).toMatchObject({ code: 1, json: refused.json });
    expect(show(flow)).toEqual(before);
  }
  expect(submit(session, round(unnamed)).code).toBe(0);
  expect(show(flow).stages[0].questions[0]).not.toHaveProperty("short_name");
  expect(submit(session, round(owner, window)).code).toBe(0);
  expect(show(flow).stages[0].questions.slice(1)).toMatchObject([{ short_name: "release owner" }, { short_name: "rollout time" }]);
});

test("a partial send returns only unanswered controls in the original round and the picker guard accepts them", () => {
  const { flow } = openFlow();
  const { refs, ask } = submit(session, round(owner, window, question("scope"))).json;
  const before = show(flow).stages[0];
  const items = [answer(refs.window, { status: "empty" }), picked(refs.owner, "B")];
  const partial = submit(session, ...items).json;
  expect(partial.ask?.questions).toEqual(ask.questions.slice(1));
  expect(partial.ask.html).not.toContain(refs.owner);
  expect(partial.ask.html).toContain(`type="checkbox" name="${refs.window}"`);
  expect(submit(session, ...items).json).toMatchObject({ repeated: true, revision: partial.revision, ask: partial.ask });
  const after = show(flow).stages[0];
  expect(after.rounds).toEqual(before.rounds);
  expect(after.questions[0]).toMatchObject({ open: false, answer: { picks: ["B. Second"] } });
  expect(after.questions.slice(1)).toEqual(before.questions.slice(1));
  expect(run(["ask-status", refs.window, refs.scope], { session }).json.refusals).toEqual([]);
  expect(run(["ask-status", refs.owner], { session }).json.refusals[0]).toContain("already has a recorded answer");
  expect(submit(session, picked(refs.scope, "B")).json.ask.questions).toEqual([ask.questions[1]]);
  expect(submit(session, picked(refs.window, "A", "B")).json).not.toHaveProperty("ask");
});

test("a new round beside a partial send is refused, because its form would hide the questions left blank", () => {
  const { flow } = openFlow();
  const { refs } = submit(session, round(owner, window)).json;
  const before = show(flow);
  const items = [picked(refs.owner, "B"), round(question("scope"))];
  const checked = run(["validate"], { session, stdin: contribution(...items) });
  expect(checked.json.diagnostics).toMatchObject([{ path: "$.items[1]", message: expect.stringContaining("Q2") }]);
  expect(submit(session, ...items)).toMatchObject({ code: 1, json: checked.json });
  expect(show(flow)).toEqual(before);
  expect(submit(session, items[0]!).json.ask.questions.map((q: { id: string }) => q.id)).toEqual([refs.window]);
  expect(submit(session, picked(refs.window, "A"), items[1]!).code).toBe(0);
});

test("questions asked again keep the order of their new round, not of their numbers", () => {
  const { flow } = openFlow();
  const { refs } = submit(session, round(owner, window)).json;
  submit(session, answer(refs.owner, { status: "cancelled" }), answer(refs.window, { status: "cancelled" }));
  const retry = submit(session, round(question("window-2", { again: refs.window }), question("owner-2", { again: refs.owner }))).json;
  const asked = retry.ask.questions.map((q: { id: string }) => q.id);
  expect(asked).toEqual([retry.refs["window-2"], retry.refs["owner-2"]]);
  expect(show(flow).next).toEqual(asked);
});

test.each(["empty", "cancelled", "timed-out"])("a whole %s form records non-consent and needs a linked re-ask", status => {
  const { flow } = openFlow();
  const { refs } = submit(session, round(owner, window)).json;
  const reply = submit(session, answer(refs.owner, { status }), answer(refs.window, { status }));
  expect(reply.code).toBe(0);
  expect(reply.json).not.toHaveProperty("ask");
  const questions = show(flow).stages[0].questions;
  for (const q of questions) expect(q).toMatchObject({ open: true, answer: { state: "unresolved", response: { status } } });
  const retry = submit(session, round(question("retry-owner", { again: refs.owner }), question("retry-window", { again: refs.window })));
  expect(retry.json.ask.questions.map((q: { question: string }) => q.question)).toEqual(["Q1. Which retry-owner?", "Q2. Which retry-window?"]);
});
