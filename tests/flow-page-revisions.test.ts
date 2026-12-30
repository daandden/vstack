import { expect, test } from "bun:test";
import { card, cards, change, contribution, flowPageFixture } from "./support/flow-page-fixture.ts";

const f = flowPageFixture();
const session = "writer";
const spec = (extra: object = {}) => ({
  kind: "result", ref: "spec", shape: "document", title: "Save a design", label: "Spec",
  sections: [{ heading: "Steps", blocks: [{ prose: "Save the file." }] }], ...extra,
});
function refused(item: object, path: string) {
  const before = f.observed();
  for (const command of ["validate", "submit"]) {
    const result = f.run([command], { session, stdin: contribution(item) });
    expect(result.code, JSON.stringify(item)).toBe(1);
    expect(result.json, result.stderr).toBeDefined();
    expect(result.json.diagnostics.map((d: { path: string }) => d.path)).toContain(`$.items[0].${path}`);
  }
  expect(f.observed()).toEqual(before);
}
function accepted(item: object) {
  const result = f.submit(session, item);
  expect(result.stderr).toBe("");
  return result.json;
}

test("every revision says what changed and why, and each version keeps its own answer", () => {
  const { flow } = f.openFlow(session);
  const saved = f.submit(session, spec(), cards("findings", card("save"))).json;
  const { spec: id, findings } = saved.refs;
  const entry = saved.refs["findings/save"];
  const edits = [
    spec({ revises: id }),
    { kind: "revise", result: id, base: saved.revision, set: { title: "Keep a design" } },
    { kind: "revise", result: entry, base: saved.revision, set: { impact: "Nobody can save." } },
    { kind: "revise", result: findings, add: [card("load")] },
  ];
  for (const edit of edits) {
    refused(edit, "change");
    refused({ ...edit, change: { why: "It was unclear." } }, "change");
    refused({ ...edit, change: change({ added: "a step" }) }, "change");
    refused({ ...edit, change: { what: "the wording" } }, "change.why");
    refused({ ...edit, change: change({ why: " " }) }, "change.why");
    refused({ ...edit, change: change({ diff: "@@ -1 +1 @@\n-a\n+b" }) }, "change");
    refused({ ...edit, change: change({ location: "step 1", diff: "not a diff" }) }, "change.diff");
  }
  refused(spec({ change: change() }), "change");

  const diff = "@@ -1 +1 @@\n-Save the file.\n+Do not save again.";
  const facts = { added: "a check after the upload.", why: "a file can have the wrong content.", title: "Uploads are checked", location: "step 1", diff };
  const second = accepted(spec({ revises: id, change: facts }));
  accepted({ kind: "revise", result: id, base: second.revision, set: { title: "Keep a design" }, change: change() });
  for (const edit of edits.slice(2)) accepted({ ...edit, change: change() });
  const [document, list] = f.show(flow).stages[0].results;
  expect(document.changes).toEqual([change()]);
  expect(document.history.map((version: { changes?: object[] }) => version.changes)).toEqual([undefined, [facts]]);
  expect(document.label).toBe("Spec");
  expect(list.changes).toEqual([change()]);
  expect(list.history).toHaveLength(2);
});

test("a finding's new repair state is what changed, so it needs only the reason", () => {
  const { flow } = f.openFlow(session, "code-review");
  const saved = f.submit(session, {
    kind: "result", ref: "review", shape: "review", title: "Saving can lose work",
    axes: [{ axis: "standards", status: "findings" }, { axis: "spec", status: "clean", reason: "Covered." }, { axis: "blast-radius", status: "skipped", reason: "No callers." }],
    entries: [{ ...card("save"), axis: "standards", location: "save.ts", repair: "being-fixed" }],
  }).json;
  const update = { kind: "revise", result: saved.refs["review/save"], base: saved.revision, set: { repair: "fixed" } };
  refused(update, "change");
  refused({ ...update, change: {} }, "change.why");
  refused({ ...update, set: { repair: "fixed", action: "Wait for the save." }, change: { why: "The test passes." } }, "change");
  accepted({ ...update, change: { why: "The test passes." } });
  expect(f.show(flow).stages[0].results[0].changes).toEqual([{ why: "The test passes.", repair: { entry: "e1", state: "fixed" } }]);
});

test("a Document holds a table with one cell for each column, and its cells can cite", () => {
  const { flow } = f.openFlow(session);
  const table = { columns: ["Idea", "Why not"], rows: [{ cells: ["rclone", "It cannot save there [@try]."] }, { cells: ["Pictures", ""] }] };
  const document = (value: object) => spec({ sections: [{ heading: "Rejected", blocks: [{ table: value }] }], citations: [{ ref: "try", source: "Local run" }] });
  const block = "sections[0].blocks[0].table";
  refused(document({ ...table, rows: [{ cells: ["rclone"] }] }), `${block}.rows[0].cells`);
  refused(document({ ...table, rows: [] }), `${block}.rows`);
  refused(document({ rows: table.rows }), `${block}.columns`);
  refused(document({ ...table, rows: [{ cells: ["rclone", "See [@other]."] }] }), `${block}.rows[0]`);
  accepted(document(table));
  const [result] = f.show(flow).stages[0].results;
  expect(result.document.citations[0].cited_in).toEqual([`${result.id}-s1`]);
});
