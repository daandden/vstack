import { expect, test } from "bun:test";
import { contribution, flowPageFixture, question, round } from "./support/flow-page-fixture.ts";

const fixture = flowPageFixture();

test("a question table meets a comparison need only with one cell per column and never leaks into another question", () => {
  const { flow } = fixture.openFlow();
  const before = fixture.show(flow);
  const table = { columns: ["Workload", "Tokens saved"], rows: [{ cells: ["Hard diagrams", "under 1%"] }] };
  const needs = [{ kind: "comparison-table", need: "Compare measured savings." }];
  const publish = (command: string, extra: Record<string, unknown>) => fixture.run([command], {
    session: "s-1", stdin: contribution(round(question("drawing", extra), question("colour"))),
  });
  for (const extra of [
    { needs }, { table }, { needs, table: { columns: table.columns } },
    { needs, table: { ...table, rows: [{ cells: ["Hard diagrams"] }] } },
    { needs, table: { ...table, rows: [{ cells: ["Hard diagrams", "1%", "2%"] }] } },
  ]) {
    const checked = publish("validate", extra);
    expect(checked.code).toBe(1);
    expect(publish("submit", extra)).toMatchObject({ code: 1, json: checked.json });
  }
  expect(fixture.show(flow)).toEqual(before);
  for (const command of ["validate", "submit"]) {
    const checked = publish(command, { needs, table });
    expect(checked.code, checked.stderr).toBe(0);
  }
  const [drawing, colour] = fixture.show(flow).stages[0].questions;
  expect(drawing.table).toEqual(table);
  expect(colour.table).toBeUndefined();
});

test("only a before-and-after pair names the problematic side", () => {
  const { flow } = fixture.openFlow();
  const before = fixture.show(flow);
  const publish = (command: string, kind: string, problem?: string) => fixture.run([command], {
    session: "s-1", stdin: contribution(round(question("result", {
      needs: [{ kind, need: "See where the output broke." }],
      figures: [{ kind, text: "Original", problem }, { kind, text: "Changed" }],
    }))),
  });
  for (const [kind, problem] of [["source-excerpt", "after"], ["before-after", "either"]] as const) {
    expect(publish("validate", kind, problem).code).toBe(1);
    expect(publish("submit", kind, problem).code).toBe(1);
  }
  expect(fixture.show(flow)).toEqual(before);
  for (const problem of ["before", "after", undefined]) {
    expect(publish("validate", "before-after", problem).code).toBe(0);
    expect(publish("submit", "before-after", problem).code).toBe(0);
  }
  expect(fixture.show(flow).stages[0].questions.map((q: any) => q.figures[0].problem)).toEqual(["before", "after", undefined]);
});