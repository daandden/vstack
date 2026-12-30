import { expect, test } from "bun:test";
import { attachment, change, contribution, flowPageFixture, PNG, question, questionOf, round } from "./support/flow-page-fixture.ts";

const { run, openFlow, submit, show, observed, put, bytesOf } = flowPageFixture();

const task = (ref: string, extra: object = {}) => ({ kind: "task", ref, title: `Task ${ref}`, ...extra });

const progressOf = (flow: string) => show(flow).progress;

const user = { title: "Allow network volumes", steps: ["Open Settings.", "Grant access."], tried: ["Reconnected."], safe: "No changes lost." };
const check = { kind: "check", name: "Final checks", outcome: "pending" };

test("a Stage records ticket work, a user action, a group of answers and a check run without losing them on update", () => {
  const { flow } = openFlow("s-1", "implement-spec");
  const ticket = { id: "4", title: "Reader", url: "reader.md", state: "claimed", blockers: [] };
  const items = [
    { kind: "wayfinder", tickets: [ticket, { ...ticket, id: "5", now: "testing links" }] },
    task("build"), { kind: "blocker", text: "No access.", tasks: ["build"], user },
    round(question("allow")), { kind: "answer", question: "allow", response: { status: "answered", picks: ["A"] } },
    { kind: "status", sentence: "Testing.", answers: { through: "allow", result: "tests allowed" } },
    check, { ...check, ref: "final", run: { number: 2, total: 8, allowed_by: "allow" } },
  ];
  expect(run(["validate"], { session: "s-1", stdin: contribution(...items) }).code).toBe(0);
  const made = submit("s-1", ...items);
  expect(made.stderr).toBe("");
  const { final, allow } = made.json.refs;
  expect(submit("s-1", { kind: "check", check: final, outcome: "failed", passed: 6, evidence: ["Two failures."] },
    { kind: "status", sentence: "Repairing." }).code).toBe(0);
  const snap = show(flow);
  expect(snap.wayfinder.tickets).toEqual([ticket, { ...ticket, id: "5", now: "testing links" }]);
  expect(snap.stages[0].answers).toEqual({ through: allow, result: "tests allowed" });
  expect(snap.progress.blockers[0].user).toEqual(user);
  expect(snap.progress.checks[0]).not.toHaveProperty("run");
  expect(snap.progress.checks[1].run).toEqual({ number: 2, total: 8, passed: 6, allowed_by: allow });
});

test("both commands reject incomplete user actions and impossible run facts atomically", () => {
  openFlow("s-1", "implement-spec");
  const before = observed();
  for (const [field, item] of [
    ...["steps", "tried", "safe"].map(field => [field, { kind: "blocker", text: "No access.", user: { ...user, [field]: undefined } }] as const),
    ["passed", { ...check, run: { number: 1, passed: 9, total: 8 } }],
    ["number", { ...check, run: { number: 1.5 } }],
    ["now", { kind: "wayfinder", tickets: [{ id: "a", title: "Read", url: "read.md", blockers: [], state: "claimed", now: " " }] }],
    ["question-9", { ...check, run: { number: 1, allowed_by: "question-9" } }],
    ["through", { kind: "status", sentence: "Testing.", answers: { through: "question-9", result: "tests allowed" } }],
  ] as const) {
    const input = { session: "s-1", stdin: contribution(task("build"), item) };
    const validation = run(["validate"], input);
    expect(validation.code).toBe(1);
    expect(validation.stdout).toContain(field);
    const refused = run(["submit"], input);
    expect(refused.code).toBe(1);
    expect(refused.json).toEqual(validation.json);
  }
  expect(observed()).toEqual(before);
});

test("a task changes state through a focused update", () => {
  openFlow("s-1", "implement");
  const made = submit("s-1", task("build"), task("prove", { state: "active" }));
  expect(made.stderr).toBe("");
  const { refs, flow } = made.json;
  const done = submit("s-1", { kind: "task", task: refs.build, state: "done", evidence: ["bun test tests/flow-page.test.ts: 20 pass"] });
  expect(done.stderr).toBe("");
  const p = progressOf(flow);
  const t = (id: string) => p.tasks.find((x: any) => x.id === id);
  expect(t(refs.build)).toMatchObject({ title: "Task build", state: "done", evidence: 1 });
  expect(t(refs.prove)).toMatchObject({ title: "Task prove", state: "active", evidence: 0 });
  expect(p.remaining).toEqual([refs.prove]);
  expect(p.complete).toBe(false);
});

