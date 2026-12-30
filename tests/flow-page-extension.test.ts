import { afterAll, expect, test } from "bun:test";
import { parseHtmlForm } from "@oh-my-pi/pi-coding-agent/tools/html-form/parse";
import { decisionBrief } from "./support/decision-brief.ts";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeHost, type FakeAgent } from "./support/extension-host.ts";
import { ENV, git } from "./support/fixture.ts";
import { change } from "./support/flow-page-fixture.ts";

const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");
const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-extension-")));
const worlds: ReturnType<typeof world>[] = [];
afterAll(async () => {
  for (const w of worlds) await w.shutdown();
  for (const w of worlds) await w.run(["host", "stop"]);
  rmSync(root, { recursive: true, force: true });
});

function world(hostOff = false) {
  const home = join(root, String(worlds.length));
  const project = join(home, "project");
  mkdirSync(project, { recursive: true });
  git(project, "init", "-q", "-b", "main");
  const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = String(listener.port);
  listener.stop(true);
  const hosts: ReturnType<typeof fakeHost>[] = [];
  let running = 0;
  const run = async (args: string[], input?: unknown) => {
    running++;
    try {
      const p = Bun.spawn([process.execPath, script, "--home", home, ...args], {
        cwd: project, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: port, ...(hostOff ? { VSTACK_FLOW_HOST: "off" } : {}) },
        stdin: input === undefined ? "ignore" : new TextEncoder().encode(JSON.stringify(input)), stdout: "pipe", stderr: "pipe",
      });
      const [stdout, stderr, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
      return { stdout, stderr, code, killed: false };
    } finally { running--; }
  };
  const ok = async (args: string[], input?: unknown) => {
    const r = await run(args, input);
    expect(r.code).toBe(0);
    return JSON.parse(r.stdout);
  };
  const host = (sessionId: string, agent: FakeAgent = { kind: "main", id: "Main", name: "main", depth: 0 }) => {
    const h = fakeHost({ sessionId, agent, exec: async (_command, args) => run(args.slice(1)) });
    h.ctx.cwd = project;
    hosts.push(h);
    return h;
  };
  const shutdown = async () => {
    for (const h of hosts) await h.emit("session_shutdown");
    await until(() => running === 0);
  };
  return { home, project, port, run, ok, host, shutdown };
}
function setup(hostOff = false) { const w = world(hostOff); worlds.push(w); return w; }
const completedReply = (text = "Done.") => ({
  isTerminal: true,
  messages: [{ role: "assistant", stopReason: "stop", content: [{ type: "text", text }] }],
});

test("completed replies add no unsolicited Flow message, including blockers and follow-ups", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "First ticket", "--skill", "implement", "--ticket", "284", "--session", "a"]);
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Other ticket", "--skill", "implement", "--ticket", "285", "--session", "b"]);
  const h = w.host("a");
  await h.emit("before_agent_start", { prompt: "Work on the ticket" });
  await h.emit("agent_end", { isTerminal: false });
  expect(h.sent).toHaveLength(0);
  for (const text of ["Implemented.", "Blocked on credentials.", "Here is why the blocker matters."]) {
    await h.emit("agent_end", completedReply(text));
  }
  expect(h.sent).toEqual([]);
  const resumed = w.host("a");
  await resumed.emit("before_agent_start", { prompt: "Continue" });
  await resumed.emit("agent_end", completedReply("Continued."));
  expect(resumed.sent).toEqual([]);
  const other = w.host("b");
  await other.emit("agent_end", completedReply("Other ticket complete."));
  expect(other.sent).toEqual([]);
  const unbound = w.host("unbound");
  await unbound.emit("agent_end", completedReply());
  expect(unbound.sent).toHaveLength(0);
});


test("historical Flow messages stay out of ordinary-turn model context", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Context isolation", "--skill", "implement", "--session", "context"]);
  const h = w.host("context");
  const start = await h.emit("before_agent_start") as any[];
  const { message: identity } = start.find(result => result?.message?.customType === "vstack-flow-context");
  const presentation = { customType: "vstack-flow", content: "Flow page: http://127.0.0.1:42000/f/historical/", display: true };
  const user = { role: "user", content: presentation.content };
  const assistant = { role: "assistant", content: [{ type: "text", text: "The work is blocked." }] };
  const authoring = { role: "custom", ...identity };
  const other = { role: "custom", customType: "another-extension", content: presentation.content, display: true };
  const kept = [user, assistant, authoring, other];
  const history = [
    user,
    { role: "custom", ...presentation },
    assistant,
    authoring,
    { role: "custom", customType: "vstack-flow", content: "Flow page unavailable: offline", display: true },
    other,
  ];
  const results = await h.emit("context", { messages: history });
  const modelMessages = results.reduce((messages: any, result: any) => result?.messages ?? messages, history);
  expect(modelMessages).toEqual(kept);
});

test("an occupied live endpoint adds no post-reply message or interference", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Offline ticket", "--skill", "implement", "--session", "a"]);
  await w.ok(["host", "stop"]);
  const listener = Bun.serve({ port: Number(w.port), fetch: () => new Response("another program") });
  try {
    const current = await w.ok(["bound", "--session", "a"]);
    expect(current.live.state).toBe("unavailable");
    expect(current).not.toHaveProperty("page");
    const h = w.host("a");
    await h.emit("agent_end", completedReply());
    expect(h.sent).toEqual([]);
    expect((await fetch(`http://127.0.0.1:${w.port}`)).status).toBe(200);
  } finally { listener.stop(true); }
});

test("session and agent bindings keep ticket contributions and hidden authoring context separate", async () => {
  const w = setup();
  const a = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Shared work", "--skill", "wayfinder", "--ticket", "101", "--session", "a"]);
  const b = await w.ok(["open", "--status", "Reviewing the change.", "--flow", a.flow, "--skill", "wayfinder", "--ticket", "102", "--session", "b"]);
  const child = await w.ok(["open", "--status", "Reviewing the change.", "--flow", a.flow, "--skill", "research", "--session", "a", "--agent", "worker-1"]);
  const result = (ref: string) => ({ version: 1, items: [{ kind: "result", ref, shape: "table", title: ref, columns: ["Outcome"], rows: [{ cells: [ref] }] }] });
  const ar = await w.ok(["submit", "--session", "a"], result("first"));
  const br = await w.ok(["submit", "--session", "b"], result("second"));
  await w.ok(["submit", "--session", "a", "--agent", "worker-1"], result("child"));
  const wrong = await w.run(["submit", "--session", "b"], { version: 1, items: [{ ...result("wrong").items[0], revises: ar.refs.first, change: change() }] });
  expect(wrong.code).toBe(1);
  const snapshot = await w.ok(["show", "--flow", a.flow]);
  expect(snapshot.stages.map((s: any) => [s.id, s.results.map((r: any) => r.id)])).toEqual([
    [a.stage, [ar.refs.first]], [b.stage, [br.refs.second]], [child.stage, expect.any(Array)],
  ]);
  expect(snapshot.stages[2].results).toHaveLength(1);
  const h = w.host("a");
  const context = async (host: ReturnType<typeof fakeHost>) => {
    const start = await host.emit("before_agent_start", { prompt: "Continue" }) as any[];
    return start.find(result => result?.message?.customType === "vstack-flow-context").message;
  };
  const first = await context(h);
  expect(first.display).toBe(false);
  expect(first.content).toContain('"--session" "a" "--agent" "main"');
  expect(first.content).toContain(`Your bound Flow is ${a.flow}, Stage ${a.stage}.`);
  h.ctx.sessionManager = { ...h.ctx.sessionManager, getSessionId: () => "b" };
  await h.emit("session_switch");
  const second = await context(h);
  expect(second.content).toContain('"--session" "b" "--agent" "main"');
  expect(second.content).toContain(`Your bound Flow is ${b.flow}, Stage ${b.stage}.`);
  const sub = w.host("a", { kind: "sub", id: "worker-1", name: "vstack-worker", depth: 1, parentId: "Main" });
  const worker = await context(sub);
  expect(worker.display).toBe(false);
  expect(worker.content).toContain('"--session" "a" "--agent" "worker-1"');
  expect(worker.content).toContain(`Your bound Flow is ${a.flow}, Stage ${child.stage}.`);
  expect((await w.ok(["bound", "--session", "a"])).stage).toBe(a.stage);
  expect((await w.ok(["bound", "--session", "a", "--agent", "worker-1"])).stage).toBe(child.stage);
});


