import { expect, test } from "bun:test";
import { contribution, flowPageFixture, picked, question, round } from "./support/flow-page-fixture.ts";

const f = flowPageFixture();
const session = "s-1";
const ticket = { id: "4", title: "Reader", url: "reader.md", state: "claimed", blockers: [] };
const shipped = { kind: "end-state", requested: "shipped", reached: "shipped", evidence: ["PR #9 is merged."] };

test("planned steps, later ideas, a waiting ticket and the shipped outcome survive later updates", () => {
  const { flow } = f.openFlow(session, "implement-spec");
  expect(f.show(flow)).not.toHaveProperty("plan");
  const { refs } = f.submit(session, { kind: "plan", next: ["Code review", "Ship"], later: ["Move old notes"] },
    { kind: "wayfinder", tickets: [{ ...ticket, waits_for: "keys" }] }, round(question("keys"))).json;
  expect(f.show(flow).plan).toMatchObject({ next: ["Code review", "Ship"], later: ["Move old notes"] });
  expect(f.show(flow).wayfinder.tickets).toEqual([{ ...ticket, waits_for: refs.keys }]);
  expect(f.submit(session, picked(refs.keys, "A"), { kind: "plan", next: [] }).code).toBe(0);
  expect(f.show(flow).plan).toMatchObject({ next: [], later: ["Move old notes"] });
  expect(f.submit(session, { ...shipped, have_now: ["Search finds old notes."] }).code).toBe(0);
  expect(f.show(flow).progress.end_state).toMatchObject({ reached: "shipped", have_now: ["Search finds old notes."] });
});

test("both commands refuse a shipped End state without its outcome and other incomplete facts, and write nothing", () => {
  f.openFlow(session, "implement-spec");
  const before = f.observed();
  for (const [path, item] of [
    ["have_now", shipped],
    ["have_now", { ...shipped, have_now: [] }],
    ["have_now[0]", { ...shipped, have_now: [" "] }],
    ["have_now", { ...shipped, reached: "open-pr", have_now: ["Search works."] }],
    ["", { kind: "plan" }],
    ["next[0]", { kind: "plan", next: [" "] }],
    ["tickets[0].waits_for", { kind: "wayfinder", tickets: [{ ...ticket, waits_for: "question-9" }] }],
  ] as const) {
    const stdin = contribution({ kind: "task", title: "Build" }, item);
    const checked = f.run(["validate"], { session, stdin });
    expect(checked.code, path).toBe(1);
    expect(checked.json.diagnostics.map((d: { path: string }) => d.path)).toContain(`$.items[1]${path && `.${path}`}`);
    expect(f.run(["submit"], { session, stdin })).toMatchObject({ code: 1, json: checked.json });
  }
  expect(f.observed()).toEqual(before);
});