test("an open blocker blocks its task and keeps the Flow incomplete until it is resolved", () => {
  openFlow("s-1", "implement");
  const { refs, flow } = submit("s-1", task("deploy", { state: "active" }), { kind: "blocker", ref: "creds", text: "No deploy credentials.", tasks: ["deploy"] }, { kind: "end-state", requested: "none" }).json;
  let p = progressOf(flow);
  expect(p.tasks[0].blocked_by).toEqual([refs.creds]);
  expect(p.remaining).toEqual([refs.deploy, refs.creds]);
  submit("s-1", { kind: "task", task: refs.deploy, state: "done", evidence: ["deploy log"] });
  p = progressOf(flow);
  expect(p.tasks[0].blocked_by).toEqual([]);
  expect(p.remaining).toEqual([refs.creds]);
  expect(p.complete).toBe(false);
  submit("s-1", { kind: "blocker", blocker: refs.creds, resolved: "The user added the credentials." });
  p = progressOf(flow);
  expect(p.blockers).toEqual([{ id: refs.creds, state: "resolved", tasks: [refs.deploy] }]);
  expect(p.complete).toBe(true);
});

test("a delivery Flow is complete only when its tasks are settled and it reached the requested End state", () => {
  openFlow("s-1", "implement");
  const { flow } = submit("s-1", { kind: "end-state", requested: "shipped" }, task("code", { state: "done", evidence: ["commit abc123"] }), task("docs", { state: "inapplicable", reason: "No user-facing change." })).json;
  let p = progressOf(flow);
  expect(p.remaining).toEqual([]);
  expect(p.end_state).toEqual({ requested: "shipped", delivery: true, met: false });
  expect(p.complete).toBe(false);
  submit("s-1", { kind: "end-state", reached: "merge-ready", evidence: ["PR is mergeable"] });
  p = progressOf(flow);
  expect(p.end_state).toMatchObject({ requested: "shipped", reached: "merge-ready", met: false });
  expect(p.complete).toBe(false);
  const { refs } = submit("s-1", task("follow-up"), { kind: "end-state", reached: "shipped", evidence: ["merged into main"], have_now: ["The release is on main."] }).json;
  p = progressOf(flow);
  expect(p.end_state.met).toBe(true);
  expect(p.remaining).toEqual([refs["follow-up"]]);
  expect(p.complete).toBe(false);
  submit("s-1", { kind: "task", task: refs["follow-up"], state: "skipped", reason: "The user dropped it." });
  expect(progressOf(flow).complete).toBe(true);
});

for (const [requested, met] of [["commit", true], ["open-pr", true], ["merge-ready", false], ["shipped", false]] as const) {
  test(`reaching open-pr ${met ? "meets" : "falls short of"} a request for ${requested}`, () => {
    openFlow("s-1", "implement");
    const { flow } = submit("s-1",
      task("code", { state: "done", evidence: ["commit abc123"] }),
      { kind: "end-state", requested, reached: "open-pr", evidence: ["Ready PR #1 at abc123"] },
    ).json;
    const progress = progressOf(flow);
    expect(progress.end_state).toMatchObject({ requested, reached: "open-pr", met });
    expect(progress.complete).toBe(met);
  });
}

test("a verified commit falls short of an open-pr request even with settled tasks", () => {
  openFlow("s-1", "implement");
  const { flow } = submit("s-1",
    task("code", { state: "done", evidence: ["commit abc123"] }),
    { kind: "end-state", requested: "open-pr", reached: "commit", evidence: ["Verdict PASS at abc123"] },
  ).json;
  const progress = progressOf(flow);
  expect(progress.end_state).toMatchObject({ requested: "open-pr", reached: "commit", met: false });
  expect(progress.complete).toBe(false);
});