function panelUI(h: ReturnType<typeof fakeHost>) {
  h.ctx.mode = "tui";
  h.ctx.hasUI = true;
  const widgets: { key: string; content: any; options: any }[] = [];
  h.ctx.ui.setWidget = (key: string, content: any, options?: any) => { widgets.push({ key, content, options }); };
  h.ctx.ui.custom = async () => { throw new Error("The Flow panel opens no custom dialog"); };
  type Tree = { kind: string; role?: string; text?: string; children: Tree[] };
  const describe = (node: any): Tree => ({ kind: node.kind, ...node.props(), children: node.children().map(describe) });
  const tree = () => {
    const last = widgets.at(-1);
    return last?.content ? describe(last.content({}, {})) : undefined;
  };
  const texts = (node: Tree): string[] => [node.text, ...node.children.flatMap(texts)].filter((text): text is string => text !== undefined);
  const panel = () => {
    const root = tree();
    return root && texts(root).join("\n");
  };
  const shown = () => widgets.filter(widget => widget.content !== undefined).length;
  return { widgets, tree, panel, shown };
}

function holdLookups(h: ReturnType<typeof fakeHost>) {
  const exec = h.pi.exec;
  const held: (() => void)[] = [];
  let finished = 0;
  h.pi.exec = async (...args: any[]) => {
    if (args[1]?.[1] !== "bound") return exec(...args);
    await new Promise<void>(resolve => held.push(resolve));
    try { return await exec(...args); } finally { finished++; }
  };
  return {
    release: (index?: number) => (index === undefined ? held : [held[index]!]).forEach(resolve => resolve()),
    held: () => held.length,
    finished: () => finished,
  };
}

async function until(condition: () => boolean | Promise<boolean>, timeout = 10_000) {
  const end = Date.now() + timeout;
  while (!(await condition())) {
    if (Date.now() > end) throw new Error("Timed out waiting for the Flow panel");
    await Bun.sleep(20);
  }
}

const returnsBefore = (pending: Promise<unknown>, ms = 500) =>
  Promise.race([pending.then(() => "returned"), Bun.sleep(ms).then(() => "held")]);

function flowQuestion(ref: string, again?: string, reason?: string) {
  return {
    ref, short_name: ref, title: `Which ${ref}?`, description: `Choose the ${ref} approach.`,
    brief: decisionBrief(ref, { again: reason }),
    ...(again ? { again } : {}),
    needs: [{ need: `Understand the ${ref} trade-offs.`, kind: "prose" }],
    options: ["Keep", "Change"].map(label => ({
      label, does: `${label} the ${ref} approach.`, gains: [`${label} benefits ${ref}.`], costs: [`${label} costs ${ref}.`],
    })),
  };
}

async function publishQuestions(w: ReturnType<typeof world>, session: string, ...refs: string[]) {
  return w.ok(["submit", "--session", session], { version: 1, items: [{
    kind: "round",
    now: "The fixture offers choices for the picker.",
    questions: refs.map(ref => flowQuestion(ref)),
  }] });
}

function askForm(...ids: string[]) {
  const fields = ids.map(id => `<fieldset><legend>Choose for ${id}</legend>` +
    `<label><input type="radio" name="${id}" value="keep">Keep</label>` +
    `<label><input type="radio" name="${id}" value="change">Change</label></fieldset>`);
  return { html: `<form>${fields.join("")}</form>` };
}

function nativeForms(h: ReturnType<typeof fakeHost>) {
  let dialog!: ReturnType<typeof Promise.withResolvers<unknown>>;
  h.ctx.ui.formDialog = () => (dialog = Promise.withResolvers<unknown>()).promise;
  return async (id: string, input: { html: string }) => {
    const call = { toolName: "ask", toolCallId: id };
    expect(await h.emit("tool_call", { ...call, input })).toEqual([undefined]);
    await h.emit("tool_execution_start", { ...call, args: input });
    const form: Promise<unknown> = h.ctx.ui.formDialog(input.html);
    const settled = form.finally(() => h.emit("tool_execution_end", { ...call, isError: false }));
    const { resolve, reject } = dialog;
    return { call, settled, fail: reject, close: (value?: unknown) => { resolve(value); return settled; } };
  };
}

test("a published quiz opens an optional picker but cannot share it with a decision", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Checking a draft.", "--goal", "Learn to publish.", "--title", "Practice", "--skill", "teach", "--session", "practice"]);
  const decision = await publishQuestions(w, "practice", "release");
  const sent = await w.ok(["submit", "--session", "practice"], { version: 1, items: [{
    kind: "result", shape: "quiz", title: "Practice", questions: [
      { ref: "sum", prompt: "Two plus two?", answer: { number: 4 }, explanation: "Two pairs." },
      { ref: "safe", prompt: "Who can approve?", choices: [{ ref: "me", label: "You" }, { ref: "agent", label: "The agent" }], answer: { choice: "me" }, explanation: "Only you." },
    ],
  }] });
  const h = w.host("practice");
  panelUI(h);
  const { html } = sent.quizzes[0];
  expect(html).toMatch(/you can skip/i);
  const fields = parseHtmlForm(html).fields;
  expect(fields.map(f => f.kind)).toEqual(["text", "choice"]);
  const mixed = html.replace("</form>", decision.ask.html);
  expect(await h.emit("tool_call", { toolName: "ask", toolCallId: "mixed", input: { html: mixed } }))
    .toEqual([{ block: true, reason: expect.stringContaining("mix") }]);
  const form = await nativeForms(h)("quiz", { html });
  await until(async () => (await w.ok(["target", "--session", "practice"])).target.endsWith(`#${fields[0]!.name}`));
  await form.close();
  const snapshot = await w.ok(["show", "--flow", opened.flow]);
  expect(snapshot.stages[0].open_questions).toBe(1);
  expect(snapshot.learning.attempts).toEqual([]);
});

test("overlapping native asks keep the Flow link and presence on the earliest unsettled call", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Overlapping asks", "--skill", "implement", "--session", "overlap"]);
  const receipt = await publishQuestions(w, "overlap", "first", "second");
  const h = w.host("overlap");
  const ui = panelUI(h);
  let presented: string | undefined;
  let tail = Promise.resolve();
  const forms = new Map<string, ReturnType<typeof Promise.withResolvers<void>>>();
  h.ctx.ui.formDialog = (html: string) => {
    const form = Promise.withResolvers<void>();
    forms.set(html, form);
    return tail = tail.then(() => {
      presented = html;
      return form.promise;
    });
  };
  await h.emit("session_start");
  const lookups = holdLookups(h);
  const start = async (ref: string) => {
    const input = askForm(receipt.refs[ref]);
    const call = { toolName: "ask", toolCallId: ref };
    expect(await h.emit("tool_call", { ...call, input })).toEqual([undefined]);
    await h.emit("tool_execution_start", { ...call, args: input });
    const settled = h.ctx.ui.formDialog(input.html).finally(() => h.emit("tool_execution_end", { ...call, isError: false }));
    return { ...input, settled };
  };
  const first = await start("first");
  const firstUrl = `${opened.live.url}#${receipt.refs.first}`;
  const secondUrl = `${opened.live.url}#${receipt.refs.second}`;
  const target = () => w.ok(["target", "--session", "overlap"]);
  let second: Awaited<ReturnType<typeof start>> | undefined;
  try {
    await until(() => lookups.held() === 1);
    lookups.release(0);
    await until(() => ui.panel()?.includes(firstUrl) ?? false);
    await until(async () => (await target()).target === firstUrl);
    second = await start("second");
    expect(lookups.held()).toBe(1);
    expect(presented).toBe(first.html);
    expect(await target()).toMatchObject({ target: firstUrl, picker: expect.any(String) });
    expect(ui.panel()).toContain(firstUrl);
    forms.get(first.html)!.resolve();
    await first.settled;
    expect(presented).toBe(second.html);
    await until(() => lookups.held() === 2);
    lookups.release(1);
    await until(() => ui.panel()?.includes(secondUrl) ?? false);
    await until(async () => (await target()).target === secondUrl);
  } finally {
    for (const form of forms.values()) form.resolve();
    await Promise.all([first.settled, second?.settled]);
    lookups.release();
  }
  expect(ui.panel()).toBeUndefined();
  await until(async () => (await target()).picker === null);
});

