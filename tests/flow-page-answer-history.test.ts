import { expect, test } from "bun:test";
import { answer, attachment, contribution, finish, flowPageFixture, picked, PNG, question, questionOf, round } from "./support/flow-page-fixture.ts";

const { openFlow, submit, run, show, observed, put, bytesOf } = flowPageFixture();
const session = "s-1";
function refuses(...items: object[]) {
  const before = observed();
  const checked = run(["validate"], { session, stdin: contribution(...items) });
  expect(checked.code).toBe(1);
  const sent = submit(session, ...items);
  expect(sent.code).toBe(1);
  expect(sent.json).toEqual(checked.json);
  expect(observed()).toEqual(before);
}

test("each selected option keeps its own words, image and interpretation without changing the picks", () => {
  const { flow } = openFlow();
  const { refs } = submit(session, round(question("route", { multi: true }), question("other"))).json;
  const note = { option: "A", text: "  D2: ask me\n[image 1]", reading: "Revisit storage.", images: ["shot"] };
  const response = picked(refs.route, "A", "B");
  refuses({ ...response, notes: [{ option: "A", text: "Keep both" }] });
  refuses({ ...picked(refs.route, "B"), notes: [{ ...note, images: undefined }] });
  refuses({ ...response, notes: [note] });
  put("note.png", PNG);
  const other = { option: "B", text: "Only in production", reading: "Exclude staging." };
  const sent = submit(session, { ...response, notes: [note, other] }, attachment("shot", "image", { path: "note.png" }), picked(refs.other, "B"));
  expect(sent.stderr).toBe("");
  const snap = show(flow);
  expect(questionOf(snap, refs.route).answer).toMatchObject({ state: "picked", response: response.response, notes: [{ ...note, images: [sent.json.refs.shot] }, other] });
  expect(bytesOf(flow, sent.json.refs.shot)).toEqual(PNG);
  expect(questionOf(snap, refs.other).answer.notes).toBeUndefined();
});

test("a reopened decision names a submitted answer, never a timeout or a missing question", () => {
  const { flow } = openFlow();
  const { refs } = submit(session, { kind: "assumed", ref: "storage", decision: "Storage", pick: "Keep the file.", why: "It fits." },
    round(question("file"), question("limit"))).json;
  const ask = (reopened_by_answer?: string) => round(question("review", { reopens: refs.storage, reopened_by_answer }));
  refuses(ask());
  refuses(ask("question-99"));
  refuses(ask(refs.file));
  submit(session, answer(refs.limit, { status: "timed-out" }));
  refuses(ask(refs.limit));
  const recorded = submit(session, { ...picked(refs.file, "B"), notes: [{ option: "B", text: "D1: ask me", reading: "Ask about storage." }] }, ask(refs.file));
  expect(recorded.stderr).toBe("");
  expect(questionOf(show(flow), recorded.json.refs.review)).toMatchObject({ reopens: refs.storage, reopened_by_answer: refs.file });
});

test("a chat message reopens an agent decision with the user's words and invents no answer", () => {
  const { flow } = openFlow();
  const { refs } = submit(session, { kind: "assumed", ref: "storage", decision: "Storage", pick: "Keep the file.", why: "It fits." }, finish()).json;
  run(["open", "--flow", flow, "--skill", "grill-me", "--status", "Asking about storage."], { session });
  const ask = (source: object) => round(question("review", { reopens: refs.storage, ...source }));
  const reopened_by_message = "  D1: ask me\nThe file can leak.";
  refuses(round(question("review", { reopened_by_message })));
  refuses(ask({ reopened_by_message: " " }));
  refuses(ask({ reopened_by_message, reopened_by_answer: "question-1" }));
  const sent = submit(session, ask({ reopened_by_message }));
  expect(sent.stderr).toBe("");
  const asked = questionOf(show(flow), sent.json.refs.review);
  expect(asked).toMatchObject({ reopens: refs.storage, reopened_by_message, answer: { state: "open" } });
  expect(asked).not.toHaveProperty("reopened_by_answer");
});

test("taking back a question requires a reason, removes it from waiting and survives finish", () => {
  const { flow } = openFlow();
  const { refs } = submit(session, round(question("first"), question("duplicate"))).json;
  const retire = { kind: "retire", question: refs.duplicate, reason: "a copy of Q1" };
  refuses({ ...retire, reason: "" });
  expect(submit(session, retire).stderr).toBe("");
  const snap = show(flow);
  expect(snap.next).toEqual([refs.first]);
  expect(questionOf(snap, refs.duplicate)).toMatchObject({ open: false, retired: { reason: retire.reason } });
  refuses({ ...retire, reason: "a different reason" });
  refuses(picked(refs.duplicate, "B"));
  expect(submit(session, picked(refs.first, "A"), finish()).stderr).toBe("");
  expect(questionOf(show(flow), refs.duplicate).retired.reason).toBe(retire.reason);
});