test("an open blocker keeps an open-pr delivery incomplete even with settled tasks", () => {
  openFlow("s-1", "implement");
  const { flow } = submit("s-1",
    task("code", { state: "done", evidence: ["commit abc123"] }),
    { kind: "end-state", requested: "open-pr", reached: "open-pr", evidence: ["Ready PR #1 at abc123"] },
    { kind: "blocker", text: "Ticket closure awaits merge." },
  ).json;
  const progress = progressOf(flow);
  expect(progress.end_state.met).toBe(true);
  expect(progress.complete).toBe(false);
});

test("a non-delivery Flow completes without a commit or PR, and its skipped and inapplicable steps are not left work", () => {
  openFlow("s-1", "explain");
  const r = submit(
    "s-1",
    { kind: "end-state", requested: "none" },
    task("explain", { state: "done", evidence: ["Result on this page"] }),
    task("commit", { state: "inapplicable", reason: "An explanation changes no code." }),
    task("pr", { state: "skipped", reason: "Nothing to review." }),
  );
  expect(r.stderr).toBe("");
  const p = progressOf(r.json.flow);
  expect(p.end_state).toEqual({ requested: "none", delivery: false, met: true });
  expect(p.prs).toEqual([]);
  expect(p.remaining).toEqual([]);
  expect(p.tasks.map((t: any) => t.state)).toEqual(["done", "inapplicable", "skipped"]);
  expect(p.complete).toBe(true);
});

test("a finished Stage, done tasks, a merged PR, and a passed check do not reach an End state or each other", () => {
  const opened = openFlow("s-1", "implement");
  const { refs, flow } = submit(
    "s-1",
    { kind: "end-state", requested: "commit" },
    task("code", { state: "done", evidence: ["bun test: 30 pass"] }),
    { kind: "pr", ref: "pr", url: "https://example.com/acme/app/pull/7", state: "open" },
    { kind: "check", ref: "ci", name: "CI", outcome: "pending" },
  ).json;
  submit("s-1", { kind: "pr", pr: refs.pr, state: "merged" }, { kind: "check", check: refs.ci, outcome: "passed", evidence: ["run 42 green"] }, { kind: "stage", state: "finished", result: "Review complete." });
  const p = progressOf(flow);
  expect(p.stages).toEqual({ finished: 1, total: 1 });
  expect(p.remaining).toEqual([]);
  expect(p.prs).toEqual([{ id: refs.pr, state: "merged" }]);
  expect(p.checks).toEqual([{ id: refs.ci, outcome: "passed" }]);
  expect(p.end_state.reached).toBeUndefined();
  expect(p.complete).toBe(false);
  const later = run(["open", "--status", "Reviewing the change.", "--flow", flow, "--skill", "implement"], { session: "s-2" }).json;
  expect(submit("s-2", { kind: "end-state", reached: "commit", evidence: ["commit abc123"] }).code).toBe(0);
  const q = progressOf(flow);
  expect(q.complete).toBe(true);
  expect(q.stages).toEqual({ finished: 1, total: 2 });
  expect(show(flow).stages.find((st: any) => st.id === later.stage).state).toBe("in-progress");
  expect(show(flow).stages.find((st: any) => st.id === opened.stage).state).toBe("finished");
});

test("a task opened in one Stage takes a focused update from a later Stage of the same Flow", () => {
  const opened = openFlow("s-1", "to-tickets");
  const { refs, flow } = submit("s-1", task("ticket-1")).json;
  submit("s-1", { kind: "stage", state: "finished", result: "Review complete." });
  run(["open", "--status", "Reviewing the change.", "--flow", flow, "--skill", "implement"], { session: "s-2" });
  const r = submit("s-2", { kind: "task", task: refs["ticket-1"], state: "done", evidence: ["commit def456"] });
  expect(r.stderr).toBe("");
  const t = progressOf(flow).tasks[0];
  expect(t).toMatchObject({ id: refs["ticket-1"], stage: opened.stage, title: "Task ticket-1", state: "done", evidence: 1 });
});