test.each(["cancelled", "failed"])("a queued ask takes over after a %s Ratchet dialog", async outcome => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Ratchet then ask", "--skill", "tune-llm-flow", "--session", "ratchet-overlap"]);
  const receipt = await publishQuestions(w, "ratchet-overlap", "next");
  const h = w.host("ratchet-overlap");
  const ui = panelUI(h);
  const approval = Promise.withResolvers<undefined>();
  const form = Promise.withResolvers<undefined>();
  let formPresented = false;
  h.ctx.ui.askDialog = () => approval.promise;
  h.ctx.ui.formDialog = async () => {
    await approval.promise.catch(() => {});
    formPresented = true;
    return form.promise;
  };
  await h.emit("session_start");
  const lookups = holdLookups(h);
  const approvalResult = h.ctx.ui.askDialog([{ id: "approval", question: "Approve?", options: [{ label: "Approve" }] }]);
  void approvalResult.catch(() => {});
  const stageUrl = `${opened.live.url}#${opened.stage}`;
  const questionUrl = `${opened.live.url}#${receipt.refs.next}`;
  const target = () => w.ok(["target", "--session", "ratchet-overlap"]);
  let formResult: Promise<unknown> | undefined;
  try {
    await until(() => lookups.held() === 1);
    lookups.release(0);
    await until(() => ui.panel()?.includes(stageUrl) ?? false);
    await until(async () => (await target()).picker !== null);
    const before = await target();
    expect(before.target).toBe(stageUrl);
    const call = { toolName: "ask", toolCallId: "queued", input: { html: receipt.ask.html } };
    expect(await h.emit("tool_call", call)).toEqual([undefined]);
    await h.emit("tool_execution_start", { ...call, args: call.input });
    formResult = h.ctx.ui.formDialog(call.input.html).finally(() => h.emit("tool_execution_end", { ...call, isError: false }));
    expect(formPresented).toBe(false);
    expect(ui.panel()).toContain(stageUrl);
    expect(await target()).toMatchObject({ target: stageUrl, picker: before.picker });
    expect(lookups.held()).toBe(1);
    if (outcome === "failed") {
      approval.reject(new Error("Ratchet dialog failed"));
      await expect(approvalResult).rejects.toThrow("Ratchet dialog failed");
    } else {
      approval.resolve(undefined);
      expect(await approvalResult).toBeUndefined();
    }
    await until(() => formPresented && lookups.held() === 2);
    lookups.release(1);
    await until(() => ui.panel()?.includes(questionUrl) ?? false);
    await until(async () => (await target()).target === questionUrl);
    expect((await target()).picker).not.toBe(before.picker);
  } finally {
    approval.resolve(undefined);
    form.resolve(undefined);
    await Promise.allSettled([approvalResult, formResult]);
    lookups.release();
  }
  expect(ui.panel()).toBeUndefined();
  await until(async () => (await target()).picker === null);
});

test("a renamed Flow control is refused before omp's synthetic start can show a panel or presence", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Guarded handoff", "--skill", "implement", "--session", "strict"]);
  const receipt = await publishQuestions(w, "strict", "first");
  const h = w.host("strict");
  const ui = panelUI(h);
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const call = { toolName: "ask", toolCallId: "renamed" };
  const args = { html: receipt.ask.html.replaceAll(`name="${receipt.refs.first}"`, 'name="renamed"') };
  expect(await h.emit("tool_call", { ...call, input: args })).toEqual([{
    block: true, reason: expect.stringMatching(/"renamed".*not a published question.*publish the round.*ask\.html.*again/is),
  }]);
  const lookups = h.execCalls.length;
  await h.emit("tool_execution_start", { ...call, args });
  expect(ui.widgets).toEqual([]);
  expect(h.execCalls).toHaveLength(lookups);
  expect(await (await fetch(new URL("presence", opened.live.url))).json()).toEqual({ presences: [] });
  await h.emit("tool_execution_end", { ...call, isError: true });
  expect(ui.widgets).toEqual([]);

  const valid = { html: receipt.ask.html };
  const validForm = await openForm(call.toolCallId, valid);
  await until(() => ui.panel() !== undefined);
  expect(ui.panel()).toContain(`<${opened.live.url}#${receipt.refs.first}>`);
  await validForm.close();
  expect(ui.panel()).toBeUndefined();
});

test("the guard counts a published question's fields as omp's own ask parser does", async () => {
  const w = setup(true);
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Repeated controls", "--skill", "implement", "--session", "duplicates"]);
  const receipt = await publishQuestions(w, "duplicates", "first");
  const h = w.host("duplicates");
  panelUI(h);
  const name = receipt.refs.first;
  const call = (html: string) => h.emit("tool_call", { toolName: "ask", toolCallId: "duplicate", input: { html } });
  const append = (extra: string) => receipt.ask.html.replace("</form>", `${extra}</form>`);
  const forms = [
    receipt.ask.html,
    append(`<input type="text" name="${name}" value="extra">`),
    append(`<input type="checkbox" name="${name}" value="extra">`),
    receipt.ask.html.replace("</legend>", `<input type="text" name="${name}"></legend>`),
    append(`<fieldset><fieldset><legend><input type="text" name="${name}"></legend></fieldset></fieldset>`),
    append(`<pre><input type="text" name="${name}"></pre>`),
    append(`<input type="submit" name="${name}"><INPUT TYPE="RESET" name="${name}">`),
    append(`<template><input type="text" name="${name}"></template><noscript><select name="${name}"></select></noscript>`),
    append(`<table><tr><th>Header</th></tr><tr><td><input type="text" name="${name}"></td></tr></table>`),
    append(`<ul><li><input type="text" name="${name}"></li></ul>`),
    receipt.ask.html.replace("<form>", "").replace("</form>", "").replace("</legend>", `<input type="text" name="${name}"></legend>`),
    `<input type="text" name="${name}">`,
  ];
  const duplicates = forms.map(html => {
    const fields = parseHtmlForm(html).fields.map(field => field.name);
    return new Set(fields).size < fields.length;
  });
  expect(duplicates).toEqual([false, true, true, false, true, false, false, false, true, true, false, false]);
  for (const [index, html] of forms.entries()) {
    expect(await call(html)).toEqual([duplicates[index]
      ? { block: true, reason: expect.stringContaining(`"${name}": more than one field uses this name`) }
      : undefined]);
  }
});

test("hidden controls are refused even beside a visible askable question with the same name", async () => {
  const w = setup(true);
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Hidden controls", "--skill", "implement", "--session", "hidden"]);
  const receipt = await publishQuestions(w, "hidden", "visible");
  const h = w.host("hidden");
  panelUI(h);
  for (const name of ["hidden-extra", receipt.refs.visible]) {
    const html = receipt.ask.html.replace("</form>", `<input type="hidden" name="${name}" value="A. Keep"></form>`);
    const result = await h.emit("tool_call", { toolName: "ask", toolCallId: name, input: { html } });
    expect(result).toEqual([{
      block: true, reason: expect.stringContaining(`"${name}": hidden controls are not permitted`),
    }]);
  }
});

test("a nameless hidden input is refused beside a visible askable question", async () => {
  const w = setup(true);
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Nameless controls", "--skill", "implement", "--session", "hidden"]);
  const receipt = await publishQuestions(w, "hidden", "visible");
  const h = w.host("hidden");
  panelUI(h);
  const call = (extra: string) => h.emit("tool_call", { toolName: "ask", toolCallId: "nameless", input: {
    html: receipt.ask.html.replace("</form>", `${extra}</form>`),
  } });
  expect(await call("<!-- <input type=hidden> -->")).toEqual([undefined]);
  for (const input of ["<input type=hidden>", '<INPUT TyPe="HIDDEN" name="">']) {
    expect(await call(input)).toEqual([{
      block: true, reason: expect.stringContaining("unnamed input: hidden controls are not permitted"),
    }]);
  }
});

test.each([
  ["hidden", "<input type=hidden>", "hidden controls are not permitted"],
  ["duplicate", '<input type=text name="QUESTION">', "more than one field uses this name"],
  ["empty", "", "the form has no controls"],
])("a Flow read fault does not admit a %s form", async (kind, extra, reason) => {
  const w = setup(true);
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Malformed form", "--skill", "implement", "--session", "fault"]);
  const receipt = await publishQuestions(w, "fault", "first");
  const h = w.host("fault");
  const exec = h.pi.exec;
  h.pi.exec = async (...args: any[]) => args[1][1] === "ask-status"
    ? { code: 1, stdout: "", stderr: "fixture read failed", killed: false }
    : exec(...args);
  const ui = panelUI(h);
  await h.emit("session_start");
  const html = kind === "empty" ? "<form></form>" :
    receipt.ask.html.replace("</form>", `${extra.replace("QUESTION", receipt.refs.first)}</form>`);
  expect(await h.emit("tool_call", { toolName: "ask", toolCallId: kind, input: { html } })).toEqual([{
    block: true, reason: expect.stringContaining(reason),
  }]);
  expect(ui.widgets).toEqual([]);
});

