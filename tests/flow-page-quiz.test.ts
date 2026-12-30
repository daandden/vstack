import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENV } from "./support/fixture.ts";
import { change } from "./support/flow-page-fixture.ts";

const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");
const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-quiz-")));
const worlds: { home: string; cwd: string; port: number }[] = [];
afterAll(() => {
  for (const w of worlds) run(w, ["host", "stop"]);
  rmSync(root, { recursive: true, force: true });
});
function world() {
  const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = listener.port;
  listener.stop(true);
  const w = { home: join(root, `${worlds.length}/home`), cwd: join(root, `${worlds.length}/work`), port };
  mkdirSync(w.cwd, { recursive: true });
  mkdirSync(w.home, { recursive: true });
  worlds.push(w);
  return w;
}
function run(w: ReturnType<typeof world>, args: string[], input?: unknown) {
  const p = Bun.spawnSync(["bun", script, ...args, "--home", w.home], {
    cwd: w.cwd, env: { ...ENV, HOME: join(root, "default-home"), PI_SESSION_ID: "quiz", VSTACK_FLOW_PORT: String(w.port) },
    stdin: input === undefined ? "ignore" : new TextEncoder().encode(JSON.stringify(input)), stdout: "pipe", stderr: "pipe",
  });
  return { code: p.exitCode, stdout: p.stdout.toString(), stderr: p.stderr.toString() };
}
const ok = (r: ReturnType<typeof run>) => { expect(r.stderr).toBe(""); expect(r.code).toBe(0); return JSON.parse(r.stdout); };
const quiz = () => ({ kind: "result", ref: "lesson", shape: "quiz", title: "Safe learning", questions: [
  { ref: "authority", prompt: "What authorizes work?", choices: [{ ref: "ask", label: "A real ask" }, { ref: "quiz", label: "A quiz click" }], answer: { choice: "ask" }, explanation: "Learning does not grant workflow authority." },
  { ref: "sum", prompt: "Two plus three?", answer: { number: 5, tolerance: 0 }, explanation: "Five is the sum." },
  { ref: "word", prompt: "Type Flow", answer: { text: ["Flow"], case_sensitive: false }, explanation: "Names identify the learning document." },
] });
const submit = (w: ReturnType<typeof world>, ...items: object[]) => run(w, ["submit"], { version: 1, items });

test("a producer publishes a retained Quiz and invalid answer rules leave its domain record unchanged", async () => {
  const w = world();
  ok(run(w, ["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Quiz lesson", "--skill", "teach"]));
  const sent = ok(submit(w, quiz()));
  const content = await (await fetch(new URL("content", sent.live.url))).json() as any;
  expect(content.stages[0].results[0].quiz.questions.map((q: any) => q.ref)).toEqual(["authority", "sum", "word"]);
  const before = ok(run(w, ["show", "--flow", sent.flow]));
  const bad = quiz();
  bad.questions[0].answer = { choice: "missing" };
  expect(submit(w, bad).code).toBe(1);
  expect(ok(run(w, ["show", "--flow", sent.flow]))).toEqual(before);
  expect(before.stages.flatMap((s: any) => s.questions)).toEqual([]);
});

