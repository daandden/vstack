import { expect, test } from "bun:test";
import { editStoredFlow } from "./support/flow-store.ts";
import { background, card, cards, change, contribution, flowPageFixture, option, picked, question, round, topic } from "./support/flow-page-fixture.ts";

const fixture = flowPageFixture();
const { run, openFlow, submit, show, observed } = fixture;

test("finishing records a result, and requires its meaning only for decisions", () => {
  const { flow } = openFlow();
  const finish = { kind: "stage", state: "finished" };
  const done = { ...finish, result: "The archive stays private." };
  const choice = { kind: "assumed", decision: "Where?", pick: "Local disk", why: "No network needed.", example: "Archives stay local." };
  const before = show(flow);
  for (const command of ["validate", "submit"]) {
    for (const [field, items] of [
      ["result", [finish]], ["meaning", [choice, done]], ["meaning", [done, choice]],
      ["meaning", [choice, { ...done, meaning: [] }]], ["example", [{ ...choice, example: " " }]],
      ["result", [{ ...done, result: " " }]],
      ["meaning", [round(question("archive")), picked("archive", "A"), done]],
    ] as const) {
      const refused = run([command], { session: "s-1", stdin: contribution(...items) });
      expect(refused.code).not.toBe(0);
      expect(refused.stderr + refused.stdout).toContain(field);
      expect(show(flow)).toEqual(before);
    }
  }
  const meaning = ["Only this machine can open it.", "Back up the local copy."];
  expect(submit("s-1", choice, { ...done, meaning }).code).toBe(0);
  expect(show(flow).stages[0]).toMatchObject({ result: done.result, meaning });
  expect(show(flow).stages[0].assumed[0].example).toBe(choice.example);
  expect(submit("s-1", { ...done, result: "Published.", meaning }).code).not.toBe(0);
  expect(show(flow).stages[0].result).toBe(done.result);
  const other = openFlow("report");
  expect(submit("report", done).code).toBe(0);
  expect(show(other.flow).stages[0]).not.toHaveProperty("meaning");
});