test("a read fault on a current receipt shows the read error for the native form's lifetime", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Failed read", "--skill", "implement", "--session", "broken"]);
  const receipt = await publishQuestions(w, "broken", "recovery");
  const current = await w.ok(["ask-status", "--session", "broken", receipt.refs.recovery]);
  expect(current.refusals).toEqual([]);
  const h = w.host("broken");
  const ui = panelUI(h);
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const exec = h.pi.exec;
  const error = "could not read the stored Flow for this question";
  h.pi.exec = async (...args: any[]) => args[1][1] === "ask-status"
    ? { code: 1, stdout: "", stderr: error, killed: false }
    : exec(...args);
  const form = await openForm("recovery", { html: receipt.ask.html });
  await until(() => ui.panel() !== undefined);
  expect(ui.panel()).toContain(error);
  await form.close();
  expect(ui.panel()).toBeUndefined();
});

test.each(["stock", "read fault", "Ask card"])("Eval only shows the panel when its checked picker opens (%s)", async route => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Eval question", "--skill", "implement", "--session", "eval-picker"]);
  const receipt = await publishQuestions(w, "eval-picker", "first");
  const h = w.host("eval-picker");
  const ui = panelUI(h);
  const error = "injected failure reading ask status";
  const exec = h.pi.exec;
  const failedRead = route === "read fault";
  if (failedRead) {
    h.pi.exec = async (...args: any[]) => args[1][1] === "ask-status"
      ? { code: 1, stdout: "", stderr: error, killed: false }
      : exec(...args);
  }
  const form = Promise.withResolvers<string>();
  const presented: string[] = [];
  const view = perExtensionView(h, { formDialog: (shown: string) => { presented.push(shown); return form.promise; } });
  await h.emit("before_agent_start");
  const html = receipt.ask.html;
  const check = async (toolCallId: string) => {
    const [outcome] = await h.emit("tool_call", { toolName: "ask", toolCallId, parentToolCallId: "eval", input: { html } }) as [{ input: { html: string } }];
    expect(outcome.input.html).toStartWith(html);
    return outcome.input.html;
  };
  const lookups = () => h.execCalls.filter(({ args }) => args[1] === "bound").length;
  const before = lookups();
  // Another extension can refuse the call without a tool_result or a dialog.
  const vetoed = await check("vetoed");
  expect(ui.widgets).toEqual([]);
  expect(lookups()).toBe(before);
  // A form with the receipt's html that no checked call opened is not that call's picker.
  const execs = h.execCalls.length;
  void h.ctx.ui.formDialog(html);
  await Bun.sleep(200);
  expect(h.execCalls).toHaveLength(execs);
  expect(ui.widgets).toEqual([]);
  const retry = await check("retry");
  expect(retry).not.toBe(vetoed);
  expect(ui.widgets).toEqual([]);
  const settle = route === "Ask card"
    ? Reflect.get(view.sharedUi, Symbol.for("vstack.flow-page.ask-dialog"))({
        html, toolCallId: "retry", signal: new AbortController().signal,
      })
    : () => form.resolve("closed");
  const picker = route === "Ask card" ? undefined : h.ctx.ui.formDialog(retry);
  const body = failedRead ? error : `<${opened.live.url}#${receipt.refs.first}>`;
  await until(() => ui.panel()?.includes(body) === true, 2000);
  await waitPresence(opened.live.url, 1);
  settle();
  if (picker) expect(await picker).toBe("closed");
  expect(presented).toEqual(picker ? [html, html] : [html]);
  expect(ui.panel()).toBeUndefined();
  expect(ui.shown()).toBe(1);
  await waitPresence(opened.live.url, 0);
});

test("a guard check that completes after cleanup cannot give an old call a Flow panel", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Interrupted check", "--skill", "implement", "--session", "old-check"]);
  const receipt = await publishQuestions(w, "old-check", "first");
  const h = w.host("old-check");
  const ui = panelUI(h);
  const result = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const exec = h.pi.exec;
  h.pi.exec = async (...args: any[]) => {
    if (args[1][1] === "ask-status") {
      entered.resolve();
      await result.promise;
    }
    return exec(...args);
  };
  const call = { toolName: "ask", toolCallId: "old-check" };
  const input = { html: receipt.ask.html };
  const checking = h.emit("tool_call", { ...call, input });
  await entered.promise;
  await h.emit("agent_end");
  result.resolve();
  await checking;
  await h.emit("tool_execution_start", { ...call, args: input });
  expect(h.execCalls.map(({ args }) => args[1])).toEqual(["ask-status"]);
  expect(ui.widgets).toEqual([]);
  expect(await waitPresence(opened.live.url, 0)).toEqual([]);
});

test("the bound Stage accepts only the latest unretired questions with no recorded answer", async () => {
  const w = setup(true);
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Strict Stage", "--skill", "implement", "--session", "strict"]);
  const first = await publishQuestions(w, "strict", "pending", "settled", "timed", "old");
  const parallel = await w.ok(["open", "--status", "Reviewing the change.", "--flow", opened.flow, "--skill", "implement", "--session", "parallel"]);
  const other = await publishQuestions(w, "parallel", "foreign");
  const submit = (...items: unknown[]) => w.ok(["submit", "--session", "strict"], { version: 1, items });
  await submit(
    { kind: "answer", question: first.refs.settled, response: { status: "answered", picks: ["A"] } },
    { kind: "answer", question: first.refs.timed, response: { status: "timed-out", picks: ["A"] } },
  );
  await submit(
    { kind: "round", now: "The picker still needs an answer.", questions: [flowQuestion("newer", first.refs.old, "The earlier question has no recorded answer.")] },
  );
  const h = w.host("strict");
  panelUI(h);
  const call = (html: string) => h.emit("tool_call", { toolName: "ask", toolCallId: "case", input: { html } });
  const refuse = async (html: string, ...reasons: string[]) => {
    const [outcome] = await call(html) as [{ block?: boolean; reason?: string }];
    expect(outcome?.block).toBe(true);
    for (const reason of [...reasons, "Publish the round", "ask.html", "again"]) expect(outcome.reason).toContain(reason);
  };
  const { pending, settled, timed, old } = first.refs;
  await refuse(askForm(other.refs.foreign, settled, old).html,
    `"${other.refs.foreign}": belongs to Stage ${parallel.stage}, not the bound Stage ${opened.stage}`,
    `"${settled}": already has a recorded answer`, `"${old}": superseded by a re-ask`);
  await refuse(askForm(pending, "--extra", "extra-two").html,
    '"--extra": not a published question', '"extra-two": not a published question');
  await refuse("<form><p>Pick nothing</p></form>", "the form has no controls");
  await refuse(askForm(timed).html, `"${timed}": already has a recorded answer`);
  const reasked = await submit({ kind: "round", now: "The picker still needs an answer.", questions: [flowQuestion("after-timeout", timed, "The earlier picker timed out without an answer.")] });
  expect(await call(reasked.ask.html)).toEqual([undefined]);
  expect(await call(reasked.ask.html.replace("A. Keep", "Changed value"))).toEqual([undefined]);

  const last = await publishQuestions(w, "strict", "retiring");
  const current = await w.ok(["show", "--flow", opened.flow]);
  const questions = current.stages.find((stage: { id: string }) => stage.id === opened.stage).questions;
  await submit({ kind: "stage", state: "finished", result: "Review complete.", meaning: ["Keep the settled choice."],
    retire: questions.filter((q: { open: boolean }) => q.open).map((q: { id: string }) => ({ question: q.id, reason: "Stopped work." })) });
  await refuse(last.ask.html, `"${last.refs.retiring}": question is retired`);
});

test("the guard checks receipt and unknown controls while the Local Flow host stays stopped", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Hostless read", "--skill", "implement", "--session", "hostless"]);
  const receipt = await publishQuestions(w, "hostless", "hostless");
  await w.ok(["host", "stop"]);
  const h = w.host("hostless");
  panelUI(h);
  const call = { toolName: "ask", toolCallId: "hostless" };
  expect(await h.emit("tool_call", { ...call, input: { html: receipt.ask.html } })).toEqual([undefined]);
  expect(await h.emit("tool_call", { ...call, input: askForm("unknown") })).toEqual([{
    block: true, reason: expect.stringContaining('"unknown": not a published question'),
  }]);
  const listener = Bun.listen({ hostname: "127.0.0.1", port: Number(w.port), socket: { data() {} } });
  listener.stop(true);
});