test.each([
  ["a done task with no evidence", [task("t", { state: "done" })], "evidence"],
  ["a skipped task with no reason", [task("t", { state: "skipped" })], "reason"],
  ["an inapplicable task with no reason", [task("t", { state: "inapplicable" })], "reason"],
  ["an unknown task state", [task("t", { state: "finished" })], "state"],
  ["a task update that resends the title", [task("t"), { kind: "task", task: "t", title: "Again", state: "active" }], "title"],
  ["an update to a missing task", [{ kind: "task", task: "task-99", state: "active" }], "task-99"],
  ["a blocker on a missing task", [{ kind: "blocker", text: "x", tasks: ["task-99"] }], "task-99"],
  ["a reached End state with no evidence", [{ kind: "end-state", requested: "commit", reached: "commit" }], "evidence"],
  ["a reached End state with none requested", [{ kind: "end-state", reached: "commit", evidence: ["c"] }], "requested"],
  ["a reached End state on a non-delivery Flow", [{ kind: "end-state", requested: "none", reached: "commit", evidence: ["c"] }], "delivery"],
  ["an unknown End state", [{ kind: "end-state", requested: "released" }], "requested"],
  ["a passed check with no evidence", [{ kind: "check", name: "CI", outcome: "passed" }], "evidence"],
  ["a PR that is not a link", [{ kind: "pr", url: "javascript:alert(1)", state: "open" }], "url"],
  ["a task id used as a ref", [task("task-1")], "task-1"],
])("%s is refused precisely with no partial write", (_, items, names) => {
  openFlow("s-1");
  const before = observed();
  const r = run(["submit"], { session: "s-1", stdin: contribution(...items) });
  expect(r.code).toBe(1);
  expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
  expect(r.stderr).toStartWith("flow-page.ts: ");
  expect(r.stderr).toContain(names);
  expect(observed()).toEqual(before);
});

test("resolving a blocker twice is refused with no write", () => {
  openFlow("s-1");
  const { refs } = submit("s-1", { kind: "blocker", ref: "b", text: "Waiting." }).json;
  expect(submit("s-1", { kind: "blocker", blocker: refs.b, resolved: "Done." }).code).toBe(0);
  const before = observed();
  const again = submit("s-1", { kind: "blocker", blocker: refs.b, resolved: "Done again." });
  expect(again.code).toBe(1);
  expect(again.stderr).toContain(refs.b);
  expect(observed()).toEqual(before);
});

const demo = (body: object = {}, extra: object = {}) => ({
  kind: "result",
  ref: "demo",
  shape: "prototype",
  title: "Cart limit",
  demo: {
    values: [
      { name: "items", label: "Items in cart", initial: 0 },
      { name: "coupon", label: "Coupon applied", initial: false },
      { name: "notice", label: "Notice", initial: "none" },
    ],
    states: [{ name: "browsing", label: "Browsing", description: "Add items up to the limit." }, { name: "full", label: "Cart full" }, { name: "paid", label: "Paid" }],
    start: "browsing",
    actions: [
      {
        name: "add",
        label: "Add item",
        transitions: [
          { from: ["browsing"], when: { value: "items", lt: 2 }, set: { items: { add: 1 } } },
          { from: ["browsing"], when: { value: "items", eq: 2 }, to: "full", set: { items: { add: 1 }, notice: "limit reached" } },
        ],
      },
      { name: "coupon", label: "Toggle coupon", transitions: [{ from: ["browsing", "full"], set: { coupon: { toggle: true } } }] },
      { name: "pay", label: "Pay", transitions: [{ from: ["browsing", "full"], when: { all: [{ value: "items", gt: 0 }, { not: { value: "notice", eq: "blocked" } }] }, to: "paid" }] },
    ],
    ...body,
  },
  ...extra,
});

test("a demo beside a real decision does not answer it, and reading the Flow writes no revision", () => {
  const opened = openFlow("s-1", "prototype");
  const r = submit("s-1", demo(), round(question("real")));
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  const { refs, flow, revision } = r.json;
  expect(questionOf(show(flow), refs.real).answer.state).toBe("open");
  expect(show(opened.flow).revision).toBe(revision);
});

const transitions = (...ts: object[]) => ({ actions: [{ name: "go", label: "Go", transitions: ts }] });

