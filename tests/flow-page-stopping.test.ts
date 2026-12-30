import { expect, test } from "bun:test";
import { contribution, finish, flowPageFixture, picked, question, questionOf, round } from "./support/flow-page-fixture.ts";
import { editStoredFlow } from "./support/flow-store.ts";

const f = flowPageFixture();
const session = "writer";
const stage = (snap: any, id: string) => snap.stages.find((s: any) => s.id === id);
const ticket = (id: string, state: string, blockers: string[] = []) => ({ id, title: `Ticket ${id}`, url: `https://example.test/${id}`, state, blockers });
const end = (as = session, ...agent: string[]) => f.run(["session", "ended", ...agent], { session: as });

test("a stopped Flow names the user, needs a reason and what is kept, and takes nothing more", () => {
  const { flow, stage: id } = f.openFlow(session);
  const { open, done } = f.submit(session, round(question("open"), question("done"))).json.refs;
  f.submit(session, picked(done, "A"));
  const before = f.show(flow);
  const why = ["--why", "The old search is fast enough."], kept = ["--kept", "The branch and all decisions are kept."];
  for (const args of [[], why, kept, [...why, "--kept", " "], [...kept, "--why", " "]]) {
    expect(f.run(["stop", ...args], { session }).code).not.toBe(0);
    expect(f.show(flow)).toEqual(before);
  }
  const stopped = f.run(["stop", ...why, ...kept], { session });
  expect(stopped.stderr).toBe("");
  const after = f.show(flow);
  expect(after.open).toBe(false);
  expect(after.lifecycle).toEqual([{ event: "closed", time: stopped.json.stopped, stopped: { by: "user", why: why[1], kept: kept[1] } }]);
  expect(stage(after, id).state).toBe("in-progress");
  expect(after.next).toEqual([]);
  expect(questionOf(after, open)).toMatchObject({ open: false, answer: { state: "open" } });
  expect(questionOf(after, done).answer).toEqual(questionOf(before, done).answer);
  for (const args of [["stop", ...why, ...kept], ["close"], ["bind", "--flow", flow, "--stage", id]]) expect(f.run(args, { session }).code).toBe(1);
  expect(f.submit(session, picked(open, "A")).code).toBe(1);
  expect(f.run(["ask-status", open], { session }).json.refusals).toEqual([expect.stringContaining("closed")]);
  expect(f.show(flow)).toEqual(after);
});

test("reopening needs its purpose, and an unfinished Stage can then continue", () => {
  const { flow, stage: id } = f.openFlow(session);
  const { open } = f.submit(session, round(question("open"))).json.refs;
  f.run(["stop", "--why", "No time this week.", "--kept", "The draft is kept."], { session });
  const before = f.show(flow);
  const reopen = ["reopen", "--skill", "implement", "--status", "The agent repairs the upload."];
  for (const args of [[], ["--for", " "]]) {
    expect(f.run([...reopen, ...args], { session }).code).not.toBe(0);
    expect(f.show(flow)).toEqual(before);
  }
  expect(f.run([...reopen, "--for", "a repair"], { session }).code).toBe(0);
  const after = f.show(flow);
  expect(after.open).toBe(true);
  expect(after.lifecycle).toEqual([...before.lifecycle, { event: "reopened", time: expect.any(String), purpose: "a repair" }]);
  expect(after.next).toEqual([open]);
  expect(f.run(["bind", "--flow", flow, "--stage", id], { session }).code).toBe(0);
  expect(f.submit(session, picked(open, "A"), finish()).code).toBe(0);
});