test("an eval refusal without execution events does not keep a stale denial across turns", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Eval refusal", "--skill", "implement", "--session", "eval"]);
  const first = await publishQuestions(w, "eval", "first");
  const h = w.host("eval");
  const ui = panelUI(h);
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const id = { toolName: "ask", toolCallId: "eval-id" };
  expect(await h.emit("tool_call", { ...id, parentToolCallId: "eval", input: askForm("unpublished") })).toEqual([{
    block: true, reason: expect.stringContaining('"unpublished": not a published question'),
  }]);
  await h.emit("agent_end");
  const args = { html: first.ask.html };
  const form = await openForm(id.toolCallId, args);
  await until(() => ui.panel() !== undefined);
  expect(ui.panel()).toContain(`<${opened.live.url}#${first.refs.first}>`);
  await form.close();
  expect(ui.panel()).toBeUndefined();

  const retry = { ...id, toolCallId: "lost-picker" };
  for (const isError of [true, false]) {
    const pending = await openForm(retry.toolCallId, args);
    await until(() => ui.panel() !== undefined);
    await h.emit("tool_execution_end", { ...retry, isError });
    await pending.close();
    expect(ui.panel()).toBeUndefined();
  }
});

test("an HTML ask links the Flow panel to the question named by its first control", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "HTML ask", "--skill", "implement", "--session", "html"]);
  const receipt = await publishQuestions(w, "html", "first");
  const h = w.host("html");
  const ui = panelUI(h);
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const form = await openForm("html", askForm(receipt.refs.first));
  await until(() => ui.panel() !== undefined);
  expect(ui.panel()).toContain(`<${opened.live.url}#${receipt.refs.first}>`);
  await form.close();
});

test("an ordinary ask links to its receipt question rather than the newest Stage", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Asked ticket", "--skill", "implement", "--session", "asked"]);
  const receipt = await publishQuestions(w, "asked", "asked");
  await w.ok(["open", "--status", "Reviewing the change.", "--flow", opened.flow, "--skill", "implement", "--session", "parallel"]);
  await publishQuestions(w, "parallel", "other");
  const current = await w.ok(["bound", "--session", "asked"]);
  expect(current.live).toMatchObject({ state: "serving" });
  const h = w.host("asked");
  const ui = panelUI(h);
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const input = askForm(receipt.refs.asked);
  const form = await openForm("targeted", input);
  await until(() => ui.panel() !== undefined);
  expect(ui.panel()).toContain(`<${current.live.url}#${receipt.ask.questions[0].id}>`);
  expect(input).toEqual(askForm(receipt.refs.asked));
  expect(h.sent).toEqual([]);
  expect(h.saved).toEqual([]);
  await form.close();
  expect(ui.panel()).toBeUndefined();
});

test("a multi-question picker links to its first asked question, not the first or newest published question", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Ordered questions", "--skill", "implement", "--session", "ordered"]);
  await publishQuestions(w, "ordered", "earlier");
  const receipt = await publishQuestions(w, "ordered", "first", "second");
  const current = await w.ok(["bound", "--session", "ordered"]);
  expect(current.live).toMatchObject({ state: "serving" });
  const h = w.host("ordered");
  const ui = panelUI(h);
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const ids = [receipt.refs.first, receipt.refs.second];
  for (const [first, second] of [ids, ids.toReversed()]) {
    const form = await openForm("multi", askForm(first, second));
    await until(() => ui.panel() !== undefined);
    expect(ui.panel()).toContain(`<${current.live.url}#${first}>`);
    expect(ui.panel()).not.toContain(`#${second}`);
    await form.close();
    expect(ui.panel()).toBeUndefined();
  }
});

test("a stray ask execution event shows no panel without a guarded native form", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Stray start", "--skill", "implement", "--session", "stray"]);
  const h = w.host("stray");
  const ui = panelUI(h);
  await h.emit("session_start");
  const before = h.execCalls.length;
  await h.emit("tool_execution_start", { toolName: "ask", toolCallId: "stray", args: askForm("unrelated") });
  expect(h.execCalls).toHaveLength(before);
  expect(ui.widgets).toEqual([]);
});

async function waitPresence(url: string, count: number) {
  const deadline = Date.now() + 10_000;
  let rows: any[] = [];
  do {
    rows = (await (await fetch(new URL("presence", url))).json() as { presences: any[] }).presences;
    if (rows.length === count) return rows;
    await Bun.sleep(20);
  } while (Date.now() < deadline);
  expect(rows).toHaveLength(count);
  return rows;
}

test.each([false, true])("only a checked card can move its own live picker (Eval: %s)", async nested => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Follow a card", "--skill", "implement", "--session", "move"]);
  const previous = await publishQuestions(w, "move", "outside");
  const { ask, refs } = await publishQuestions(w, "move", "first", "second");
  const h = w.host("move");
  const ui = panelUI(h);
  const { sharedUi } = perExtensionView(h, { formDialog: async () => undefined });
  await h.emit("session_start");
  const call = { toolName: "ask", toolCallId: "moving-card", ...(nested ? { parentToolCallId: "eval" } : {}) };
  await h.emit("tool_call", { ...call, input: { html: ask.html } });
  const close = Reflect.get(sharedUi, Symbol.for("vstack.flow-page.ask-dialog"))({
    html: ask.html, toolCallId: call.toolCallId, signal: new AbortController().signal,
  });
  const report = Reflect.get(sharedUi, Symbol.for("vstack.flow-page.ask-move"));
  const move = (question: string, sequence: number) => report({ toolCallId: call.toolCallId, question, sequence });
  move(refs.first, 1);
  if (!nested) {
    expect(ui.panel()).toBeUndefined();
    await h.emit("tool_execution_start", call);
  }
  const presence = async () => (await waitPresence(opened.live.url, 1))[0];
  await until(async () => (await presence()).question === refs.first);
  const lease = await presence();
  move(refs.second, 3);
  await until(async () => (await presence()).question === refs.second);
  move(refs.first, 3);
  move(refs.first, 2);
  move(previous.refs.outside, 4);
  report({ toolCallId: "another", question: refs.first, sequence: 4 });
  expect(await presence()).toEqual({ ...lease, question: refs.second, sequence: 3 });
  move(refs.first, 4);
  await until(async () => (await presence()).sequence === 4);
  expect(await presence()).toEqual({ ...lease, question: refs.first, sequence: 4 });
  expect(ui.panel()).toBe(`<${opened.live.url}#${refs.first}>`);
  if (nested) close();
  else await h.emit("tool_execution_end", call);
  await waitPresence(opened.live.url, 0);
  expect(ui.panel()).toBeUndefined();
});

test("a renewed picker still names the question on screen after the host restarts", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Restart the host", "--skill", "implement", "--session", "renew"]);
  const { ask, refs } = await publishQuestions(w, "renew", "first", "second");
  const h = w.host("renew");
  panelUI(h);
  const { sharedUi } = perExtensionView(h, { formDialog: async () => undefined });
  await h.emit("session_start");
  const call = { toolName: "ask", toolCallId: "renewed-card" };
  await h.emit("tool_call", { ...call, input: { html: ask.html } });
  await h.emit("tool_execution_start", call);
  Reflect.get(sharedUi, Symbol.for("vstack.flow-page.ask-move"))({ toolCallId: call.toolCallId, question: refs.second, sequence: 2 });
  const presence = async () => (await waitPresence(opened.live.url, 1))[0];
  await until(async () => (await presence()).question === refs.second);
  await w.ok(["host", "stop"]);
  await w.ok(["bound", "--session", "renew"]);
  await until(async () => (await waitPresence(opened.live.url, 1).catch(() => []))[0]?.question === refs.second, 20_000);
  expect((await w.ok(["target", "--session", "renew"])).target).toEndWith(`#${refs.second}`);
  await h.emit("tool_execution_end", call);
  await waitPresence(opened.live.url, 0);
}, 40_000);

test("an ask drawn without formDialog shows only the Flow URL until execution ends", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Ask card", "--skill", "implement", "--session", "card"]);
  const receipt = await publishQuestions(w, "card", "first", "second");
  const h = w.host("card");
  const ui = panelUI(h);
  await h.emit("session_start");
  const call = { toolName: "ask", toolCallId: "card-call" };
  const input = { html: receipt.ask.html };
  const target = () => w.ok(["target", "--session", "card"]);
  const questionUrl = `${opened.live.url}#${receipt.refs.first}`;
  expect(await h.emit("tool_call", { ...call, input })).toEqual([undefined]);
  expect(ui.panel()).toBeUndefined();
  await h.emit("tool_execution_start", { ...call, args: input });
  await until(() => ui.panel() !== undefined);
  expect(ui.tree()).toEqual({
    kind: "col", role: "omp.btw.note", children: [
      { kind: "md", role: "vstack.flow-panel.body", text: `<${questionUrl}>`, children: [] },
    ],
  });
  expect(ui.widgets.filter(widget => widget.content).map(widget => widget.options)).toEqual([{ placement: "aboveEditor" }]);
  expect(await waitPresence(opened.live.url, 1)).toMatchObject([{ session: "card", questions: [receipt.refs.first, receipt.refs.second] }]);
  expect(await target()).toMatchObject({ target: questionUrl, picker: expect.any(String) });
  await h.emit("tool_result", { ...call, isError: false });
  expect(ui.panel()).toBe(`<${questionUrl}>`);
  expect(await target()).toMatchObject({ target: questionUrl, picker: expect.any(String) });
  await h.emit("tool_execution_end", { ...call, isError: false });
  expect(ui.panel()).toBeUndefined();
  await waitPresence(opened.live.url, 0);
  expect(await target()).toMatchObject({ target: `${opened.live.url}#${opened.stage}`, picker: null });
  expect(h.sent).toEqual([]);
  expect(h.saved).toEqual([]);
});

