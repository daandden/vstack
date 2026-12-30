import { expect, test } from "bun:test";
import { statusLine } from "../reader/app/utils/page";

const priorities = {
  "a lost connection": [{ offline: true }, "failed"],
  "a closed task": [{ closed: { state: "finished", lead: "Closed on 26 Nov." } }, "finished"],
  "a stopped session": [{ stoppedSession: { sentence: "Open the session again." } }, "failed"],
  "a blocker of the user": [{ blocker: { sentence: "Allow access on your Mac." } }, "failed"],
  "an open question": [{ question: { sentence: "The draft is ready." } }, "waiting"],
  "an open quiz": [{ quiz: true }, "in-progress"],
  "a review verdict": [{ review: { verdict: "Do not merge yet.", sentence: "Two problems remain." } }, "failed"],
  "a reopened task": [{ reopened: { lead: "Opened again on 26 Nov", detail: "for a repair." }, working: {} }, "in-progress"],
  "running work": [{ working: { sentence: "Two agents are building." } }, "in-progress"],
  "finished work": [{ finished: { sentence: "The build passed." } }, "finished"],
} as const;
const cases = Object.entries(priorities);

for (const [i, [name, [facts, state]]] of cases.entries()) {
  const lower = cases[i + 1];
  test(`${name} decides the status line${lower ? ` before ${lower[0]}` : ""}`, () => {
    const line = statusLine(facts);
    expect(line.state).toBe(state);
    if (!lower) return;
    expect(statusLine({ ...lower[1][0], ...facts })).toEqual(line);
    expect(statusLine(lower[1][0])).not.toEqual(line);
  });
}

test("each case carries its own recorded sentence and never borrows one from another case", () => {
  const words = (facts: Parameters<typeof statusLine>[0]) => Object.values(statusLine(facts)).join(" ");
  const sentence = "The recorded sentence.", other = "Unrelated work.";
  for (const facts of [{ stoppedSession: { sentence } }, { blocker: { sentence } }, { question: { sentence } }, { review: { verdict: "No.", sentence } }, { working: { sentence } }, { finished: { sentence } }]) {
    expect(words(facts)).toContain(sentence);
  }
  expect(words({ question: {}, working: { sentence: other } })).not.toContain(other);
  expect(words({ working: {}, finished: { sentence: other } })).not.toContain(other);
});
