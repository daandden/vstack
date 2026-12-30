import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { attachment, change, CODE, decide, finish, flowPageFixture, picked, question, questionOf, round, topic } from "./support/flow-page-fixture.ts";

const { run, openFlow, submit, show, observed, put, bytesOf } = flowPageFixture();

const DIFF = [
  "diff --git a/src/cart.ts b/src/cart.ts",
  "--- a/src/cart.ts",
  "+++ b/src/cart.ts",
  "@@ -10,4 +10,5 @@ export function check(cart) {",
  " if (cart.size > limit) {",
  "-\treturn refuse();",
  "+\treturn  refuse();  ",
  "+\tlog(cart);",
  " }",
  " ",
  "@@ -20 +21 @@",
  "-const limit = 3;",
  "+const limit = 5;",
  "\\ No newline at end of file",
].join("\n") + "\n";

const codeResult = (ref: string, ...entries: object[]) => ({ kind: "result", ref, shape: "code", title: "The change", entries });

test("a Code/diff Result keeps code and a diff at their source lines, with every space and line break", () => {
  openFlow("s-1");
  const r = submit(
    "s-1",
    codeResult(
      "change",
      { ref: "now", file: "src/cart.ts", line: 10, language: "ts", code: CODE },
      { ref: "fix", file: "src/cart.ts", revision: "abc1234", language: "ts", diff: DIFF },
      { ref: "sketch", file: "notes/sketch.txt", code: "a\n  b\n" },
    ),
  );
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  const { refs, flow } = r.json;
  const [now, fix, sketch] = ["change/now", "change/fix", "change/sketch"].map((k) => refs[k]);
  const entries = show(flow).stages[0].results[0].entries;
  expect(entries.map((e: any) => e.id)).toEqual([now, fix, sketch]);
  expect(entries[0].location).toEqual({ file: "src/cart.ts", lines: { first: 10, last: 12 } });
  expect(entries[1].location).toMatchObject({ file: "src/cart.ts", revision: "abc1234", hunks: [{ old: { start: 10, count: 4 }, new: { start: 10, count: 5 } }, { old: { start: 20, count: 1 }, new: { start: 21, count: 1 } }] });
  expect(entries[2].location).toEqual({ file: "notes/sketch.txt" });
  expect(entries.map((e: any) => e.code ?? e.diff)).toEqual([CODE, DIFF, "a\n  b\n"]);
  expect(entries[1].location.hunks.every((h: any) => typeof h.anchor === "string")).toBe(true);
});

test("submitted code is stored verbatim, markup included", () => {
  openFlow("s-1");
  const hostile = `</code></pre><script>alert(1)</script><img src=x onerror=alert(1)> "q" 'r' &amp; /* x */ // y\n`;
  const hostileDiff = `@@ -1 +1 @@\n-${hostile}+${hostile}`;
  const r = submit("s-1", codeResult("c", { ref: "a", file: "a.js", line: 1, language: "js", code: hostile }, { ref: "b", file: "a.js", language: "js", diff: hostileDiff }));
  expect(r.stderr).toBe("");
  const entries = show(r.json.flow).stages[0].results[0].entries;
  expect(entries.map((e: any) => e.code ?? e.diff)).toEqual([hostile, hostileDiff]);
});

const event = (ref: string, extra: object = {}) => ({ ref, title: `Event ${ref}`, outcome: "succeeded", ...extra });

const timeline = (ref: string, ...entries: object[]) => ({ kind: "result", ref, shape: "timeline", title: "The run", entries });

test("a Timeline can describe the recorded outcome, but not omit its state or its words", () => {
  const { flow } = openFlow();
  const outcome = { state: "succeeded", text: "failed, then repaired" };
  for (const value of [{ state: "failed" }, { text: "Fixed" }, { state: "perhaps", text: "Fixed" }, outcome]) {
    const stdin = { version: 1, items: [{ ...timeline("run", event("retry", { outcome: value })), label: "Build steps" }] };
    const checked = run(["validate"], { session: "s-1", stdin });
    expect(checked.code).toBe(value === outcome ? 0 : 1);
    expect(show(flow).stages[0].results).toEqual([]);
    const result = run(["submit"], { session: "s-1", stdin });
    expect(result.code).toBe(checked.code);
    if (value !== outcome) expect(show(flow).stages[0].results).toEqual([]);
  }
  expect(show(flow).stages[0].results[0].entries[0].outcome).toEqual(outcome);
});