/** omp 19.3.0's handler ui: a per-extension proxy view over a child of the shared ui object, which alone holds the dialogs. */
function perExtensionView(h: ReturnType<typeof fakeHost>, shared: Record<string, unknown> = {}) {
  const sharedUi = new Proxy(shared, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const view = Object.create(sharedUi, Object.getOwnPropertyDescriptors(h.ctx.ui));
  h.ctx.ui = new Proxy(view, { get: (target, key) => Reflect.get(target, key, target) });
  return { shared, sharedUi };
}

test("Ratchet's approval on omp 19.3.0's per-extension ui view shows the Flow panel for the bound Stage", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Ratchet view", "--skill", "tune-llm-flow", "--session", "view"]);
  const h = w.host("view");
  const ui = panelUI(h);
  let finish!: (value: unknown) => void;
  const { sharedUi } = perExtensionView(h, { askDialog: async () => new Promise(resolve => { finish = resolve; }) });
  await h.emit("session_start");
  await h.emit("before_agent_start");
  const stageUrl = `${opened.live.url}#${opened.stage}`;
  const answer = { kind: "submit", results: [] };
  const pending = (sharedUi as any).askDialog([{ id: "approval", question: "Approve?", options: [{ label: "Approve" }] }]);
  await until(() => ui.panel()?.includes(`<${stageUrl}>`) ?? false);
  expect(ui.panel()).toBe(`<${stageUrl}>`);
  expect(await waitPresence(opened.live.url, 1)).toMatchObject([{ session: "view", questions: [] }]);
  finish(answer);
  expect(await pending).toBe(answer);
  expect(ui.panel()).toBeUndefined();
  await waitPresence(opened.live.url, 0);
  expect(h.uiCalls.filter(call => call.method === "notify")).toEqual([]);
});

test("a ui with no askDialog to wrap warns once per session and leaves the session's dialogs alone", async () => {
  const w = setup(true);
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "No dialog", "--skill", "tune-llm-flow", "--session", "bare-a"]);
  const h = w.host("bare-a");
  panelUI(h);
  const { shared } = perExtensionView(h);
  const warnings = () => h.uiCalls.filter(call => call.method === "notify");
  await h.emit("session_start");
  await h.emit("before_agent_start");
  await h.emit("before_agent_start");
  expect(warnings()).toEqual([{ method: "notify", args: [expect.stringMatching(/Ratchet.*no Flow panel.*askDialog/is), "warning"] }]);
  expect(Object.keys(shared)).toEqual([]);
  h.ctx.sessionManager = { ...h.ctx.sessionManager, getSessionId: () => "bare-b" };
  await h.emit("session_switch");
  await h.emit("before_agent_start");
  expect(warnings()).toHaveLength(2);
});

test("a bound ask shows the Flow panel above the composer while it runs, without holding the picker", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Question handoff", "--skill", "implement", "--session", "panel"]);
  const receipt = await publishQuestions(w, "panel", "first", "second");
  const current = await w.ok(["bound", "--session", "panel"]);
  expect(current.live).toMatchObject({ state: "serving" });
  const h = w.host("panel");
  const ui = panelUI(h);
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const lookups = holdLookups(h);
  const input = { html: receipt.ask.html };
  const pending = openForm("ask-1", input);
  expect(await returnsBefore(pending)).toBe("returned");
  const form = await pending;
  expect(ui.panel()).toBeUndefined();
  await until(() => lookups.held() === 1);
  lookups.release();
  await until(() => ui.panel() !== undefined);
  expect(ui.tree()?.role).toBe("omp.btw.note");
  expect(ui.panel()).toBe(`<${current.live.url}#${receipt.refs.first}>`);
  const panel = ui.panel()!;
  expect(panel).not.toContain("Enter or Esc");
  expect(ui.widgets.filter(widget => widget.content).map(widget => widget.options)).toEqual([{ placement: "aboveEditor" }]);
  await form.close();
  expect(ui.panel()).toBeUndefined();
  expect(new Set(ui.widgets.map(widget => widget.key)).size).toBe(1);
  expect(input).toEqual({ html: receipt.ask.html });
  expect(h.sent).toEqual([]);
  expect(h.saved).toEqual([]);
});

test("a native ask owns the Flow panel and presence from its call's start to its end, not its form", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Native form", "--skill", "implement", "--session", "native"]);
  const receipt = await publishQuestions(w, "native", "first", "second");
  const h = w.host("native");
  const ui = panelUI(h);
  let submit!: () => void;
  h.ctx.ui.formDialog = () => new Promise<void>(resolve => { submit = resolve; });
  await h.emit("session_start");

  const target = () => w.ok(["target", "--session", "native"]);
  const stageUrl = `${opened.live.url}#${opened.stage}`;
  const questionUrl = `${opened.live.url}#${receipt.refs.first}`;
  const call = { toolName: "ask", toolCallId: "native-form" };
  const args = { html: receipt.ask.html };

  const history = h.ctx.ui.formDialog(args.html);
  await Bun.sleep(300);
  expect(await target()).toMatchObject({ target: stageUrl, picker: null });
  expect(ui.shown()).toBe(0);
  submit();
  await history;

  expect(await h.emit("tool_call", { ...call, input: args })).toEqual([undefined]);
  await Bun.sleep(300);
  expect(ui.shown()).toBe(0);
  await h.emit("tool_execution_start", { ...call, args });
  await until(() => ui.panel()?.includes(questionUrl) ?? false);
  expect(await waitPresence(opened.live.url, 1)).toMatchObject([{ session: "native", questions: [receipt.refs.first, receipt.refs.second] }]);

  const pending = h.ctx.ui.formDialog(args.html);
  submit();
  await pending;
  expect(ui.panel()).toContain(questionUrl);
  expect(await target()).toMatchObject({ target: questionUrl });

  await h.emit("tool_execution_end", { ...call, isError: false });
  expect(ui.panel()).toBeUndefined();
  await waitPresence(opened.live.url, 0);
  expect(await target()).toMatchObject({ target: stageUrl, picker: null });
});

test("a picker that closes before its link lookup finishes leaves no panel behind", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Fast answer", "--skill", "implement", "--session", "fast"]);
  const receipt = await publishQuestions(w, "fast", "first");
  const h = w.host("fast");
  const ui = panelUI(h);
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const lookups = holdLookups(h);
  const form = await openForm("fast", { html: receipt.ask.html });
  await form.close();
  lookups.release();
  await until(() => lookups.finished() === 1);
  await Bun.sleep(100);
  expect(ui.shown()).toBe(0);
  expect(ui.panel()).toBeUndefined();
});

test("a late lookup from a closed picker never replaces the panel of a call that reuses its id", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Old Flow", "--skill", "implement", "--session", "reuse-a"]);
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "New Flow", "--skill", "implement", "--session", "reuse-b"]);
  const a = await publishQuestions(w, "reuse-a", "first");
  const b = await publishQuestions(w, "reuse-b", "first");
  const old = await w.ok(["bound", "--session", "reuse-a"]);
  const current = await w.ok(["bound", "--session", "reuse-b"]);
  expect(old.live).toMatchObject({ state: "serving" });
  expect(current.live).toMatchObject({ state: "serving" });
  const h = w.host("reuse-a");
  const ui = panelUI(h);
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const lookups = holdLookups(h);
  const first = await openForm("same", { html: a.ask.html });
  await first.close();
  h.ctx.sessionManager = { ...h.ctx.sessionManager, getSessionId: () => "reuse-b" };
  await h.emit("session_switch");
  const second = await openForm("same", { html: b.ask.html });
  await until(() => lookups.held() === 2);
  lookups.release(1);
  await until(() => ui.panel()?.includes(current.live.url) ?? false);
  lookups.release(0);
  await until(() => lookups.finished() === 2);
  await Bun.sleep(100);
  expect(ui.panel()).toContain(current.live.url);
  expect(ui.panel()).not.toContain(old.live.url);
  await second.close();
});