test.each([
  ["before spec", [["grill-with-docs", "finished"]], [
    ["grill", "finished"], ["to-spec", "to-come"], ["implement", "to-come"], ["to-tickets", "to-come"], ["implement-spec", "to-come"],
  ]],
  ["fork after spec", [["grill-with-docs", "finished"], ["to-spec", "finished"]], [
    ["grill", "finished"], ["to-spec", "finished"], ["implement", "to-come"], ["to-tickets", "to-come"], ["implement-spec", "to-come"],
  ]],
  ["multi-session", [["grill-me", "finished"], ["to-spec", "finished"], ["to-tickets", "in-progress"]], [
    ["grill", "finished"], ["to-spec", "finished"], ["to-tickets", "in-progress"], ["implement-spec", "to-come"],
  ]],
  ["one-session", [["grill-me", "finished"], ["implement", "in-progress"]], [
    ["grill", "finished"], ["to-spec", "not-run"], ["implement", "in-progress"],
  ]],
  ["off-path", [["code-review", "finished"], ["research", "in-progress"]], []],
  ["both branches ran", [["grill-me", "finished"], ["to-spec", "finished"], ["to-tickets", "finished"], ["implement", "in-progress"]], [
    ["grill", "finished"], ["to-spec", "finished"], ["implement", "in-progress"], ["to-tickets", "finished"],
  ]],
  ["to-spec then implement", [["grill-with-docs", "finished"], ["to-spec", "finished"], ["implement", "in-progress"]], [
    ["grill", "finished"], ["to-spec", "finished"], ["implement", "in-progress"],
  ]],
  ["return to multi-session", [["grill-me", "finished"], ["to-spec", "finished"], ["implement", "finished"], ["to-tickets", "in-progress"]], [
    ["grill", "finished"], ["to-spec", "finished"], ["implement", "finished"], ["to-tickets", "in-progress"], ["implement-spec", "to-come"],
  ]],
  ["skipped grill", [["to-spec", "in-progress"]], [
    ["grill", "not-run"], ["to-spec", "in-progress"], ["implement", "to-come"], ["to-tickets", "to-come"], ["implement-spec", "to-come"],
  ]],
] as const)("show derives the Matt path for %s", (_name, stages, expected) => {
  let flow = "";
  for (const [i, [skill, state]] of stages.entries()) {
    const session = `path-${i}`;
    const opened = run(["open", "--status", "Reviewing the change.", "--skill", skill, ...(flow ? ["--flow", flow] : ["--title", "Matt path", "--goal", "Plan the release."])], { session });
    expect(opened.code).toBe(0);
    flow = opened.json.flow;
    if (state === "finished") expect(submit(session, { kind: "stage", state, result: "Planning complete." }).code).toBe(0);
  }
  const snapshot = show(flow);
  if (!expected.length) {
    expect(snapshot.path ?? null).toBeNull();
    expect(snapshot.stages.map((s: any) => s.skill)).toEqual(["code-review", "research"]);
    return;
  }
  expect(snapshot.path).toBeDefined();
  expect(snapshot.path.position).toBeUndefined();
  if (_name === "fork after spec") {
    expect(snapshot.path.branches.map((b: any) => b.steps[0].id)).toEqual(["implement", "to-tickets"]);
  }
  expect(snapshot.path.spec).toBeDefined();
  expect(snapshot.path.grill.skills).toEqual(stages.some(([skill]) => skill === "grill-me") ? ["grill-me"] : stages.some(([skill]) => skill === "grill-with-docs") ? ["grill-with-docs"] : ["grill-with-docs", "grill-me"]);
  const steps = [snapshot.path.grill, snapshot.path.spec, ...snapshot.path.branches.flatMap((b: any) => b.steps)];
  expect<readonly (readonly [string, string])[]>(steps.map((s: any) => [s.id, s.state])).toEqual(expected);
  expect(steps.flatMap((s: any) => s.stages)).toEqual(expect.arrayContaining(
    snapshot.stages.map((s: any) => ({ id: s.id, skill: s.skill, state: s.state })),
  ));
  expect(show(flow).path).toEqual(snapshot.path);
});

test("show counts repeated skills, parent continuations, and reopened Stages in the Matt path", () => {
  const first = openFlow("path-first", "implement");
  expect(submit("path-first", { kind: "stage", state: "finished", result: "Implementation complete." }).code).toBe(0);
  expect(run(["close", "--flow", first.flow]).code).toBe(0);
  const continued = run(["reopen", "--for", "a repair", "--status", "Reviewing the change.", "--flow", first.flow, "--skill", "implement", "--parent", first.stage], { session: "path-again" });
  expect(continued.code).toBe(0);
  const path = show(first.flow).path;
  expect(path).toBeDefined();
  expect(path.grill.state).toBe("not-run");
  expect(path.branches[0].steps[0]).toMatchObject({
    id: "implement", state: "in-progress",
    stages: [{ id: first.stage, skill: "implement", state: "finished" }, { id: continued.json.stage, skill: "implement", state: "in-progress" }],
  });
});

const distinctQuestion = (ref: string, extra: object = {}) => question(ref, {
  options: [option(`${ref} first`), option(`${ref} second`)],
  ...extra,
});