test("a Timeline keeps its events in the given order, with times only where known, outcomes, and evidence", () => {
  openFlow("s-1");
  put("out/run.log", "1 failed\n");
  const events = [
    event("start", { time: "2026-10-28T10:05:00+07:00", outcome: "noted", detail: "Started the suite." }),
    event("red", { time: "2026-10-28T10:01:30+07:00", outcome: "failed", evidence: "tests/cart.test.ts:12", attachments: ["log"] }),
    event("later", { outcome: "unknown" }),
  ];
  const r = submit("s-1", attachment("log", "evidence", { path: "out/run.log" }), timeline("run", ...events), round(question("why", { results: ["run/red"] })));
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  const { refs, flow } = r.json;
  const ids = ["run/start", "run/red", "run/later"].map((k) => refs[k]);
  const snap = show(flow);
  const res = snap.stages[0].results[0];
  expect(res.shape).toBe("timeline");
  expect(res.entries.map((e: any) => [e.id, e.title, e.outcome, e.time])).toEqual([
    [ids[0], "Event start", "noted", "2026-10-28T10:05:00+07:00"],
    [ids[1], "Event red", "failed", "2026-10-28T10:01:30+07:00"],
    [ids[2], "Event later", "unknown", undefined],
  ]);
  expect(res.entries[1].evidence).toBe("tests/cart.test.ts:12");
  expect(res.attachments).toEqual([refs.log]);
  expect(snap.attachments[0].used_by).toEqual([res.id]);
  expect(res.entries[1].attachments).toEqual([refs.log]);
  expect(bytesOf(flow, refs.log).toString()).toBe("1 failed\n");
  expect(questionOf(snap, refs.why).results).toEqual([ids[1]]);
  expect(res.entries[1].questions).toEqual([refs.why]);
});