const states2 = { states: [{ name: "browsing", label: "Browsing" }, { name: "paid", label: "Paid" }] };

test.each([
  ["a condition written as source code", () => demo(transitions({ when: "items < 3 && fetch('/x')", to: "paid" }, { to: "browsing" })), "when"],
  ["an effect written as an expression", () => demo(transitions({ set: { items: "items + 1" } })), "items"],
  ["a script field on an action", () => demo({ actions: [{ name: "go", label: "Go", onclick: "alert(1)", transitions: [{ to: "browsing" }] }] }), "onclick"],
  ["an unsupported operator", () => demo(transitions({ when: { value: "items", matches: "^1" } })), "matches"],
  ["a numeric comparison on a boolean", () => demo(transitions({ when: { value: "coupon", lt: 1 } })), "coupon"],
  ["a literal of the wrong type", () => demo(transitions({ set: { coupon: "yes" } })), "coupon"],
  ["adding to a text value", () => demo(transitions({ set: { notice: { add: 1 } } })), "notice"],
  ["a condition on an unknown value", () => demo(transitions({ when: { value: "total", gt: 0 } })), "total"],
  ["a transition to an unknown state", () => demo(transitions({ to: "shipped" })), "shipped"],
  ["a transition from an unknown state", () => demo(transitions({ from: ["lost"], to: "browsing" })), "lost"],
  ["a start that is not a state", () => demo({ start: "checkout" }), "checkout"],
  ["a state no action can reach", () => demo({ ...states2, actions: [{ name: "stay", label: "Stay", transitions: [{ from: ["browsing"] }] }] }), "paid"],
  ["two states with one name", () => demo({ states: [{ name: "browsing", label: "A" }, { name: "browsing", label: "B" }] }), "browsing"],
  ["a condition nested past the bound", () => demo(transitions({ when: { not: { not: { not: { not: { not: { value: "items", gt: 0 } } } } } } })), "deep"],
  ["an action with no transition", () => demo({ actions: [{ name: "go", label: "Go", transitions: [] }] }), "transitions"],
])("a demo with %s is refused precisely with no partial write", (_, item, names) => {
  openFlow("s-1", "prototype");
  const before = observed();
  const r = submit("s-1", item());
  expect(r.stderr).toContain(names);
  expect(r.stderr).toContain("item 1");
  expect(r.code).toBe(1);
  expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
  expect(observed()).toEqual(before);
});

test("a demo Result is revised like any Result: its header changes, it takes no entries, and a republication keeps the earlier demo", () => {
  openFlow("s-1", "prototype");
  const first = submit("s-1", demo()).json;
  const id = first.refs.demo;
  const renamed = submit("s-1", { kind: "revise", result: id, change: change(), base: first.revision, set: { title: "Cart limit, renamed" } });
  expect(renamed.stderr).toBe("");
  const before = observed();
  const add = submit("s-1", { kind: "revise", result: id, change: change(), add: [{ cells: ["x"] }] });
  expect(add.code).toBe(1);
  expect(add.stderr).toContain(id);
  expect(observed()).toEqual(before);
  const again = submit("s-1", demo({ states: [{ name: "browsing", label: "Shopping" }, { name: "full", label: "Cart full" }, { name: "paid", label: "Paid" }] }, { revises: id, change: change() }));
  expect(again.stderr).toBe("");
  const res = show(first.flow).stages[0].results[0];
  expect(res.revisions.map((x: any) => x.revision)).toEqual([1, 2]);
  expect(res.history.map((x: any) => x.anchor)).toContain(`${id}-r1`);
});

const comparison = (ref: string, extra: object = {}) => ({
  kind: "result",
  ref,
  shape: "comparison",
  title: "Cache or queue",
  alternatives: [
    { ref: "cache", name: "Redis cache", summary: "Keep counts in Redis.", attachments: ["cache-shot"] },
    { ref: "queue", name: "Write queue" },
  ],
  criteria: [
    { ref: "latency", name: "Checkout latency", description: "p50 of the checkout call." },
    { ref: "ops", name: "Operations cost" },
  ],
  assessments: [
    { alternative: "cache", criterion: "latency", finding: "Cache adds 1 ms.", evidence: "bench/cache.txt:4" },
    { alternative: "queue", criterion: "latency", finding: "Queue adds 9 ms.", evidence: "bench/queue.txt:7" },
    { alternative: "cache", criterion: "ops", finding: "One more service to run." },
  ],
  verdict: { outcome: "chosen", alternative: "cache", reason: "Latency decides it, and the cache wins there." },
  ...extra,
});