test("native host approval shows the panel while its dialog is open and follows session lifecycle", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "First approval", "--skill", "tune-llm-flow", "--session", "native-a"]);
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Second approval", "--skill", "tune-llm-flow", "--session", "native-b"]);
  const first = await w.ok(["bound", "--session", "native-a"]);
  const second = await w.ok(["bound", "--session", "native-b"]);
  expect(first.live).toMatchObject({ state: "serving" });
  expect(second.live).toMatchObject({ state: "serving" });
  const h = w.host("native-a");
  const ui = panelUI(h);
  const order: string[] = [];
  const answer = { kind: "submit", results: [] };
  let finish!: (value: unknown) => void;
  h.ctx.ui.askDialog = async () => { order.push("native"); return new Promise(resolve => { finish = resolve; }); };
  await h.emit("session_start");
  const native = h.ctx.ui.askDialog;
  h.ctx.ui.askDialog = async (...args: any[]) => { order.push("other-wrapper"); return native(...args); };
  await h.emit("before_agent_start");
  const questions = [{ id: "approval", question: "Approve?", options: [{ label: "Approve" }] }];
  const pending = h.ctx.ui.askDialog(questions);
  await until(() => order.includes("native"));
  await until(() => ui.panel()?.includes(`<${first.live.url}#${first.stage}>`) ?? false);
  finish(answer);
  expect(await pending).toBe(answer);
  expect(ui.panel()).toBeUndefined();
  expect(order).toEqual(["other-wrapper", "native"]);
  h.ctx.sessionManager = { ...h.ctx.sessionManager, getSessionId: () => "native-b" };
  await h.emit("session_switch");
  const again = h.ctx.ui.askDialog(questions);
  await until(() => ui.panel()?.includes(`<${second.live.url}#${second.stage}>`) ?? false);
  finish(answer);
  expect(await again).toBe(answer);
  expect(ui.panel()).toBeUndefined();
  await h.emit("session_shutdown");
  const shown = ui.shown();
  const late = h.ctx.ui.askDialog(questions);
  await Bun.sleep(300);
  finish(answer);
  expect(await late).toBe(answer);
  expect(ui.shown()).toBe(shown);
});

test("a failed, cancelled, or abandoned picker removes the panel", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Abandoned questions", "--skill", "implement", "--session", "gone"]);
  const receipt = await publishQuestions(w, "gone", "first");
  const h = w.host("gone");
  const ui = panelUI(h);
  let fail!: (error: Error) => void;
  h.ctx.ui.askDialog = async () => new Promise((_resolve, reject) => { fail = reject; });
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const failing = h.ctx.ui.askDialog([]);
  await until(() => ui.panel() !== undefined);
  fail(new Error("dialog broke"));
  await expect(failing).rejects.toThrow("dialog broke");
  expect(ui.panel()).toBeUndefined();
  for (const end of ["agent_end", "session_switch", "session_shutdown"]) {
    await h.emit("session_start");
    const pending = await openForm(end, { html: receipt.ask.html });
    await until(() => ui.panel() !== undefined);
    await h.emit(end);
    expect(ui.panel()).toBeUndefined();
    await pending.close();
  }
});

test("each retry gets a fresh panel that closes when its call ends", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Repeated questions", "--skill", "implement", "--session", "retry"]);
  const receipt = await publishQuestions(w, "retry", "first");
  const h = w.host("retry");
  const ui = panelUI(h);
  const openForm = nativeForms(h);
  await h.emit("session_start");
  for (const index of [0, 1, 2]) {
    const form = await openForm(`retry-${index}`, { html: receipt.ask.html });
    await until(() => ui.panel() !== undefined);
    await Bun.sleep(300);
    expect(ui.shown()).toBe(index + 1);
    expect(await form.close()).toBeUndefined();
    expect(ui.panel()).toBeUndefined();
  }
  expect(h.saved).toEqual([]);
  expect(h.sent).toEqual([]);
});

test("an earlier ask's end never clears the panel of a newer ask", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Earlier ask", "--skill", "implement", "--session", "owner-a"]);
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Newer ask", "--skill", "implement", "--session", "owner-b"]);
  const first = await publishQuestions(w, "owner-a", "first");
  const second = await publishQuestions(w, "owner-b", "second");
  const newer = await w.ok(["bound", "--session", "owner-b"]);
  expect(newer.live).toMatchObject({ state: "serving" });
  const h = w.host("owner-a");
  const ui = panelUI(h);
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const earlier = await openForm("earlier", { html: first.ask.html });
  h.ctx.sessionManager = { ...h.ctx.sessionManager, getSessionId: () => "owner-b" };
  await h.emit("session_switch");
  const current = await openForm("newer", { html: second.ask.html });
  await until(() => ui.panel()?.includes(newer.live.url) ?? false);
  await earlier.close();
  expect(ui.panel()).toContain(newer.live.url);
  await current.close();
});

test("only this main agent's bound interactive TUI gets a panel", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Main binding", "--skill", "implement", "--session", "main"]);
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Child binding", "--skill", "research", "--session", "main", "--agent", "child"]);
  const child: FakeAgent = { kind: "sub", id: "child", name: "vstack-worker", depth: 0 };
  for (const [session, agent, mode, hasUI] of [
    ["unbound", undefined, "tui", true],
    ["main", child, "tui", true],
    ["main", undefined, "rpc", true],
    ["main", undefined, "acp", true],
    ["main", undefined, "print", true],
    ["main", undefined, "json", true],
    ["main", undefined, "tui", false],
  ] as const) {
    const h = w.host(session, agent);
    const ui = panelUI(h);
    h.ctx.mode = mode;
    h.ctx.hasUI = hasUI;
    h.ctx.ui.formDialog = async () => "original";
    await h.emit("session_start");
    expect(await h.emit("tool_call", { toolName: "ask", toolCallId: "isolated", input: askForm("unpublished") })).toEqual([undefined]);
    if (session !== "unbound") expect(h.execCalls).toEqual([]);
    expect(await h.emit("tool_execution_start", { toolName: "ask", toolCallId: "isolated", args: {} })).toEqual([undefined]);
    expect(await h.ctx.ui.formDialog(askForm("unpublished").html)).toBe("original");
    await Bun.sleep(300);
    expect(ui.shown()).toBe(0);
    expect(h.sent).toEqual([]);
  }
});

test("an unavailable bound host shows its error in the panel without host interference", async () => {
  const w = setup();
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Offline handoff", "--skill", "implement", "--session", "offline"]);
  const receipt = await publishQuestions(w, "offline", "first");
  await w.ok(["host", "stop"]);
  const listener = Bun.serve({ port: Number(w.port), fetch: () => new Response("other listener") });
  try {
    const bound = await w.ok(["bound", "--session", "offline"]);
    const h = w.host("offline");
    const ui = panelUI(h);
    const openForm = nativeForms(h);
    await h.emit("session_start");
    const pending = await openForm("offline", { html: receipt.ask.html });
    await until(() => ui.panel() !== undefined);
    expect(ui.panel()).toContain(bound.live.error);
    expect(await (await fetch(`http://127.0.0.1:${w.port}`)).text()).toBe("other listener");
    expect(h.sent).toEqual([]);
    expect(h.saved).toEqual([]);
    await pending.close();
  } finally { listener.stop(true); }
});

test("a disabled host shows its state in the panel with no model or session presentation", async () => {
  const w = setup(true);
  await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Host off", "--skill", "implement", "--session", "off"]);
  const receipt = await publishQuestions(w, "off", "host-off");
  const h = w.host("off");
  const openForm = nativeForms(h);
  const ui = panelUI(h);
  await h.emit("session_start");
  const entries = h.ctx.sessionManager.getEntries();
  await h.emit("before_agent_start");
  const input = { html: receipt.ask.html };
  const pending = await openForm("off", input);
  await until(() => ui.panel() !== undefined);
  expect(ui.panel()).toContain("off");
  expect(h.ctx.sessionManager.getEntries()).toEqual(entries);
  expect(input).toEqual({ html: receipt.ask.html });
  expect(h.sent).toEqual([]);
  expect(h.saved).toEqual([]);
  const history = [{ role: "user", content: "Continue?" }];
  expect(await h.emit("context", { messages: history })).toEqual([{ messages: history }]);
  await pending.close();
});

