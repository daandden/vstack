import { expect, test } from "bun:test";
import { contribution, flowPageFixture } from "./support/flow-page-fixture.ts";

const { run, openFlow, show } = flowPageFixture();
const assessment = { alternative: "one", criterion: "cost", finding: "No extra machines.", score: 0 };
const plans = {
  kind: "result", shape: "comparison", label: "Plans", title: "Two plans", max_score: 5,
  alternatives: [{ ref: "one", name: "One" }, { ref: "two", name: "Two" }], criteria: [{ ref: "cost", name: "Cost" }],
  assessments: [assessment], verdict: { outcome: "inconclusive", reason: "Only one trial." },
};

test("a comparison can report zero, gaps, a method and limits without changing an open verdict", () => {
  const { flow } = openFlow();
  const stdin = contribution({ ...plans, method: "Local check.", limits: "One machine." }, { ...plans, max_score: undefined, assessments: [{ ...assessment, score: undefined }] });
  expect(run(["validate"], { session: "s-1", stdin }).code).toBe(0);
  expect(show(flow).stages[0].results).toEqual([]);
  expect(run(["submit"], { session: "s-1", stdin }).code).toBe(0);
  const [scored, old] = show(flow).stages[0].results;
  expect(scored.comparison).toMatchObject({ max_score: 5, method: "Local check.", limits: "One machine.", verdict: { outcome: "inconclusive" } });
  expect(scored.comparison.cells[0].score).toBe(0);
  expect(scored.comparison.cells[1].assessed).toBe(false);
  expect(old.comparison.cells[0].assessed).toBe(true);
  expect(old.comparison).not.toHaveProperty("max_score");
  expect(old.comparison).not.toHaveProperty("method");
  expect(old.comparison).not.toHaveProperty("limits");
});

test("scores require a shared positive maximum, an in-range number and a reason before any Result is written", () => {
  const { flow } = openFlow();
  const before = show(flow);
  for (const invalid of [
    { max_score: undefined }, { max_score: 0 }, { method: " " }, { limits: "" },
    ...[{ score: -1 }, { score: 6 }, { score: "2" }, { finding: undefined }].map(change => ({ assessments: [{ ...assessment, ...change }] })),
  ]) {
    const stdin = contribution(plans, { ...plans, ...invalid });
    const checked = run(["validate"], { session: "s-1", stdin });
    expect(checked.code).toBe(1);
    expect(checked.json.diagnostics[0].path).toStartWith("$.items[1]");
    const refused = run(["submit"], { session: "s-1", stdin });
    expect(refused.code).toBe(1);
    expect(refused.json).toEqual(checked.json);
    expect(show(flow)).toEqual(before);
  }
});