test("a Comparison keeps named alternatives, shared criteria, per-side evidence, gaps, and the recorded verdict", () => {
  openFlow("s-1");
  put("cache.png", PNG);
  const r = submit("s-1", attachment("cache-shot", "image", { path: "cache.png" }), comparison("cmp"));
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  const { refs, flow } = r.json;
  const res = show(flow).stages[0].results.find((x: any) => x.id === refs.cmp);
  expect(res.shape).toBe("comparison");
  const c = res.comparison;
  expect(c.alternatives.map((a: any) => a.ref)).toEqual(["cache", "queue"]);
  expect(c.criteria.map((k: any) => k.ref)).toEqual(["latency", "ops"]);
  expect(c.alternatives[0].attachments).toEqual([refs["cache-shot"]]);
  expect(c.verdict.outcome).toBe("chosen");
  expect(c.verdict.alternative).toBe("cache");
  expect(c.cells.filter((x: any) => !x.assessed).map((x: any) => [x.alternative, x.criterion])).toEqual([["queue", "ops"]]);
  const cell = (alt: string, crit: string) => c.cells.find((x: any) => x.alternative === alt && x.criterion === crit);
  expect([cell("cache", "latency").assessed, cell("queue", "latency").assessed, cell("cache", "ops").assessed]).toEqual([true, true, true]);
  expect(new Set(c.cells.map((x: any) => x.anchor)).size).toBe(4);
  expect(c.verdict.anchor).toBeString();
  expect(bytesOf(flow, refs["cache-shot"])).toEqual(PNG);
});

test("a Comparison with no single winner records that verdict and names no alternative", () => {
  openFlow("s-1");
  const r = submit("s-1", comparison("cmp", { alternatives: comparison("cmp").alternatives.map(({ attachments: _, ...a }: any) => a), verdict: { outcome: "inconclusive", reason: "Neither was measured under load." } }));
  expect(r.stderr).toBe("");
  const c = show(r.json.flow).stages[0].results[0].comparison;
  expect(c.verdict.outcome).toBe("inconclusive");
  expect(c.verdict.alternative).toBeUndefined();
});

const series = [
  { ref: "main", label: "main branch", baseline: true },
  { ref: "branch", label: "feature branch" },
  { ref: "fork", label: "contributor fork" },
];

const metrics = (ref: string, extra: object = {}) => ({
  kind: "result",
  ref,
  shape: "metrics",
  title: "Checkout under load",
  workload: "500 checkouts of 3 items, 8 workers",
  environment: "M3 laptop, Bun 1.3",
  outcome: "The branch is slower; the fork did not finish.",
  series,
  measurements: [
    {
      ref: "p50",
      name: "p50 latency",
      unit: "ms",
      better: "lower",
      verdict: "worse",
      values: [
        { series: "main", value: 10.1, samples: 30, uncertainty: { low: 9.8, high: 10.6, of: "min to max" } },
        { series: "branch", value: 12.6, samples: 30, uncertainty: { plusminus: 0.4, of: "95% CI" } },
        { series: "fork", missing: "The run crashed before measuring." },
      ],
    },
    { ref: "errors", name: "Errors", unit: "count", values: [{ series: "main", value: 0 }, { series: "branch", value: 3 }] },
    { ref: "rss", name: "Peak memory", unit: "MB", values: [{ series: "main", missing: "Not captured on main." }, { series: "branch", value: 210 }] },
  ],
  ...extra,
});