test.each([
  ["description", { description: "Choose whether F01 changes the plan." }, { description: "Choose whether F02 changes the plan." }],
  ["needs", { needs: [{ need: "Compare Q3 ownership.", kind: "prose" }] }, { needs: [{ need: "Compare Q4 ownership.", kind: "prose" }] }],
  ["does", { options: [option("One", { does: "Carry this proposal forward." })] }, { options: [option("Two", { does: "Carry this proposal forward." })] }],
  ["gains", { options: [option("One", { gains: ["Defines the next scope."] })] }, { options: [option("Two", { gains: ["Defines the next scope."] })] }],
  ["costs", { options: [option("One", { costs: ["The problem remains unplanned."] })] }, { options: [option("Two", { costs: ["The problem remains unplanned."] })] }],
] as const)("a round refuses repeated %s across questions without committing any item", (field, first, second) => {
  openFlow();
  const before = observed();
  const refused = submit("s-1",
    { kind: "topic", title: "Unpublished", summary: "Atomic refusal.", body: "Must not land.", sources: ["fixture"] },
    round(distinctQuestion("transport", first), distinctQuestion("safety", second)));
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain("question 1");
  expect(refused.stderr).toContain("question 2");
  expect(refused.stderr).toContain(field);
  expect(observed()).toEqual(before);
});

test("a round preserves distinct costs and allows repeated labels, sources, and text in later rounds", () => {
  const opened = openFlow();
  const first = distinctQuestion("transport", {
    options: [option("Include", { does: "Replace the update transport.", gains: ["A seventh page can load."], costs: ["Preserve revision delivery."] })],
    today: [{ text: "Six streams block a seventh request.", source: "host.ts:94" }],
  });
  const second = distinctQuestion("safety", {
    options: [option("Include", { does: "Recognize valid SVG prologs.", gains: ["Valid SVGs can be captured."], costs: ["Keep script and URL restrictions."] })],
    today: [{ text: "XML prologs are refused.", source: "host.ts:94" }],
  });
  expect(submit("s-1", round(first, second)).code).toBe(0);
  expect(submit("s-1", round(first)).code).toBe(0);
  const questions = show(opened.flow).stages[0].questions;
  expect(questions).toHaveLength(3);
});

const finding = (axis = "standards", extra: object = {}) => ({
  ref: "lost-answer", axis, title: "An answer disappears", label: "issue", blocking: true, repair: "not-started",
  impact: "A returning reader loses the recorded answer.", location: "answers.ts:42",
  action: "Keep the answer when reconnecting.", evidence: "Reconnect reproduces the missing answer at answers.ts:42.", ...extra,
});

const review = (extra: object = {}) => ({
  kind: "result", ref: "review", shape: "review", title: "Review findings",
  axes: [
    { axis: "standards", status: "findings" },
    { axis: "spec", status: "clean", reason: "Every reviewed requirement is covered." },
    { axis: "blast-radius", status: "unavailable", reason: "The external caller could not be reached." },
  ],
  entries: [finding()], ...extra,
});

test("a review summary links authoritative findings and stays current after a focused correction", () => {
  const opened = openFlow("s-1", "code-review");
  const submitted = submit("s-1", review(), round(question("fix", { results: ["review/lost-answer"] })));
  expect(submitted.code).toBe(0);
  const result = show(opened.flow).stages[0].results[0];
  expect(result.review).toEqual([
    { axis: "standards", status: "findings", finding: "An answer disappears", impact: "A returning reader loses the recorded answer.", location: "answers.ts:42", blocking: true, target: `${result.id}-e1` },
    { axis: "spec", status: "clean", reason: "Every reviewed requirement is covered." },
    { axis: "blast-radius", status: "unavailable", reason: "The external caller could not be reached." },
  ]);
  const revised = submit("s-1", { kind: "revise", result: submitted.json.refs["review/lost-answer"], change: change(), base: submitted.json.revision,
    set: { impact: "Only the stale browser loses an answer.", location: "answers.ts:51", blocking: false } });
  expect(revised.code).toBe(0);
  const current = show(opened.flow).stages[0].results[0];
  expect(current.review[0]).toMatchObject({ impact: "Only the stale browser loses an answer.", location: "answers.ts:51", blocking: false, target: result.review[0].target });
  expect(current.entries[0].questions).toEqual([submitted.json.refs.fix]);
});