test("a main picker publishes presence and clears it on answer, cancellation, timeout, and failure", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Picker presence", "--skill", "implement", "--session", "present"]);
  expect(opened.live).toMatchObject({ state: "serving" });
  const receipt = await publishQuestions(w, "present", "first", "second");
  const h = w.host("present");
  const ui = panelUI(h);
  let finish!: (value: unknown) => void;
  h.ctx.ui.askDialog = async () => new Promise(resolve => { finish = resolve; });
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const read = async () => {
    const r = await fetch(new URL("presence", opened.live.url));
    expect(r.status).toBe(200);
    return (await r.json() as any).presences as any[];
  };
  const waitPresence = async (count: number) => {
    let records: any[] = [];
    const end = Date.now() + 10_000;
    do {
      records = await read();
      if (records.length === count) return records;
      await Bun.sleep(20);
    } while (Date.now() < end);
    expect(records).toHaveLength(count);
    return records;
  };
  const ids = [receipt.refs.second, receipt.refs.first];
  for (const outcome of ["answer", "cancel", "timeout", "failure", "ratchet"]) {
    const form = outcome === "ratchet" ? undefined : await openForm(outcome, askForm(...ids));
    const pending = form?.settled ?? h.ctx.ui.askDialog([]);
    const [presence] = await waitPresence(1);
    expect(presence).toMatchObject({
      session: "present", flow: opened.flow, stage: opened.stage,
      questions: outcome === "ratchet" ? [] : ids,
    });
    expect(presence.expires).toBeGreaterThan(Date.now());
    const target = await w.ok(["target", "--session", "present"]);
    expect(target.target).toBe(`${opened.live.url}#${outcome === "ratchet" ? opened.stage : ids[0]}`);
    await until(() => ui.panel() !== undefined);
    expect(ui.panel()).toContain(`<${target.target}>`);
    if (outcome === "failure") {
      void pending.catch(() => {});
      form!.fail(new Error("picker failed"));
      await expect(pending).rejects.toThrow("picker failed");
    } else {
      const value = outcome === "answer" ? { kind: "submit", results: [] } : outcome === "timeout" ? { kind: "timeout" } : undefined;
      if (form) await form.close(value);
      else {
        finish(value);
        await pending;
      }
    }
    expect(ui.panel()).toBeUndefined();
    await waitPresence(0);
    expect((await w.ok(["target", "--session", "present"])).target).toBe(`${opened.live.url}#${opened.stage}`);
  }
});

test("a failed presence write never holds the picker or the panel", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Independent picker", "--skill", "implement", "--session", "independent"]);
  expect(opened.live).toMatchObject({ state: "serving" });
  const h = w.host("independent");
  const ui = panelUI(h);
  const exec = h.pi.exec;
  let reject!: (error: Error) => void;
  let attempted = false;
  h.pi.exec = async (...args: any[]) => {
    if (args[1][1] === "picker" && args[1][2] === "open") {
      attempted = true;
      return new Promise((_resolve, fail) => { reject = fail; });
    }
    return exec(...args);
  };
  let finish!: () => void;
  let openedPicker = false;
  h.ctx.ui.askDialog = async () => {
    openedPicker = true;
    return new Promise<undefined>(resolve => { finish = () => resolve(undefined); });
  };
  await h.emit("session_start");
  const pending = h.ctx.ui.askDialog([]);
  expect(openedPicker).toBe(true);
  await until(() => attempted && ui.panel() !== undefined);
  expect(ui.panel()).toContain(opened.live.url);
  finish();
  expect(await returnsBefore(pending)).toBe("returned");
  expect(ui.panel()).toBeUndefined();
  reject(new Error("presence write failed"));
});

test("a down host never holds the native picker, and subagents write no presence", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Main only", "--skill", "implement", "--session", "main-only"]);
  expect(opened.live).toMatchObject({ state: "serving" });
  await w.ok(["open", "--status", "Reviewing the change.", "--flow", opened.flow, "--skill", "research", "--session", "main-only", "--agent", "child"]);
  const child = w.host("main-only", { kind: "sub", id: "child", name: "vstack-worker", depth: 1 });
  panelUI(child);
  child.ctx.ui.askDialog = async () => "child";
  await child.emit("session_start");
  await child.emit("tool_execution_start", { toolName: "ask", toolCallId: "child", args: {} });
  expect(await child.ctx.ui.askDialog([])).toBe("child");
  await Bun.sleep(100);
  expect(await (await fetch(new URL("presence", opened.live.url))).json()).toEqual({ presences: [] });
  await w.ok(["host", "stop"]);
  const listener = Bun.serve({ port: Number(w.port), fetch: () => new Response("foreign listener") });
  try {
    const h = w.host("main-only");
    const ui = panelUI(h);
    h.ctx.ui.askDialog = async () => "answered";
    await h.emit("session_start");
    expect(await returnsBefore(h.ctx.ui.askDialog([]))).toBe("returned");
    expect(ui.panel()).toBeUndefined();
    expect(await (await fetch(`http://127.0.0.1:${w.port}`)).text()).toBe("foreign listener");
  } finally { listener.stop(true); }
});

test("a delayed old presence write never replaces a newer picker's presence", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Presence ownership", "--skill", "implement", "--session", "owner"]);
  expect(opened.live).toMatchObject({ state: "serving" });
  const receipt = await publishQuestions(w, "owner", "old", "new");
  const h = w.host("owner");
  const ui = panelUI(h);
  const openForm = nativeForms(h);
  await h.emit("session_start");
  const exec = h.pi.exec;
  let release!: () => void;
  let held = false;
  let inFlight = 0;
  h.pi.exec = async (...args: any[]) => {
    inFlight++;
    try {
      if (!held && args[1][1] === "picker" && args[1][2] === "open") {
        held = true;
        await new Promise<void>(resolve => { release = resolve; });
      }
      return await exec(...args);
    } finally { inFlight--; }
  };
  const first = await openForm("old", askForm(receipt.refs.old));
  await until(() => held && ui.panel() !== undefined);
  await first.close();
  const second = await openForm("new", askForm(receipt.refs.new));
  await until(() => ui.panel() !== undefined);
  await Bun.sleep(100);
  release();
  await until(() => inFlight === 0);
  const target = await w.ok(["target", "--session", "owner"]);
  expect(target.target).toBe(`${opened.live.url}#${receipt.refs.new}`);
  expect(target.picker).not.toBeNull();
  await second.close();
});

test("an orderly end stops the bound Stage until the session continues, but a crash or a lost picker does not", async () => {
  const w = setup();
  const opened = await w.ok(["open", "--status", "Building.", "--goal", "Check the release before shipping.", "--title", "Session end", "--skill", "implement", "--ticket", "620", "--session", "ending"]);
  await w.ok(["open", "--status", "Reading.", "--flow", opened.flow, "--skill", "research", "--session", "ending", "--agent", "worker-1"]);
  const stops = async () => (await w.ok(["show", "--flow", opened.flow])).stages.map((s: any) => s.stops);
  const receipt = await publishQuestions(w, "ending", "open");
  await w.ok(["picker", "open", "--picker", "lost", "--session", "ending", "--", receipt.refs.open]);
  await w.ok(["picker", "clear", "--picker", "lost", "--session", "ending"]);

  const exit = (kind: string, recordedAt = new Date().toISOString()) => ({ type: "custom", customType: "session_exit", data: { reason: kind, kind, recordedAt } });
  const shutdown = async (entry?: object, agent?: FakeAgent) => {
    const h = w.host("ending", agent);
    if (entry) h.pi.appendEntry("session_exit", (entry as ReturnType<typeof exit>).data);
    await h.emit("session_shutdown");
  };
  await shutdown();
  await shutdown(exit("fatal", new Date(Date.now() + 1000).toISOString()));
  await shutdown(exit("normal", new Date(Date.now() - 60_000).toISOString()));
  await shutdown(exit("normal", new Date(Date.now() + 1000).toISOString()), { kind: "sub", id: "worker-1", name: "vstack-worker", depth: 1 });
  expect(await stops()).toEqual([undefined, undefined]);

  for (const kind of ["normal", "signal"]) {
    await shutdown(exit(kind, new Date(Date.now() + 1000).toISOString()));
    expect((await stops())[0].at(-1)).toEqual({ time: expect.any(String), by: "omp", why: expect.any(String), working: ["620"], kept: [] });
    await w.host("ending").emit("session_start");
    expect((await stops())[0].at(-1).continued).toBeUndefined();
    await w.host("ending").emit("before_agent_start", { prompt: "continue" });
    expect((await stops())[0].at(-1).continued).toEqual(expect.any(String));
  }
  expect((await stops())[1]).toBeUndefined();
});