test("Metrics keeps numeric values with units, samples, workload, baselines, uncertainty, and outcome, and computes deltas only from what was measured", () => {
  openFlow("s-1");
  const r = submit("s-1", metrics("m"));
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  const { refs, flow } = r.json;
  const res = show(flow).stages[0].results.find((x: any) => x.id === refs.m);
  expect(res.shape).toBe("metrics");
  const m = res.metrics;
  expect(m.baseline).toBe("main");
  const at = (ref: string) => m.measurements.find((x: any) => x.ref === ref);
  const val = (ref: string, s: string) => at(ref).values.find((x: any) => x.series === s);
  expect(at("p50").unit).toBe("ms");
  expect(val("p50", "main")).toMatchObject({ value: 10.1, samples: 30, uncertainty: { low: 9.8, high: 10.6, of: "min to max" } });
  expect(val("p50", "branch").delta).toBeCloseTo(2.5, 10);
  expect(val("p50", "branch").relative).toBeCloseTo(24.75, 1);
  expect(val("p50", "main").delta).toBeUndefined();
  expect(val("p50", "fork").value).toBeUndefined();
  expect(val("p50", "fork").missing).toBe(true);
  expect(val("p50", "fork").delta).toBeUndefined();
  expect(val("errors", "main").value).toBe(0);
  expect(val("errors", "main").missing).toBeUndefined();
  expect(val("errors", "branch").delta).toBe(3);
  expect(val("errors", "branch").relative).toBeUndefined();
  expect(val("errors", "fork").missing).toBe(true);
  expect(val("rss", "branch").delta).toBeUndefined();
  expect(val("errors", "branch").samples).toBeUndefined();
  expect(val("errors", "branch").uncertainty).toBeUndefined();
  expect(at("errors").verdict).toBeUndefined();
  expect(at("p50").verdict).toBe("worse");
});

test("negative measured values keep their numeric data and signed baseline change", () => {
  openFlow("s-1");
  const r = submit("s-1", metrics("m", { measurements: [{ ref: "drift", name: "Clock drift", unit: "ms", values: [{ series: "main", value: -2 }, { series: "branch", value: 3 }] }] }));
  expect(r.stderr).toBe("");
  const m = show(r.json.flow).stages[0].results[0].metrics.measurements[0];
  expect(m.values.find((x: any) => x.series === "branch").delta).toBe(5);
  expect(m.values[0].value).toBe(-2);
});

const cmpWith = (patch: (c: any) => void) => () => {
  const c: any = comparison("cmp");
  c.alternatives = c.alternatives.map(({ attachments: _, ...a }: any) => a);
  patch(c);
  return [c];
};

const metWith = (patch: (m: any) => void) => () => {
  const m: any = structuredClone(metrics("m"));
  patch(m);
  return [m];
};

test.each([
  ["a Comparison with one alternative", cmpWith((c) => { c.alternatives = c.alternatives.slice(0, 1); c.assessments = c.assessments.filter((a: any) => a.alternative === "cache"); }), "alternatives"],
  ["an assessment of an alternative that does not exist", cmpWith((c) => c.assessments.push({ alternative: "kafka", criterion: "ops", finding: "x" })), "kafka"],
  ["an assessment of a criterion that does not exist", cmpWith((c) => c.assessments.push({ alternative: "queue", criterion: "cost", finding: "x" })), "cost"],
  ["two assessments of one pair", cmpWith((c) => c.assessments.push({ alternative: "cache", criterion: "latency", finding: "again" })), "latency"],
  ["a chosen verdict that names no alternative", cmpWith((c) => (c.verdict = { outcome: "chosen", reason: "x" })), "verdict"],
  ["a verdict that chooses an unknown alternative", cmpWith((c) => (c.verdict = { outcome: "chosen", alternative: "kafka", reason: "x" })), "kafka"],
  ["a tie that names a winner", cmpWith((c) => (c.verdict = { outcome: "tie", alternative: "cache", reason: "x" })), "verdict"],
  ["a Comparison with no verdict", cmpWith((c) => delete c.verdict), "verdict"],
  ["a value written as a string", metWith((m) => (m.measurements[0].values[0].value = "10.1ms")), "value"],
  ["a value with a missing reason as well", metWith((m) => (m.measurements[0].values[0].missing = "no")), "missing"],
  ["a value of a series that does not exist", metWith((m) => m.measurements[1].values.push({ series: "nightly", value: 1 })), "nightly"],
  ["two values of one series", metWith((m) => m.measurements[1].values.push({ series: "main", value: 1 })), "main"],
  ["two baselines", metWith((m) => (m.series[1].baseline = true)), "baseline"],
  ["a sample count that is not a positive whole number", metWith((m) => (m.measurements[0].values[0].samples = 2.5)), "samples"],
  ["an uncertainty range whose low is above its high", metWith((m) => (m.measurements[0].values[0].uncertainty = { low: 11, high: 9, of: "min to max" })), "uncertainty"],
  ["an uncertainty that does not say what it is", metWith((m) => delete m.measurements[0].values[0].uncertainty.of), "of"],
  ["a measurement with no unit", metWith((m) => delete m.measurements[0].unit), "unit"],
  ["Metrics with no workload", metWith((m) => delete m.workload), "workload"],
  ["Metrics with no outcome", metWith((m) => delete m.outcome), "outcome"],
  ["a verdict outside the reported verdicts", metWith((m) => (m.measurements[0].verdict = "amazing")), "verdict"],
])("%s is refused precisely with no partial write", (_, items, names) => {
  openFlow("s-1");
  const before = observed();
  const r = run(["submit"], { session: "s-1", stdin: contribution(...items()) });
  expect(r.stderr).toContain(names);
  expect(r.code).toBe(1);
  expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
  expect(observed()).toEqual(before);
});