test("a Stage has one authoritative review, and a second review cannot replace or duplicate it", () => {
  openFlow("s-1", "code-review");
  expect(submit("s-1", review()).code).toBe(0);
  const before = observed();
  const duplicate = submit("s-1", review({ ref: "another", title: "Another review" }));
  expect(duplicate.code).toBe(1);
  expect(duplicate.stderr).not.toBe("");
  expect(observed()).toEqual(before);
});

test("a review with no findings states clean, skipped, unavailable, and blocked axes without invented cards", () => {
  const opened = openFlow("s-1", "code-review");
  const axes = [
    { axis: "standards", status: "clean", reason: "No standards breach found." },
    { axis: "spec", status: "skipped", reason: "There is no originating spec." },
    { axis: "blast-radius", status: "blocked", reason: "The required runtime is missing." },
  ];
  const first = submit("s-1", review({ axes, entries: [] }));
  expect(first.code).toBe(0);
  let result = show(opened.flow).stages[0].results[0];
  expect(result.review).toEqual(axes);
  expect(result.entries).toEqual([]);
  axes[2] = { axis: "blast-radius", status: "unavailable", reason: "The provider is unreachable." };
  const next = submit("s-1", { kind: "revise", result: first.json.refs.review, change: change(), base: first.json.revision, set: { axes } });
  expect(next.code).toBe(0);
  result = show(opened.flow).stages[0].results[0];
  expect(result.review).toEqual(axes);
  expect(result.entries).toEqual([]);
});

test.each([
  ["a missing axis", { axes: [{ axis: "standards", status: "findings" }] }],
  ["a repeated axis", { axes: [{ axis: "standards", status: "findings" }, { axis: "standards", status: "clean", reason: "No breach." }, { axis: "spec", status: "clean", reason: "No gap." }] }],
  ["a clean axis carrying an issue", { axes: [{ axis: "standards", status: "clean", reason: "No breach." }, { axis: "spec", status: "clean", reason: "No gap." }, { axis: "blast-radius", status: "skipped", reason: "Not triggered." }] }],
  ["findings status with no finding", { entries: [] }],
  ["an unavailable axis with no reason", { axes: [{ axis: "standards", status: "findings" }, { axis: "spec", status: "clean", reason: "No gap." }, { axis: "blast-radius", status: "unavailable" }] }],
  ["a finding with no location", { entries: [finding("standards", { location: "" })] }],
  ["a finding on an unknown axis", { entries: [finding("other")] }],
] as const)("a review refuses %s without losing previously published work", (_name, extra) => {
  openFlow("s-1", "code-review");
  const before = observed();
  const refused = submit("s-1", { kind: "topic", title: "Earlier item", summary: "Must not land", body: "No partial write.", sources: ["#285"] }, review(extra));
  expect(refused.code).toBe(1);
  expect(refused.stderr).not.toBe("");
  expect(observed()).toEqual(before);
});

test("a new question declares its reader needs before any part of its contribution is published", () => {
  const opened = openFlow();
  const before = observed();
  const { needs: _, ...bare } = question("scope");
  const refused = submit("s-1",
    { kind: "topic", title: "Unpublished context", summary: "Must remain atomic.", body: "The round is incomplete.", sources: ["fixture"] },
    round(bare));
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain("needs");
  expect(observed()).toEqual(before);
  expect(show(opened.flow).stages[0].questions).toEqual([]);
});

test("a declared visual need requires a visual with its declared kind on the question", () => {
  openFlow();
  const before = observed();
  const refused = submit("s-1", round(question("source", {
    needs: [{ need: "Read the exact changed configuration.", kind: "source-excerpt" }],
    example: "timeout: 30",
  })));
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain("source-excerpt");
  expect(observed()).toEqual(before);
});

test.each([
  ["empty needs", { needs: [] }],
  ["unknown need kind", { needs: [{ need: "Find the boundary.", kind: "unknown" }] }],
  ["missing visual kind", { figures: [{ text: "timeout: 30" }] }],
  ["unrequested visual kind", { figures: [{ text: "timeout: 30", kind: "source-excerpt" }] }],
  ["option preview outside an option", { needs: [{ need: "See the output.", kind: "option-preview" }], figures: [{ text: "Ready", kind: "option-preview" }] }],
] as const)("incomplete %s is refused atomically", (_name, extra) => {
  openFlow();
  const before = observed();
  expect(submit("s-1", round(question("source", extra))).code).toBe(1);
  expect(observed()).toEqual(before);
});

