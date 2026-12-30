import { expect, test } from "bun:test";
import { statusLine } from "../reader/app/utils/page";

const priorities = [
  [{ offline: true }, "The page server stopped.", "failed"],
  [{ closed: { state: "finished", lead: "Closed on 26 Nov." } }, "Closed on 26 Nov.", "finished"],
  [{ stoppedSession: { sentence: "Open the session again." } }, "Stopped, and only you can start it again.", "failed"],
  [{ blocker: { sentence: "Allow access on your Mac.", user: true } }, "Stuck, and only you can fix it.", "failed"],
  [{ blocker: { sentence: "The index is rebuilding.", user: false } }, "Stuck.", "failed"],
  [{ question: { sentence: "The draft is ready." } }, "You decide.", "waiting"],
  [{ quiz: true }, "A quiz is open in the picker.", "in-progress"],
  [{ review: { verdict: "Do not merge yet.", sentence: "Two problems remain." } }, "Do not merge yet.", "failed"],
  [{ reopened: { lead: "Opened again on 26 Nov", detail: "for a repair." }, working: {} }, "Opened again on 26 Nov", "in-progress"],
  [{ working: { sentence: "Two agents are building." } }, "Two agents are building.", "in-progress"],
  [{ finished: { sentence: "The build passed." } }, "The build passed.", "finished"],
] as const;

for (const [i, [facts, lead, state]] of priorities.entries()) {
  test(`the status lead is ${lead} even with the next lower priority present`, () => {
    expect(statusLine(facts)).toMatchObject({ lead, state });
    const next = priorities[i + 1];
    if (next) expect(statusLine({ ...next[0], ...facts })).toEqual(statusLine(facts));
  });
}

test("only the recorded sentence accompanies a request and missing facts never borrow another status", () => {
  expect(statusLine({ question: {}, working: { sentence: "Unrelated work." } })).toEqual({ state: "waiting", lead: "You decide." });
  expect(statusLine({ question: { sentence: "The draft is ready." } }).detail).toBe("The draft is ready.");
  expect(statusLine({ working: {} })).toEqual({ state: "in-progress", lead: "Nothing is waiting on you." });
  expect(statusLine({ finished: {} })).toEqual({ state: "finished", lead: "Nothing is waiting on you." });
  expect(statusLine({ working: { sentence: "Checking." } }).detail).toBe("Nothing is waiting on you.");
  expect(statusLine({ finished: { sentence: "Checked." } }).detail).toBe("Nothing is waiting on you.");
});