test("a Comparison or Metrics Result takes a new revision with revises, and earlier revisions stay readable", () => {
  openFlow("s-1");
  const first = submit("s-1", metrics("m"), cmpWith(() => {})()[0]).json;
  const before = observed();
  expect(submit("s-1", { kind: "revise", result: first.refs.m, change: change(), add: [{ cells: ["x"] }] }).code).toBe(1);
  expect(observed()).toEqual(before);
  const next = metrics("m", { revises: first.refs.m, change: change(), outcome: "Rerun: no measurable difference." });
  const r = submit("s-1", next);
  expect(r.stderr).toBe("");
  const res = show(first.flow).stages[0].results.find((x: any) => x.id === first.refs.m);
  expect(res.revision).toBe(2);
  expect(res.history.map((x: any) => [x.anchor, x.revision])).toEqual([[`${first.refs.m}-r1`, 1]]);
});

test("Metrics retains sub-microsecond deltas instead of rounding a measured change to zero", () => {
  openFlow("s-1");
  const r = submit("s-1", metrics("m", {
    measurements: [{ ref: "tiny", name: "Timer overhead", unit: "s", values: [{ series: "main", value: 1e-7 }, { series: "branch", value: 2e-7 }] }],
  }));
  expect(r.code).toBe(0);
  const m = show(r.json.flow).stages[0].results[0].metrics.measurements[0];
  expect(m.values[1].delta).toBe(1e-7);
  expect(m.values[1].relative).toBe(100);
});

test("Metrics does not publish non-finite deltas as numeric data", () => {
  openFlow("s-1");
  const r = submit("s-1", metrics("m", {
    measurements: [{ ref: "extreme", name: "Signed magnitude", unit: "units", values: [{ series: "main", value: -1e308 }, { series: "branch", value: 1e308 }] }],
  }));
  expect(r.code).toBe(0);
  const me = show(r.json.flow).stages[0].results[0].metrics.measurements[0];
  expect(me.values[1].value).toBe(1e308);
  expect(me.values[1].delta).toBeUndefined();
  expect(me.values[1].relative).toBeUndefined();
  expect(me.values[1].delta_unavailable).toBe(true);
});

test("Metrics subtracts decimal measurements without displaying floating-point noise", () => {
  openFlow("s-1");
  const r = submit("s-1", metrics("m", {
    measurements: [{ ref: "time", name: "Wall time", unit: "ms", values: [{ series: "main", value: 50.8 }, { series: "branch", value: 49.2 }] }],
  }));
  expect(r.code).toBe(0);
  expect(show(r.json.flow).stages[0].results[0].metrics.measurements[0].values[1].delta).toBe(-1.6);
});