test("one complete question publishes source text and option usage with their reader needs in the same revision", () => {
  const opened = openFlow();
  const needs = [
    { need: "Read the current timeout at config.ts:4.", kind: "source-excerpt" },
    { need: "Compare the call a consumer writes.", kind: "option-preview" },
  ];
  const r = submit("s-1", round(question("source", {
    needs,
    figures: [{ text: "config.ts:4\n\ttimeout: 30 < 60", kind: "source-excerpt" }],
    options: [option("Explicit timeout", { preview: { text: "checkout({ timeout: 30 })", kind: "option-preview" } }), option("Default timeout", { preview: { text: "checkout()", kind: "option-preview" } })],
  })));
  expect(r.code).toBe(0);
  const snap = show(opened.flow);
  expect(snap.revision).toBe(r.json.revision);
  expect(snap.stages[0].questions[0].needs).toEqual(needs);
  expect(snap.stages[0].questions[0].figures[0]).toMatchObject({ text: "config.ts:4\n\ttimeout: 30 < 60", kind: "source-excerpt" });
  expect(snap.stages[0].questions[0].options[1].preview).toMatchObject({ text: "checkout()", kind: "option-preview" });
  const before = observed();
  const { needs: _, ...bare } = question("again", { again: r.json.refs.source });
  expect(submit("s-1", round(bare)).code).toBe(1);
  expect(observed()).toEqual(before);
});

test("a Background figure cannot fulfill a question need even when it has the same kind", () => {
  openFlow();
  const before = observed();
  expect(submit("s-1",
    { kind: "background", title: "Source", summary: "Current configuration", sections: [{ heading: "Scope", body: "One checkout." }], sources: ["config.ts:4"], figures: [{ text: "timeout: 30", kind: "source-excerpt" }] },
    round(question("source", { needs: [{ need: "Read the current timeout.", kind: "source-excerpt" }] }))).code).toBe(1);
  expect(observed()).toEqual(before);
});

test("a bound caller submits a round and gets assigned references, a numbered label-only ask, and the revision", () => {
  const opened = openFlow();
  const r = submit("s-1", round(question("scope"), question("limit")));
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  const receipt = r.json;
  expect(receipt.flow).toBe(opened.flow);
  expect(receipt.stage).toBe(opened.stage);
  expect(receipt.revision).toBeGreaterThan(opened.revision);
  const scope = receipt.refs.scope;
  const limit = receipt.refs.limit;
  expect(scope).toBeString();
  expect(limit).toBeString();
  expect(scope).not.toBe(limit);
  expect(receipt.ask.questions.map((q: any) => q.id)).toEqual([scope, limit]);
  expect(receipt.ask.questions[0].question).toStartWith("Q1. ");
  expect(receipt.ask.questions[1].question).toStartWith("Q2. ");
  expect(receipt.ask.questions[0].options).toEqual([{ label: "A. First" }, { label: "B. Second" }]);
  expect(receipt).not.toHaveProperty("page");
  for (const content of ["Why scope matters.", "First does", "First gain", "it is first"]) expect(r.stdout).not.toContain(content);
});

