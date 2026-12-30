import { expect, test } from "bun:test";
import { card, change, contribution, flowPageFixture } from "./support/flow-page-fixture.ts";
import { editStoredFlow } from "./support/flow-store.ts";

const f = flowPageFixture();
const session = "reviewer";
const finding = { ...card("save"), axis: "standards", location: "save.ts" };
const review = (entry: object, extra: object = {}) => ({
  kind: "result", ref: "review", shape: "review", title: "Saving can lose work", entries: [entry],
  axes: [{ axis: "standards", status: "findings" }, { axis: "spec", status: "clean", reason: "Covered." }, { axis: "blast-radius", status: "skipped", reason: "No callers." }], ...extra,
});
function refused(item: object, field: string) {
  const before = f.observed();
  for (const command of ["validate", "submit"]) {
    const result = f.run([command], { session, stdin: contribution({ kind: "status", sentence: "Do not publish this." }, item) });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(field);
    expect(f.observed()).toEqual(before);
  }
}

test("a repair can advance independently of a proof, without replacing the finding or accepting a stale edit", () => {
  const { flow } = f.openFlow(session, "code-review");
  refused(review(finding), "repair");
  const diff = "@@ -2 +2 @@\n-save()\n+await save()";
  const entry = { ...finding, repair: "being-fixed", diff };
  const proofs = { title: "Save test", entries: [{ tested: "Close the window", outcome: "failed", failure: "The file could be empty." }] };
  refused(review({ ...entry, diff: "@@ -2 +2 @@\n-save()" }), "diff");
  refused(review(entry, { proofs: { ...proofs, entries: [{ ...proofs.entries[0], failure: undefined }] } }), "failure");
  const saved = f.submit(session, review(entry, { proofs }));
  expect(saved.code).toBe(0);
  const update = { kind: "revise", result: saved.json.refs["review/save"], change: change(), base: saved.json.revision, set: { repair: "fixed" } };
  refused({ ...update, set: { repair: "passed" } }, "repair");
  expect(f.submit(session, update).code).toBe(0);
  const result = f.show(flow).stages[0].results[0];
  expect(result.entries[0]).toMatchObject({ repair: "fixed", action: finding.action, diff });
  expect(result.proofs).toEqual(proofs);
  refused(update, "conflict");
});

test("a suggestion needs no repair state until it blocks, and old findings stay readable without one", () => {
  const { flow } = f.openFlow(session, "code-review");
  const saved = f.submit(session, review({ ...finding, blocking: false }));
  expect(saved.code).toBe(0);
  const result = f.show(flow).stages[0].results[0];
  expect(result.proofs).toBeUndefined();
  expect(result.entries[0].diff).toBeUndefined();
  expect(result.entries[0].repair).toBeUndefined();
  refused({ kind: "revise", result: saved.json.refs["review/save"], change: change(), base: saved.json.revision, set: { blocking: true } }, "repair");
  refused({ kind: "revise", result: saved.json.refs.review, change: change(), add: [{ ...finding, ref: "other" }] }, "repair");
  editStoredFlow(f.home, flow, s => { s.results[0].entries[0].blocking = true; });
  expect(f.show(flow).stages[0].results[0].entries[0].repair).toBeUndefined();
  expect(f.submit(session, { kind: "revise", result: saved.json.refs["review/save"], change: change(), base: saved.json.revision, set: { repair: "not-started" } }).code).toBe(0);
});

test("an excerpt marks exactly one source line, never a missing trailing line or a diff", () => {
  const { flow } = f.openFlow(session);
  const excerpt = (extra: object) => ({ kind: "result", shape: "code", title: "The failed save", entries: [{ file: "save.ts", code: "start()\nsave()\n", line: 11, ...extra }] });
  for (const mark of [10, 13, 11.5, [11, 12]]) refused(excerpt({ mark }), "mark");
  refused(excerpt({ mark: 11, line: undefined, code: undefined, diff: "@@ -11 +11 @@\n-save()\n+await save()" }), "mark");
  refused({ ...excerpt({}), label: " " }, "label");
  expect(f.submit(session, { ...excerpt({ mark: 12 }), label: "Cause" }, excerpt({})).code).toBe(0);
  const [marked, plain] = f.show(flow).stages[0].results;
  expect(marked.entries[0].mark).toBe(12);
  expect(marked.label).toBe("Cause");
  expect(plain.label).toBeUndefined();
  expect(plain.entries[0].mark).toBeUndefined();
});