test("an object-valued append reports the add collection shape without changing an existing Result", () => {
  openFlow("s-1");
  const first = submit("s-1", timeline("run", event("build")));
  expect(first.code).toBe(0);
  const before = observed();
  const refused = submit("s-1", { kind: "revise", result: first.json.refs.run, change: change(), add: event("test") });
  expect(refused.code).toBe(1);
  expect(JSON.parse(refused.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
  expect(observed()).toEqual(before);
  expect(refused.stderr).toMatch(/add.*(?:array|list|collection)/i);
  expect(refused.stderr).not.toMatch(/earlier contribution|belongs to/i);
});

test.each([
  ["null", null],
  ["a string", "test"],
  ["a number", 42],
  ["a boolean", false],
  ["an empty array", []],
])("an append with %s is refused as an add collection error without saving a simultaneous edit", (_name, add) => {
  openFlow("s-1");
  const first = submit("s-1", timeline("run", event("build"))).json;
  const before = observed();
  const refused = submit("s-1", { kind: "revise", result: first.refs.run, change: change(), base: first.revision, set: { title: "Not saved" }, add });
  expect(refused.code).toBe(1);
  expect(JSON.parse(refused.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
  expect(refused.stderr).toMatch(/add.*(?:array|list|collection)/i);
  expect(observed()).toEqual(before);
});

test("valid appends preserve Result and entry identities, reciprocal links, evidence, and prior revisions", () => {
  openFlow("s-1");
  const first = submit("s-1", timeline("run", event("build")), round(question("build", { results: ["run/build"] })));
  expect(first.code).toBe(0);
  const { refs, flow, revision } = first.json;
  const original = show(flow).stages[0].results[0];
  put("out/test.log", "suite passed\n");
  const appended = submit("s-1",
    attachment("log", "evidence", { path: "out/test.log" }),
    { kind: "revise", result: refs.run, change: change(), add: [event("test", { attachments: ["log"] }), event("finish")] },
    round(question("test", { results: [`${refs.run}/test`] })),
  );
  expect(appended.code).toBe(0);
  expect(appended.stderr).toBe("");
  expect(appended.json.revision).toBeGreaterThan(revision);
  const snapshot = show(flow);
  const result = snapshot.stages[0].results[0];
  expect(snapshot.stages[0].results).toHaveLength(1);
  expect(result.id).toBe(refs.run);
  expect(result.entries[0]).toEqual(original.entries[0]);
  expect(result.entries.map((entry: any) => entry.title)).toEqual(["Event build", "Event test", "Event finish"]);
  const testId = appended.json.refs[`${refs.run}/test`];
  expect(result.entries[1].id).toBe(testId);
  expect(new Set(result.entries.map((entry: any) => entry.id)).size).toBe(3);
  expect(result.entries[1].changed).toBe(appended.json.revision);
  expect(questionOf(snapshot, refs.build).results).toEqual([refs["run/build"]]);
  expect(questionOf(snapshot, appended.json.refs.test).results).toEqual([testId]);
  expect(result.entries[1].questions).toEqual([appended.json.refs.test]);
  expect(result.entries[1].attachments).toEqual([appended.json.refs.log]);
  expect(snapshot.attachments[0].used_by).toEqual([refs.run]);
  expect(bytesOf(flow, appended.json.refs.log).toString()).toBe("suite passed\n");
  expect(result.history).toHaveLength(1);
  expect(result.history[0]).toMatchObject({ anchor: `${refs.run}-r${original.revision}`, revision: original.revision });
  expect(result.history[0].edit).toBeUndefined();
});

test.each([
  ["a non-object entry", null],
  ["an incomplete event", {}],
  ["an unknown outcome", event("test", { outcome: "invented" })],
])("an append containing %s keeps entry validation and refuses the whole contribution", (_name, entry) => {
  openFlow("s-1");
  const first = submit("s-1", timeline("run", event("build"))).json;
  const before = observed();
  const refused = submit("s-1", { kind: "revise", result: first.refs.run, change: change(), add: [event("valid"), entry] });
  expect(refused.code).toBe(1);
  expect(JSON.parse(refused.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
  expect(refused.stderr).toMatch(/add 2/);
  expect(observed()).toEqual(before);
});

test("an entry array cannot bypass Result ownership or append to a Result in the same contribution", () => {
  const opened = openFlow("s-1");
  const first = submit("s-1", timeline("run", event("build"))).json;
  expect(run(["open", "--status", "Reviewing the change.", "--flow", opened.flow, "--skill", "implement"], { session: "s-2" }).code).toBe(0);
  const before = observed();
  const foreign = submit("s-2", { kind: "revise", result: first.refs.run, change: change(), add: [event("test")] });
  expect(foreign.code).toBe(1);
  expect(foreign.stderr).toMatch(/belongs to Stage|bound Stage/);
  expect(observed()).toEqual(before);
  const fresh = submit("s-1", timeline("new", event("start")), { kind: "revise", result: "new", change: change(), add: [event("end")] });
  expect(fresh.code).toBe(1);
  expect(fresh.stderr).toMatch(/earlier contribution/);
  expect(observed()).toEqual(before);
});

test("a Timeline grows by focused revisions: add appends later events, and set records a known outcome against its base", () => {
  openFlow("s-1");
  const first = submit("s-1", timeline("run", event("build", { outcome: "unknown" }))).json;
  const id = first.refs.run;
  const added = submit("s-1", { kind: "revise", result: id, change: change(), add: [event("test", { time: "2026-10-28T11:00:00Z", outcome: "failed" }), event("retry", { outcome: "succeeded" })] });
  expect(added.stderr).toBe("");
  const set = submit("s-1", { kind: "revise", result: `${id}/e1`, change: change(), base: first.revision, set: { outcome: "succeeded", time: "2026-10-28T10:59:00Z" } });
  expect(set.stderr).toBe("");
  const before = observed();
  const stale = submit("s-1", { kind: "revise", result: `${id}/e1`, change: change(), base: first.revision, set: { outcome: "failed" } });
  expect(stale.code).toBe(1);
  expect(stale.stderr).toContain("conflict");
  expect(observed()).toEqual(before);
  const entries = show(first.flow).stages[0].results[0].entries;
  expect(entries.map((e: any) => [e.title, e.outcome, e.time])).toEqual([
    ["Event build", "succeeded", "2026-10-28T10:59:00Z"],
    ["Event test", "failed", "2026-10-28T11:00:00Z"],
    ["Event retry", "succeeded", undefined],
  ]);
});

test.each([
  ["a diff hunk that ends before the lines it counts", { diff: "@@ -1,3 +1,3 @@\n a\n-b\n+c\n" }, "hunk 1"],
  ["a diff hunk with more lines than it counts", { diff: "@@ -1 +1 @@\n-a\n+b\n c\n" }, "hunk 1"],
  ["two files in one entry", { diff: `${DIFF}diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n` }, "one file"],
  ["text that is not a diff", { diff: "just words\n" }, "unified diff"],
  ["both code and a diff", { code: "a\n", diff: "@@ -1 +1 @@\n-a\n+b\n" }, "code or diff"],
  ["a start line that is not a positive whole number", { code: "a\n", line: 0 }, "line"],
  ["a file with a line break", { file: "a.ts\nb.ts", code: "a\n" }, "file"],
])("a Code/diff entry with %s is refused precisely with no partial write", (_, extra, names) => {
  openFlow("s-1");
  const before = observed();
  const r = submit("s-1", codeResult("c", { file: "src/a.ts", ...extra }));
  expect(r.code).toBe(1);
  expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
  expect(r.stderr).toContain("entry 1");
  expect(r.stderr).toContain(names);
  expect(observed()).toEqual(before);
});

test.each([
  ["a time that is not a date", { time: "yesterday" }, "time must"],
  ["an impossible date", { time: "2026-02-30T10:00:00Z" }, "time must"],
  ["an impossible offset", { time: "2026-10-28T10:00:00+30:90" }, "time must"],
  ["an unknown outcome", { outcome: "mostly" }, "outcome"],
  ["evidence that names no attachment", { attachments: ["attachment-9"] }, "attachment-9"],
])("a Timeline event with %s is refused precisely with no partial write", (_, extra, names) => {
  openFlow("s-1");
  const before = observed();
  const r = submit("s-1", timeline("t", event("e", extra)));
  expect(r.code).toBe(1);
  expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
  expect(r.stderr).toContain(names);
  expect(observed()).toEqual(before);
});

function busyFlow() {
  const grill = openFlow("s-1", "grill-me");
  const flow = grill.flow;
  const g = submit("s-1", round(question("old"), question("answered"), question("stale"))).json.refs;
  submit("s-1", picked(g.answered, "A"));
  const g2 = submit("s-1", round(question("stale-again", { again: g.stale }))).json.refs;
  const done = run(["open", "--status", "Reviewing the change.", "--flow", flow, "--skill", "grill-me"], { session: "s-2" }).json;
  const d = submit("s-2", round(question("left"))).json.refs;
  expect(submit("s-2", decide(d.left), finish([d.left, "The spec settles it."])).code).toBe(0);
  const w1 = run(["open", "--status", "Reviewing the change.", "--flow", flow, "--skill", "wayfinder", "--ticket", "277"], { session: "s-3" }).json;
  const a = submit("s-3", round(question("route"))).json.refs;
  const w2 = run(["open", "--status", "Reviewing the change.", "--flow", flow, "--skill", "wayfinder", "--ticket", "278"], { session: "s-4" }).json;
  const b = submit("s-4", round(question("store"), question("cache"))).json.refs;
  expect(submit("s-4", picked(b.store, "B")).code).toBe(0);
  return { flow, stages: { grill: grill.stage, done: done.stage, w1: w1.stage, w2: w2.stage }, q: { ...g, ...g2, left: d.left, route: a.route, ...b } };
}

test("next visits actionable questions newest in-progress Stage first, excluding historical asks", () => {
  const { flow, q } = busyFlow();
  expect(show(flow).next).toEqual([q.cache, q.route, q.old, q["stale-again"]]);
});

test("the Stage tree data carries every Stage with its actionable question count, and keeps Topics", () => {
  const { flow, stages, q } = busyFlow();
  const child = run(["open", "--status", "Reviewing the change.", "--flow", flow, "--skill", "to-spec", "--parent", stages.done], { session: "s-5" }).json;
  const r = submit("s-5", topic("money"), round(question("left-again", { again: q.left, topics: ["money"] })));
  expect(r.code).toBe(0);
  const snap = show(flow);
  expect(Object.fromEntries(snap.stages.map((st: any) => [st.id, st.open_questions]))).toEqual({
    [stages.grill]: 2, [stages.done]: 0, [stages.w1]: 1, [stages.w2]: 1, [child.stage]: 1,
  });
  expect(snap.topics.map((t: any) => [t.id, t.questions])).toEqual([[r.json.refs.money, [r.json.refs["left-again"]]]]);
  expect(questionOf(snap, r.json.refs["left-again"]).again).toBe(q.left);
  expect(questionOf(snap, q.left).asked_again_by).toEqual([r.json.refs["left-again"]]);
});

function publishedLedgerExamples(): any[] {
  const reference = readFileSync(join(import.meta.dir, "..", "plugin", "skills", "flow-page", "references", "results.md"), "utf8");
  return [...reference.matchAll(/```json\n([\s\S]*?)\n```/g)]
    .map((block) => JSON.parse(block[1]))
    .filter((example) => example.items?.some((item: any) => item.kind === "result" && item.shape === "ledger"));
}

test("published ledger examples pass the authoring command and retain their claims and proof limits", () => {
  const examples = publishedLedgerExamples();
  expect(examples.length).toBeGreaterThan(0);
  const opened = openFlow();
  for (const example of examples) {
    const published = run(["submit"], { session: "s-1", stdin: example });
    expect(published.stderr).toBe("");
    expect(published.code).toBe(0);
    expect(published.json.revision).toBeGreaterThan(opened.revision);
  }
  const results = show(opened.flow).stages[0].results;
  const expected = examples.flatMap((example) => example.items.filter((item: any) => item.kind === "result" && item.shape === "ledger"));
  expect(results).toHaveLength(expected.length);
  for (const [index, result] of results.entries()) {
    expect(result.shape).toBe("ledger");
    expect(result.entries).toHaveLength(expected[index].entries.length);
    for (const [entryIndex, entry] of result.entries.entries()) {
      const { ref: _, ...authored } = expected[index].entries[entryIndex];
      expect(entry).toMatchObject(authored);
      expect(entry.changed).toBeGreaterThan(opened.revision);
    }
  }
});

const ledgerFields = ["claim", "status", "evidence", "missing_proof", "consequence"];

test.each(ledgerFields.flatMap((field) => [
  [field, "missing", undefined],
  [field, "empty", ""],
  [field, "whitespace-only", " \n\t"],
  [field, "null", null],
  [field, "non-string", 7],
] as const))("a ledger refuses a %s field that is %s without changing saved state", (field, _label, value) => {
  const opened = openFlow();
  const [example] = publishedLedgerExamples();
  const accepted = run(["submit"], { session: "s-1", stdin: example });
  expect(accepted.code).toBe(0);
  const before = observed();
  const malformed = structuredClone(example);
  const entry = malformed.items[0].entries[0];
  if (value === undefined) delete entry[field];
  else entry[field] = value;
  const refused = run(["submit"], { session: "s-1", stdin: malformed });
  expect(refused.code).toBe(1);
  expect(JSON.parse(refused.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
  expect(refused.stderr).toContain(field);
  expect(observed()).toEqual(before);
  expect(show(opened.flow).revision).toBe(accepted.json.revision);
});

test.each([
  ["an unsupported status", { status: "passed" }, "status"],
  ["an unknown field", { proof: "No attached proof." }, "proof"],
])("a ledger refuses %s without changing the earlier ledger", (_label, fields, diagnostic) => {
  openFlow();
  const [example] = publishedLedgerExamples();
  expect(run(["submit"], { session: "s-1", stdin: example }).code).toBe(0);
  const before = observed();
  const malformed = structuredClone(example);
  Object.assign(malformed.items[0].entries[0], fields);
  const refused = run(["submit"], { session: "s-1", stdin: malformed });
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain(diagnostic);
  expect(observed()).toEqual(before);
});