test("submit returns the same short ask form for a new round, a repeat, and a pre-HTML receipt replay", () => {
  const opened = openFlow();
  const first = submit("s-1", round(question("initial")));
  expect(first.code).toBe(0);
  expect(submit("s-1", picked(first.json.refs.initial, "A")).code).toBe(0);

  const next = round(
    question("commands", {
      multi: true,
      title: `Use <name> & "quotes" and 'marks'?`,
      description: "Both forms support custom arguments.",
      today: [{ text: "The old command still runs.", source: "config.ts:1" }],
      needs: [{ need: "See the configured command.", kind: "source-excerpt" }],
      figures: [{ text: "enabled = true", kind: "source-excerpt" }],
      options: [option("Keep defaults"), option(`Use <custom> & "quoted" 'args'`, { recommended: "It permits custom arguments." })],
    }),
    question("retry", { again: first.json.refs.initial }),
  );
  const published = submit("s-1", next);
  expect(published.stderr).toBe("");
  expect(published.code).toBe(0);
  const { refs, ask, revision } = published.json;
  const questions = [
    {
      id: refs.commands,
      question: `Q2. Use <name> & "quotes" and 'marks'?`,
      options: [{ label: "A. Keep defaults" }, { label: `B. Use <custom> & "quoted" 'args'` }],
      multi: true, recommended: 1,
    },
    {
      id: refs.retry,
      question: "Q1. Which retry?",
      options: [{ label: "A. First" }, { label: "B. Second" }],
      recommended: 0,
    },
  ];
  expect(ask.questions).toEqual(questions);
  expect(ask.html).toBeString();
  expect(ask.html.replace(/>\s+</g, "><")).toBe([
    "<form><fieldset>",
    "<legend>Q2. Use &lt;name&gt; &amp; &quot;quotes&quot; and &#x27;marks&#x27;?</legend>",
    `<label><input type="checkbox" name="${refs.commands}" value="A. Keep defaults">A. Keep defaults</label>`,
    `<label><input type="checkbox" name="${refs.commands}" value="B. Use &lt;custom&gt; &amp; &quot;quoted&quot; &#x27;args&#x27;" checked>B. Use &lt;custom&gt; &amp; &quot;quoted&quot; &#x27;args&#x27;</label>`,
    "</fieldset><fieldset>",
    "<legend>Q1. Which retry?</legend>",
    `<label><input type="radio" name="${refs.retry}" value="A. First" checked>A. First</label>`,
    `<label><input type="radio" name="${refs.retry}" value="B. Second">B. Second</label>`,
    "</fieldset></form>",
  ].join(""));

  const replay = () => {
    const receipt = submit("s-1", next);
    expect(receipt.stderr).toBe("");
    expect(receipt.code).toBe(0);
    expect(receipt.json).toMatchObject({ repeated: true, revision, refs, ask });
  };
  const before = show(opened.flow);
  replay();
  editStoredFlow(fixture.home, opened.flow, (state) => {
    state.submissions[opened.stage].receipt = { refs, ask: { questions } };
  });
  replay();
  expect(show(opened.flow)).toEqual(before);
});

test("another session cannot write through a binding it does not hold, and nothing is written", () => {
  openFlow("s-1");
  const before = observed();
  for (const r of [submit("s-2", round(question("scope"))), submit(undefined, round(question("scope"))), run(["submit", "--agent", "worker"], { session: "s-1", stdin: contribution(round(question("scope"))) })]) {
    expect(r.code).toBe(1);
    expect(r.stderr).not.toBe("");
    expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
  }
  expect(observed()).toEqual(before);
});

test("a caller with no binding writes by naming the Flow and Stage explicitly", () => {
  const opened = openFlow("s-1");
  const r = run(["submit", "--flow", opened.flow, "--stage", opened.stage], { stdin: contribution(round(question("scope"))) });
  expect(r.code).toBe(0);
  expect(r.json.ask.questions[0].question).toStartWith("Q1. ");
  expect(show(opened.flow).stages[0].questions.map((q: any) => q.id)).toEqual([r.json.refs.scope]);
});

test("opening a second Flow moves only the opening session's binding", () => {
  const first = openFlow("s-1");
  const second = openFlow("s-2");
  expect(second.flow).not.toBe(first.flow);
  expect(submit("s-1", round(question("one"))).json.flow).toBe(first.flow);
  expect(submit("s-2", round(question("two"))).json.flow).toBe(second.flow);
  const third = openFlow("s-1");
  expect(submit("s-1", round(question("three"))).json.flow).toBe(third.flow);
  expect(submit("s-2", round(question("four"))).json.flow).toBe(second.flow);
});

