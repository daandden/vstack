import { expect, test } from "bun:test";
import { contribution, flowPageFixture } from "./support/flow-page-fixture.ts";

const { run, openFlow, observed, show } = flowPageFixture();
const first = { q: 5, title: "Where are the steps?", answer: "In the skills", detail: "The spec keeps the design." };
const second = { q: 8, title: "What name?", answer: "open-pencil", detail: "Use the same name everywhere." };
const publish = (command: string, ...rows: object[]) => run([command], {
  session: "demo", stdin: contribution({ kind: "result", shape: "prototype", title: "Try the rows", rows }),
});

test("a row demo keeps the supplied examples in order and refuses incomplete or ambiguous rows atomically", () => {
  const { flow } = openFlow("demo", "prototype");
  const before = observed();
  for (const command of ["validate", "submit"]) {
    for (const missing of Object.keys(second)) {
      const invalid = { ...second, [missing]: undefined };
      const rejected = publish(command, first, invalid);
      expect(rejected.code).toBe(1);
      expect(rejected.json.diagnostics[0].path).toBe(`$.items[0].rows[1].${missing}`);
    }
    expect(publish(command, first, { ...second, q: 5 }).code).toBe(1);
    expect(observed()).toEqual(before);
    expect(publish(command, second, first).code).toBe(0);
  }
  expect(show(flow).stages[0].results[0].rows).toEqual([second, first]);
});