test("the agent grades the revision asked, even after a change, and no reader can write", async () => {
  const w = world();
  ok(run(w, ["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Persistent lesson", "--skill", "teach"]));
  const sent = ok(submit(w, quiz()));
  const [choice, sum, word] = sent.quizzes[0].questions;
  const attempt = (question: string, answer: string) => ({ kind: "quiz-attempt", question, answer });
  const show = () => ok(run(w, ["show", "--flow", sent.flow]));
  const before = show();
  expect(before.stages[0].open_questions).toBe(0);
  for (const item of [
    attempt(choice, "missing"), attempt(sum, "infinity"), attempt(word, " "), attempt("question-1", "yes"),
    { kind: "quiz-attempt", question: choice }, { kind: "quiz-attempt", answer: "ask" },
    { kind: "answer", question: choice, response: { status: "answered", picks: ["A"] } },
  ]) {
    expect(run(w, ["validate"], { version: 1, items: [attempt(sum, "5"), item] }).code).toBe(1);
    expect(submit(w, attempt(sum, "5"), item).code).toBe(1);
  }
  expect(show()).toEqual(before);
  const changed = quiz();
  changed.questions[1]!.answer = { number: 6, tolerance: 0 };
  const revision = ok(submit(w, { ...changed, revises: sent.refs.lesson, change: change() }));
  expect(ok(run(w, ["ask-status", sum])).refusals[0]).toContain("not a published question");
  const answers = [attempt(choice, "quiz"), attempt(sum, "5"), attempt(word, " FLOW ")];
  ok(run(w, ["validate"], { version: 1, items: answers }));
  expect(show().learning.attempts).toEqual([]);
  ok(submit(w, ...answers));
  expect(ok(submit(w, ...answers)).repeated).toBe(true);
  ok(submit(w, attempt(choice, "ask"), attempt(revision.quizzes[0].questions[1], "5")));
  const url = new URL(sent.live.url);
  expect((await fetch(url)).headers.has("set-cookie")).toBe(false);
  const post = await fetch(new URL("learning", url), {
    method: "POST", headers: { origin: url.origin, "content-type": "application/json" },
    body: JSON.stringify({ version: 1, attempts: [{ id: "another-attempt", result: sent.refs.lesson, revision: 1, question: "sum", answer: "4" }] }),
  });
  expect([404, 405]).toContain(post.status);
  ok(run(w, ["host", "stop"]));
  const restored = show();
  const content = await (await fetch(new URL("content", url))).json() as any;
  expect(content.learning).toEqual(restored.learning);
  expect(content.learning.attempts.map((a: any) => [a.question, a.revision, a.correct])).toEqual([
    ["authority", 1, false], ["sum", 1, true], ["word", 1, true], ["authority", 1, true], ["sum", 2, false],
  ]);
  expect(content.learning.completed).toEqual([{ result: sent.refs.lesson, revision: 1 }]);
  expect(restored.stages[0].questions).toEqual([]);
  expect(restored.progress).toEqual(before.progress);
});

test("the picker guard refuses a quiz once its Stage or its task is over", () => {
  const w = world();
  const start = (title: string) => {
    ok(run(w, ["open", "--status", "Teaching.", "--goal", "Learn the build.", "--title", title, "--skill", "teach"]));
    return ok(submit(w, quiz())).quizzes[0].questions[0];
  };
  const refusals = (id: string) => ok(run(w, ["ask-status", id])).refusals;
  const finished = start("Finished lesson");
  expect(refusals(finished)).toEqual([]);
  ok(submit(w, { kind: "status", sentence: "Done." }, { kind: "stage", state: "finished", result: "Lesson over." }));
  expect(refusals(finished)).toEqual([expect.stringContaining("finished")]);
  ok(run(w, ["close"]));
  expect(refusals(finished)).toEqual([expect.stringContaining("closed")]);
  const stopped = start("Stopped lesson");
  ok(run(w, ["stop", "--why", "No time.", "--kept", "The lesson is kept."]));
  expect(refusals(stopped)).toEqual([expect.stringContaining("closed")]);
  expect(submit(w, { kind: "quiz-attempt", question: stopped, answer: "ask" }).code).toBe(1);
});

test("a runnable script needs its side effects and success check, but preparation is optional", () => {
  const w = world();
  ok(run(w, ["open", "--status", "Testing the script.", "--goal", "Try the build.", "--title", "Script", "--skill", "prototype"]));
  const item = { kind: "result", shape: "script", title: "Both cases ran", commands: "bun run.ts", leaves: "one report", worked: "both cases pass" };
  const before = ok(run(w, ["show"]));
  for (const field of ["commands", "leaves", "worked"]) {
    const invalid = { ...item, [field]: undefined };
    expect(run(w, ["validate"], { version: 1, items: [invalid] }).code).toBe(1);
    expect(submit(w, invalid).code).toBe(1);
  }
  expect(ok(run(w, ["show"]))).toEqual(before);
  ok(submit(w, item));
});