test("an ended session records its tickets once, and new work on the Stage continues it", () => {
  const { flow, stage: id } = f.openFlow(session, "implement-spec");
  f.submit(session, { kind: "wayfinder", tickets: [ticket("618", "resolved"), ticket("619", "resolved"), ticket("620", "claimed", ["618"]), ticket("621", "blocked", ["620"])] });
  const before = f.show(flow);
  expect(f.run(["bound"], { session }).json).not.toHaveProperty("stopped");
  expect(end(session, "--agent", "worker").json).toEqual({ changed: false });
  expect(end("someone-else").json).toEqual({ changed: false });
  expect(f.show(flow)).toEqual(before);

  expect(end().json).toMatchObject({ flow, stage: id, changed: true });
  const stopped = f.show(flow);
  const stop = { time: expect.any(String), by: "omp", why: expect.stringContaining("before the Stage was finished"), working: ["620"], kept: ["618", "619"] };
  expect(stage(stopped, id).stops).toEqual([stop]);
  expect(stopped.revision).toBe(before.revision + 1);
  expect(f.run(["bound"], { session }).json.stopped).toBe(true);
  expect(end().json.changed).toBe(false);
  expect(f.show(flow)).toEqual(stopped);

  expect(f.run(["session", "continued"], { session }).json.changed).toBe(true);
  const continued = { ...stop, continued: expect.any(String) };
  expect(stage(f.show(flow), id).stops).toEqual([continued]);
  expect(f.run(["session", "continued"], { session }).json.changed).toBe(false);

  end();
  expect(f.run(["validate"], { session, stdin: contribution({ kind: "status", sentence: "Building again." }) }).code).toBe(0);
  expect(stage(f.show(flow), id).stops).toEqual([continued, stop]);
  f.submit(session, { kind: "status", sentence: "Building again." });
  expect(stage(f.show(flow), id).stops).toEqual([continued, continued]);

  end();
  f.run(["bind", "--flow", flow, "--stage", id], { session: "second" });
  expect(stage(f.show(flow), id).stops).toEqual([continued, continued, continued]);
  f.submit(session, finish());
  const finished = f.show(flow);
  expect(end().json.changed).toBe(false);
  expect(f.show(flow)).toEqual(finished);
});

test("a stopped ticket Stage names its own ticket and leaves the parallel ones to their Stages", () => {
  const { flow } = f.openFlow(session, "wayfinder");
  const next = (id: string) => f.run(["open", "--flow", flow, "--skill", "wayfinder", "--ticket", id, "--status", "Deciding."], { session }).json.stage;
  const working = (id: string) => stage(f.show(flow), id).stops[0];
  const mapped = next("12");
  f.submit(session, { kind: "wayfinder", tickets: [ticket("10", "resolved"), ticket("11", "claimed"), ticket("12", "claimed")] });
  end();
  expect(working(mapped)).toMatchObject({ working: ["12"], kept: ["10"] });
  const tasked = next("#13");
  f.submit(session, { kind: "task", title: "#13 Rank matches", state: "active" }, { kind: "task", title: "#14 Show matches", state: "active" });
  end();
  expect(working(tasked).working).toEqual(["13"]);
  const spec = next("9");
  f.submit(session, { kind: "wayfinder", tickets: [ticket("10", "resolved"), ticket("11", "claimed"), ticket("12", "claimed")] });
  end();
  expect(working(spec).working).toEqual(["11", "12"]);
});

test("without a ticket map, only tasks that name a ticket are listed, and an old Flow needs no stop fields", () => {
  const { flow, stage: id } = f.openFlow(session, "implement-spec");
  const evidence = ["All checks passed."];
  f.submit(session, { kind: "task", title: "#618 UI SDK skill", state: "done", evidence }, { kind: "task", title: "Settle the End state", state: "done", evidence },
    { kind: "task", title: "Design work (#620)", state: "active" }, { kind: "task", title: "Review the diff" });
  end();
  expect(stage(f.show(flow), id).stops).toMatchObject([{ working: ["620"], kept: ["618"] }]);
  editStoredFlow(f.home, flow, s => { delete s.stages[0]!.stops; s.lifecycle = [{ event: "closed", time: s.flow.created }, { event: "reopened", time: s.flow.created }]; });
  const old = f.show(flow);
  expect(old.open).toBe(true);
  expect(stage(old, id)).not.toHaveProperty("stops");
  f.submit(session, finish());
  expect(f.run(["close", "--flow", flow]).code).toBe(0);
  expect(end().json.changed).toBe(false);
});