test("a session joins an existing Stage with bind, and bind and show create no Stage and no revision", () => {
  const opened = openFlow("s-1");
  const before = show(opened.flow);
  const bound = run(["bind", "--flow", opened.flow, "--stage", opened.stage], { session: "s-2" });
  expect(bound.code).toBe(0);
  const after = show(opened.flow);
  expect(after.revision).toBe(before.revision);
  expect(after.stages.map((st: any) => st.id)).toEqual(before.stages.map((st: any) => st.id));
  expect(submit("s-2", round(question("joined"))).json.stage).toBe(opened.stage);
});

test("any skill opens a Stage; code assigns order and distinct tab labels, with the ticket when given", () => {
  const opened = openFlow("s-1", "made-up-skill");
  const flow = opened.flow;
  for (const [session, args] of [["s-2", ["--skill", "made-up-skill"]], ["s-3", ["--skill", "wayfinder", "--ticket", "270"]], ["s-4", ["--skill", "wayfinder", "--ticket", "271"]]] as const) {
    const r = run(["open", "--status", "Reviewing the change.", "--flow", flow, ...args], { session });
    expect(r.code).toBe(0);
  }
  const stages = show(flow).stages;
  expect(stages.map((st: any) => st.order)).toEqual([1, 2, 3, 4]);
  expect(new Set(stages.map((st: any) => st.label)).size).toBe(4);
  expect(stages[2].label).toContain("270");
  expect(stages[3].label).toContain("271");
});

test("Q numbers count within a Stage, a question asked again keeps its number, and a new Stage starts again at Q1", () => {
  const opened = openFlow("s-1");
  const first = submit("s-1", round(question("scope"), question("limit"))).json;
  const second = submit("s-1", round(question("scope-again", { again: first.refs.scope }), question("budget"))).json;
  expect(second.ask.questions.map((q: any) => q.question.split(".")[0])).toEqual(["Q1", "Q3"]);
  run(["open", "--status", "Reviewing the change.", "--flow", opened.flow, "--skill", "to-spec"], { session: "s-2" });
  const third = submit("s-2", round(question("format"))).json;
  expect(third.ask.questions[0].question).toStartWith("Q1. ");
  const snap = show(opened.flow);
  const q = (id: string) => snap.stages.flatMap((st: any) => st.questions).find((x: any) => x.id === id);
  expect(q(first.refs.scope).latest).toBe(false);
  expect(q(first.refs.scope).asked_again_by).toEqual([second.refs["scope-again"]]);
  expect(q(second.refs["scope-again"]).latest).toBe(true);
});

test("code links questions and Result entries both ways", () => {
  openFlow("s-1");
  const r = submit("s-1", cards("review", card("f1"), card("f2")), topic("money"), round(question("fix", { results: ["review/f1"], topics: ["money"] })));
  expect(r.stderr).toBe("");
  const { refs, flow } = r.json;
  const entry = refs["review/f1"];
  const snap = show(flow);
  expect(snap.stages[0].results[0].entries.find((e: any) => e.id === entry).questions).toEqual([refs.fix]);
  expect(snap.topics[0].questions).toEqual([refs.fix]);
});

test("a source cited in several places is stored once and knows each place that cites it", () => {
  openFlow("s-1");
  const r = submit("s-1", background(["GLOSSARY.md", "docs/adr/0040.md"]), topic("money", ["GLOSSARY.md"]), round(question("fix", { today: [{ text: "Fact.", source: "GLOSSARY.md" }] })));
  expect(r.stderr).toBe("");
  const sources = show(r.json.flow).sources;
  expect(sources.length).toBe(2);
  expect(sources.find((x: any) => x.cited_by.length === 3).cited_by).toContain(r.json.refs.fix);
});
