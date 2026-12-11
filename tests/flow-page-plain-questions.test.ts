import { expect, test } from "bun:test";
import { contribution, flowPageFixture, option, round } from "./support/flow-page-fixture.ts";

const fixture = flowPageFixture();
const owner = {
  title: "Who owns releases?", description: "Both teams can help.",
  needs: [{ kind: "prose", need: "Compare ownership." }],
  brief: { unblocks: "Assign the work.", undo: "Transfer the next release.", ask_reason: "taste", evidence_checked: "Both teams can ship." },
  options: [option("Release team", { recommended: "They run the pipeline." }), option("Service team", { as_today: true })],
};
const publish = (command: string, question: object, ...items: object[]) => fixture.run([command], { session: "s-1", stdin: contribution(...items, round(question)) });
function refused(question: object, message: RegExp, ...items: object[]) {
  const checked = publish("validate", question, ...items);
  expect(checked.stderr).toMatch(message);
  expect(checked.code).toBe(1);
  expect(publish("submit", question, ...items)).toMatchObject({ code: 1, json: checked.json });
}

test("rule 3 counts the title, description and example but excludes details", () => {
  const { flow } = fixture.openFlow();
  const before = fixture.show(flow);
  const boundary = { ...owner, example: "word ".repeat(53).trim(), terms: [{ term: "Coverage", text: "word ".repeat(65) }] };
  refused({ ...boundary, example: `${boundary.example} more` }, /rule 3.*60 words/i);
  expect(fixture.show(flow)).toEqual(before);
  expect(publish("validate", boundary).code).toBe(0);
  expect(publish("submit", boundary).code).toBe(0);
});

test("rule 4 keeps file, decision and installed skill identifiers out of picker text and the lead", () => {
  fixture.openFlow();
  fixture.put(".omp/skills/triage-release/SKILL.md", "---\nname: triage-release\n---\n");
  for (const [field, value] of [["title", "Open notes.md?"], ["title", "Keep archive.7z?"], ["description", "Use src/reader now."], ["description", "Use client/views/reader now."], ["example", "Check ./notes first."], ["example", "Read ADR 0042."], ["description", "Use skill://grilling"], ["example", "Use /skill:grilling"], ["title", "Run flow-page?"], ["description", "Run triage-release first."]]) {
    refused({ ...owner, [field!]: value }, /rule 4.*no file.*skill/i);
  }
  refused({ ...owner, options: [option("Open /tmp", { as_today: true, recommended: "Fast." })] }, /rule 4/i);
  expect(publish("submit", { ...owner, description: "Try grilling the proposal. It follows our ADR." }).code).toBe(0);
  const slash = { ...owner, title: "Keep A/B testing?", description: "The teams share CI/CD.", example: "Compare the day/night shifts.", options: [option("Keep read/write access", { as_today: true, recommended: "It keeps both options." })] };
  const validated = publish("validate", slash);
  expect(validated.stderr).toBe("");
  expect(validated.code).toBe(0);
  expect(publish("submit", slash).code).toBe(0);
});

test("rule 6 requires one tradeoff, one line of recommendation and one as-today choice or reason", () => {
  fixture.openFlow();
  const options = [option("Release team", { recommended: "They run the pipeline." }), option("Service team", { as_today: true })];
  for (const key of ["gains", "costs"]) for (const items of [[], ["First", "Second"]]) {
    refused({ ...owner, options: [{ ...options[0], [key]: items }, options[1]] }, /rule 6.*exactly one/i);
  }
  refused({ ...owner, options: [{ ...options[0], recommended: "First\nSecond" }, options[1]] }, /rule 6.*one line/i);
  refused({ ...owner, options: [option("Local", { recommended: "Already staffed." })] }, /rule 6.*as_today/i);
  refused({ ...owner, options: [{ ...options[0], as_today: true }, options[1]] }, /rule 6.*as_today/i);
  refused({ ...owner, options, brief: { ...owner.brief, no_as_today: "Both are new." } }, /rule 6.*as_today/i);
  expect(publish("submit", { ...owner, options }).code).toBe(0);
  expect(publish("submit", { ...owner, options: [option("Operations", { recommended: "They have staff." })], brief: { ...owner.brief, no_as_today: "Nobody owns releases yet." } }).code).toBe(0);
});

test("rule 8 checks only the deciding figure, including the stored bytes when it is reused", () => {
  fixture.openFlow();
  const asset = { kind: "attachment", ref: "routes", type: "mermaid", path: "routes.mmd", caption: "Release owners", origin: "Design" };
  const figure = { kind: "option-diagram", attachment: "routes" };
  const question = { ...owner, needs: [{ kind: "option-diagram", need: "Compare the routes." }], figures: [figure] };
  const six = "flowchart TD\n Start -->|A| Local\n Start -->|B| Shared\n Local --> X --> Y --> Z";
  for (const [source, limit] of [[six + " --> Extra", /rule 8.*six nodes/i], [six.replace("|B|", "|C|"), /rule 8.*letter B/i], [six.replace("-->|B|", "-.->|B|"), /rule 8.*same.*style/i], [six.replace("-->|B|", "---|B|"), /rule 8.*letter B/i]] as const) {
    fixture.put("routes.mmd", source);
    refused(question, limit, asset);
  }
  fixture.put("routes.mmd", six);
  refused({ ...question, figures: [figure, figure] }, /rule 8.*at most one/i, asset);
  const accepted = publish("submit", { ...question, needs: [...question.needs, { kind: "context-diagram", need: "Read today's route." }], figures: [{ ...figure, kind: "context-diagram" }, figure] }, asset);
  expect(accepted.code).toBe(0);
  fixture.put("routes.mmd", "flowchart TD\n Bad --> Replacement");
  expect(publish("submit", { ...question, figures: [{ ...figure, attachment: accepted.json.refs.routes }] }).code).toBe(0);
});

test("clears accepts open or resolved blockers and bigger is a boolean, including on re-ask", () => {
  const { flow } = fixture.openFlow();
  const blocker = { kind: "blocker", ref: "ownership", text: "Release waits for an owner. Pick the responsible team." };
  const first = publish("submit", { ...owner, clears: "ownership", bigger: true, ref: "owner" }, blocker);
  expect(first.code).toBe(0);
  const { ownership, owner: again } = first.json.refs;
  expect(fixture.show(flow).stages[0].questions[0]).toMatchObject({ clears: ownership, bigger: true });
  const retry = { ...owner, again, clears: ownership, bigger: false, brief: { ...owner.brief, asked_again_because: "The picker expired." } };
  refused({ ...retry, clears: "missing" }, /blocker missing does not exist/i);
  refused({ ...retry, bigger: "yes" }, /bigger.*boolean/i);
  refused({ ...retry, description: "Read ADR 0037." }, /rule 4/i);
  expect(publish("submit", retry, { kind: "blocker", blocker: ownership, resolved: "Another release shipped." }).code).toBe(0);
});
