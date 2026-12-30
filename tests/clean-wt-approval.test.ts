import { afterEach, expect, test } from "bun:test";
import { parseHtmlForm, spansText } from "@oh-my-pi/pi-coding-agent/tools/html-form/parse";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "..", "plugin", "skills", "clean-wt", "scripts", "approval.ts");
const FLOW = join(import.meta.dir, "..", "plugin", "skills", "flow-page", "scripts", "flow-page.ts");
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

function fixture(count: number, names: string[] = []) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "clean-wt-approval-")));
  roots.push(root);
  const home = join(root, "home");
  const outside = join(root, "home-adjacent");
  mkdirSync(home);
  mkdirSync(outside);
  const targets = Array.from({ length: count }, (_, i) => {
    const name = names[i] ?? (i === 29 ? "checkout-30\u2028notes" : `checkout-${i + 1}`);
    const path = join(i === 30 ? outside : home, name);
    mkdirSync(path);
    writeFileSync(join(path, "remaining.txt"), `unmerged work ${i + 1}\n`);
    return {
      checkout: {
        path, entry: path, kind: "linked-worktree", verdict: "unused", owners: [], reasons: [],
        state: "dirty", automatic: false, unique_history: [], fingerprint: `v1:targeted:${(i + 1).toString(16).padStart(64, "0")}`,
      },
      repository: "example-repo",
      verdict: `Unmerged source changes in checkout ${i + 1}.`,
      contents: [{ category: "source", detail: `remaining.txt contains unmerged work ${i + 1}` }],
      integration: i === 30
        ? { evidence: "The targeted comparison found the staged change on the remote default, but not the working copy." }
        : { gap: `remaining.txt differs from verified remote default for checkout ${i + 1}` },
      classification: "unmerged source",
      risk: `Removing checkout ${i + 1} loses its remaining source changes.`,
      recommendation: [0, 13, 29].includes(i)
        ? { action: "keep", reason: "Preserve the unmerged source." }
        : { action: "remove", reason: "The investigator identified a disposable experiment." },
    };
  });
  return { root, input: { version: 1, targets } };
}

function plan(input: unknown, cwd: string) {
  const result = Bun.spawnSync([process.execPath, SCRIPT, "-"], {
    cwd, env: { ...process.env, HOME: join(cwd, "home") },
    stdin: new TextEncoder().encode(JSON.stringify(input)), stdout: "pipe", stderr: "pipe",
  });
  return { code: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
}

function flow(args: string[], cwd: string, input?: unknown) {
  const result = Bun.spawnSync([process.execPath, FLOW, ...args, "--home", join(cwd, "flow-home"), "--session", "approval-test", "--agent", "approval-test"], {
    cwd, env: { ...process.env, VSTACK_FLOW_HOST: "off" },
    stdin: input === undefined ? "ignore" : new TextEncoder().encode(JSON.stringify(input)), stdout: "pipe", stderr: "pipe",
  });
  return { code: result.exitCode, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
}

test("Flow offers one-line remove batches before keep batches without changing what each letter authorizes", () => {
  const { root, input } = fixture(31);
  const before = readdirSync(root).sort();
  const result = plan(input, root);
  expect(result.stderr).toBe("");
  expect(result.code).toBe(0);
  const output = JSON.parse(result.stdout);
  expect(output.rounds.map((round: any) => round.mapping.length)).toEqual([26, 2, 3]);
  expect(readdirSync(root).sort()).toEqual(before);
  expect(output).not.toHaveProperty("selected");
  expect(output).not.toHaveProperty("approved");

  expect(output.rounds[0].mapping[0]).toEqual({
    letter: "A", label: "Checkout 1: checkout 2 · example repo · Agent says remove",
    path: input.targets[1].checkout.path, fingerprint: input.targets[1].checkout.fingerprint,
    recommendation: "remove",
  });
  expect(output.rounds[1].mapping[1]).toEqual({
    letter: "B", label: "Checkout 28: checkout 31 · example repo · Agent says remove",
    path: input.targets[30].checkout.path, fingerprint: "v1:targeted:000000000000000000000000000000000000000000000000000000000000001f",
    recommendation: "remove",
  });
  expect(output.rounds[2].mapping[0]).toEqual({
    letter: "A", label: "Checkout 1: checkout 1 · example repo · Agent says keep",
    path: input.targets[0].checkout.path, fingerprint: input.targets[0].checkout.fingerprint,
    recommendation: "keep",
  });
  const mappedTargets = output.rounds.flatMap((round: any) => round.mapping.map(({ path, fingerprint }: any) => ({ path, fingerprint })));
  expect(mappedTargets).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 31, 1, 14, 30]
    .map((n) => {
      const { path, fingerprint } = input.targets[n - 1].checkout;
      return { path, fingerprint };
    }));

  const opened = flow(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "clean-wt", "--title", "Cleanup approval fixture"], root);
  expect(opened.code).toBe(0);
  const { flow: flowId, stage } = JSON.parse(opened.stdout);
  for (const [roundIndex, round] of output.rounds.entries()) {
    const items = round.contribution.items;
    expect(items.map((item: any) => item.kind)).toEqual(["round"]);
    expect(items[0].questions).toHaveLength(1);
    const question = items[0].questions[0];
    const group = roundIndex < 2 ? "Agent says remove" : "Agent says keep";
    expect(question.title).toContain(group);
    expect(items[0].now).toContain(`"${group}" batch`);
    expect(question.ref).toBe(round.question_ref);
    expect(question).not.toHaveProperty("results");
    const visible = JSON.stringify(question);
    expect(visible).not.toMatch(/remaining\.txt|unmerged source|loses its remaining source|disposable experiment|Preserve the unmerged source/);
    expect(question.multi).toBe(true);
    expect(question.options.length).toBeLessThanOrEqual(26);
    expect(question.options).toHaveLength(round.mapping.length);
    for (const [i, option] of question.options.entries()) {
      expect(option.label).toBe(round.mapping[i].label);
      expect(option.label.endsWith(group)).toBe(true);
      const target = input.targets.find(t => t.checkout.path === round.mapping[i].path)!;
      expect(option.does).toContain(target.repository);
      expect(option.does).toContain(target.verdict);
      expect(visible).not.toContain(round.mapping[i].fingerprint);
      expect(Object.keys(option).sort()).toEqual(["costs", "does", "gains", "label"]);
      expect(option.gains).toHaveLength(1);
      expect(option.costs).toHaveLength(1);
      for (const line of [option.label, option.does, ...option.gains, ...option.costs]) {
        expect(line).not.toMatch(/[\r\n\u0085\u2028\u2029]/);
      }
    }
    const validated = flow(["validate", "--flow", flowId, "--stage", stage, "-"], root, round.contribution);
    expect(validated.stderr).toBe("");
    expect(validated.code).toBe(0);
    expect(JSON.parse(validated.stdout)).toEqual({ ok: true, diagnostics: [] });
    const published = flow(["submit", "--flow", flowId, "--stage", stage, "-"], root, round.contribution);
    expect(published.code).toBe(0);
    const receipt = JSON.parse(published.stdout);
    const asked = receipt.ask.questions[0];
    expect(asked.multi).toBe(true);
    expect(receipt.ask.html).not.toContain("Targeted inventory");
    expect(asked).not.toHaveProperty("recommended");
    expect(receipt.ask.html).not.toMatch(/<input[^>]* checked>/);
    expect(asked.options.map(({ label }: any) => label)).toEqual(
      round.mapping.map(({ letter, label }: any) => `${letter}. ${label}`),
    );
    expect(asked.options.every((option: any) => !option.recommended)).toBe(true);
    const response = roundIndex === 1 ? { status: "answered", picks: ["B"] } : { status: "empty" };
    expect(flow(["submit", "--flow", flowId, "--stage", stage, "-"], root, {
      version: 1, items: [{ kind: "answer", question: asked.id, response }],
    }).code).toBe(0);
    const shown = JSON.parse(flow(["show", "--flow", flowId], root).stdout);
    const recorded = shown.stages.flatMap((stage: any) => stage.questions).find((question: any) => question.id === asked.id);
    expect(recorded.brief).toMatchObject({
      ask_reason: "irreversible",
      evidence_checked: `Targeted inventory found no live owner, protection reason, or unique commit history for ${round.mapping.length} dirty ${round.mapping.length === 1 ? "checkout" : "checkouts"}. None qualified for automatic removal. The integration check reported gaps for ${roundIndex === 1 ? 1 : round.mapping.length} of them.`,
    });
    expect(recorded.answer.response).toEqual(response);
    if (roundIndex === 1) {
      expect(recorded.answer.picks).toEqual([`B. ${round.mapping[1].label}`]);
      expect(recorded.open).toBe(false);
    } else expect(recorded.open).toBe(true);
  }
  for (const target of input.targets) {
    expect(existsSync(target.checkout.path)).toBe(true);
    expect(readFileSync(join(target.checkout.path, "remaining.txt"), "utf8")).toMatch(/^unmerged work /);
  }
});

test("Flow receipt labels distinguish names with invisible characters without changing the pick identities", () => {
  const { root, input } = fixture(2, ["wt-alpha", "wt-\u200balpha"]);
  for (const target of input.targets) {
    target.verdict = "Unmerged changes";
    target.recommendation = { action: "remove", reason: "The investigator identified a disposable experiment." };
  }
  const planned = plan(input, root);
  expect(planned.stderr).toBe("");
  expect(planned.code).toBe(0);
  const [round] = JSON.parse(planned.stdout).rounds;

  const opened = flow(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "clean-wt", "--title", "Cleanup approval fixture"], root);
  expect(opened.code).toBe(0);
  const { flow: flowId, stage } = JSON.parse(opened.stdout);
  const published = flow(["submit", "--flow", flowId, "--stage", stage, "-"], root, round.contribution);
  expect(published.stderr).toBe("");
  expect(published.code).toBe(0);
  const [asked] = JSON.parse(published.stdout).ask.questions;
  const labels = [
    "A. Checkout 1: wt alpha · example repo · Agent says remove",
    "B. Checkout 2: wt alpha · example repo · Agent says remove",
  ];
  expect(asked.options.map(({ label }: { label: string }) => label)).toEqual(labels);
  expect(round.mapping).toEqual(input.targets.map(({ checkout: { path, fingerprint } }, i) => ({
    letter: labels[i][0], label: labels[i].slice(3), path, fingerprint, recommendation: "remove",
  })));
});

test("the native confirmation identifies same-named checkouts beside their unchanged checkbox values", () => {
  const { root, input } = fixture(2);
  for (const [i, target] of input.targets.entries()) {
    const parent = i === 0 ? "left & 'old'" : "right <new>  copy";
    target.checkout.path = target.checkout.entry = join(root, parent, "work");
    target.repository = i === 0 ? "team/one&two" : "team/one<two> ";
    target.verdict = i === 0 ? 'Unique draft "draft.ts".' : "Loses <input type=checkbox>.";
    target.recommendation.action = "remove";
  }
  const planned = plan(input, root);
  expect(planned.stderr).toBe("");
  const [round] = JSON.parse(planned.stdout).rounds;
  expect(flow(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "clean-wt", "--title", "Cleanup approval fixture"], root).code).toBe(0);
  const published = flow(["submit", "-"], root, round.contribution);
  expect(published.stderr).toBe("");
  const { ask, refs } = JSON.parse(published.stdout);
  const { fields } = parseHtmlForm(ask.html);
  expect(fields).toHaveLength(1);
  const [field] = fields;
  if (field.kind !== "choice") throw new Error("expected a native checkbox group");
  expect(field.name).toBe(refs[round.question_ref]);
  expect(field.multi).toBe(true);
  const values = [
    "A. Checkout 1: work · team one two · Agent says remove",
    "B. Checkout 2: work · team one two · Agent says remove",
  ];
  expect(field.options.map(o => o.value)).toEqual(values);
  expect(field.options.map(o => o.checked)).toEqual([false, false]);
  for (const [i, target] of input.targets.entries()) {
    const path = i === 0 ? target.checkout.path : join(root, "right <new>\\u0020\\u0020copy", "work");
    const repository = i === 0 ? target.repository : "team/one<two>\\u0020";
    expect(spansText(field.options[i].label)).toBe(`${values[i]} · ${path} · ${repository} · ${target.verdict}`);
    expect(round.mapping[i]).toMatchObject({ letter: values[i][0], label: values[i].slice(3), path: target.checkout.path, fingerprint: target.checkout.fingerprint });
  }
  const replay = JSON.parse(flow(["submit", "-"], root, round.contribution).stdout);
  expect(replay.repeated).toBe(true);
  expect(replay.ask).toEqual(ask);
});

test("a receipt without the investigated facts on its own checkboxes cannot authorize a removal", () => {
  const { root, input } = fixture(2);
  input.targets[1].repository = "second-repo";
  const planned = plan(input, root);
  expect(planned.stderr).toBe("");
  const [round] = JSON.parse(planned.stdout).rounds;
  const args = ["check-form", join(root, "investigation.json"), round.question_ref, join(root, "receipt.json")];
  writeFileSync(args[1], JSON.stringify(input));
  expect(flow(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--skill", "clean-wt", "--title", "Cleanup approval fixture"], root).code).toBe(0);
  const published = flow(["submit", "-"], root, round.contribution);
  expect(published.stderr).toBe("");
  const receipt = JSON.parse(published.stdout);
  const check = (html: string) => {
    writeFileSync(args[3], JSON.stringify({ ...receipt, ask: { ...receipt.ask, html } }));
    return Bun.spawnSync([process.execPath, SCRIPT, ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  };
  expect(check(receipt.ask.html).exitCode).toBe(0);
  const target = input.targets[1];
  for (const [fact, replacement] of [
    [target.checkout.path, input.targets[0].checkout.path],
    [target.repository, ""],
    [target.verdict, ""],
  ]) {
    const displaced = receipt.ask.html.replace(fact, replacement).replace("</form>", `<p>${fact}</p></form>`);
    const refused = check(displaced);
    expect(refused.exitCode).toBe(2);
    expect(refused.stderr.toString()).toContain("does not match");
  }
});

test.each([
  ["verdict", undefined],
  ["verdict", " \t "],
  ["verdict", "First line\nsecond line"],
  ["verdict", "First line\rsecond line"],
  ["verdict", "First line\u2028second line"],
  ["repository", undefined],
  ["repository", " "],
  ["repository", "repo\nother"],
] as const)("invalid %s (%j) identifies the checkout and refuses the whole plan", (field, value) => {
  const { root, input } = fixture(2);
  const [first, second] = input.targets;
  const result = plan({ version: 1, targets: [first, { ...second, [field]: value }] }, root);
  expect(result.code).toBe(2);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain(second.checkout.path);
  expect(result.stderr).toContain(field);
});

test.each(["old-format", "discovery"])("an approval fingerprint in %s format requires a new inventory", (format) => {
  const { root, input } = fixture(1);
  const target = input.targets[0];
  const digest = "a".repeat(64);
  target.checkout.fingerprint = format === "discovery" ? `v1:discovery:${digest}` : digest;
  const result = plan(input, root);
  expect(result.code).toBe(2);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("run a new inventory");
  expect(readFileSync(join(target.checkout.path, "remaining.txt"), "utf8")).toBe("unmerged work 1\n");
});

test("the planner rejects duplicate paths, protected records, and malformed investigation evidence without emitting a partial plan", () => {
  const { root, input } = fixture(1);
  const target = input.targets[0];
  const withTarget = (patch: object) => ({ version: 1, targets: [{ ...target, ...patch }] });
  const withCheckout = (patch: object) => withTarget({ checkout: { ...target.checkout, ...patch } });
  const invalid: unknown[] = [
    { version: 1, targets: [target, target] },
    ...[
      { verdict: "owned" }, { verdict: "uncertain" }, { state: "unknown" }, { state: "not checked" }, { state: "clean" },
      { automatic: true }, { automatic: undefined }, { kind: "excluded" }, { kind: "foreign" },
      { kind: ["ovnfs"] }, { kind: ["linked-worktree"] }, { kind: { toString: "ovnfs" } },
      { owners: [{ type: "session", id: "live-owner" }] }, { owners: undefined },
      { reasons: ["ownership evidence unavailable"] }, { unique_history: [{ ref: "refs/stash", sha: "a".repeat(40) }] },
      { unique_history: undefined }, { path: "relative/checkout" }, { path: "/" },
      { path: `${root}/checkout/../other` }, { path: `${root}/checkout\nother` },
      { fingerprint: `v1:targeted:${"a".repeat(63)}` }, { fingerprint: `v1:targeted:${"A".repeat(64)}` }, { fingerprint: undefined },
    ].map(withCheckout),
    ...[
      { contents: [] }, { contents: undefined }, { contents: [{ category: "source", detail: " " }] },
      { contents: [{ category: "unclassified", detail: "remaining.txt" }] },
      { integration: {} }, { integration: { evidence: "merged", gap: "not checked" } }, { integration: { gap: " " } },
      { integration: undefined }, { classification: "" }, { risk: " " },
      { recommendation: { action: "remove", reason: "" } }, { recommendation: { action: "approve", reason: "disposable" } },
      { recommendation: undefined },
    ].map(withTarget),
    null, { version: 2, targets: [target] }, { version: 1 }, { version: 1, targets: [null] },
  ];
  for (const bad of invalid) {
    const result = plan(bad, root);
    expect(result.code).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("clean-wt approval:");
    expect(readFileSync(join(target.checkout.path, "remaining.txt"), "utf8")).toBe("unmerged work 1\n");
  }
});

test("noncanonical path aliases and fingerprint suffixes cannot create another approval identity", () => {
  const { root, input } = fixture(1);
  const target = input.targets[0];
  const alias = { ...target, checkout: { ...target.checkout, path: `${target.checkout.path}/` } };
  const invalid = [
    { version: 1, targets: [target, alias] },
    { version: 1, targets: [alias] },
    { version: 1, targets: [{ ...target, checkout: { ...target.checkout, fingerprint: `${target.checkout.fingerprint}\n` } }] },
  ];
  for (const bad of invalid) {
    const result = plan(bad, root);
    expect(result.code).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("clean-wt approval:");
  }
});

function partlyDeletedTarget(root: string, state: "dirty" | "clean", unverified: { path: string; files: number; bytes: number }[]) {
  const entry = join(root, "home", "t-partly");
  const path = join(entry, "m");
  mkdirSync(path, { recursive: true });
  const source = join(root, "home", "source-repo");
  return {
    checkout: {
      path, entry, kind: "task-isolation", outcome: "partly deleted", verdict: "unused", owners: [], reasons: [],
      state, automatic: false, unique_history: [], fingerprint: `v1:targeted:${"c".repeat(64)}`,
      source_git_dir: join(source, ".git"),
      partly_deleted: { size_bytes: 4096, owner_marker: null, source_checkout: source, unverified_ignored: unverified },
    },
    repository: "source-repo",
    verdict: "Partly deleted task copy; removal deletes node_modules without byte proof.",
    contents: [{ category: "generated-metadata", detail: "node_modules/local-fix.js, never byte-read" }],
    integration: { gap: "The copy has no Git metadata; only path-and-blob matches were checked." },
    classification: "unresolved",
    risk: "node_modules may hold a hand edit.",
    recommendation: { action: "keep", reason: "Unverified ignored content remains." },
  };
}

test.each(["dirty", "clean"] as const)("a %s partly deleted copy is offered with its source and its unverified ignored content", (state) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "clean-wt-approval-")));
  roots.push(root);
  const unverified = state === "dirty" ? [{ path: "node_modules", files: 1, bytes: 11 }, { path: "pkg/.DS_Store", files: 1, bytes: 6148 }] : [];
  const target = partlyDeletedTarget(root, state, unverified);

  const result = plan({ version: 1, targets: [target] }, root);

  expect(result.stderr).toBe("");
  expect(result.code).toBe(0);
  const [round] = JSON.parse(result.stdout).rounds;
  expect(round.mapping).toEqual([expect.objectContaining({
    path: target.checkout.path, fingerprint: target.checkout.fingerprint, source: join(root, "home", "source-repo"), recommendation: "keep",
  })]);
  const [option] = round.contribution.items[0].questions[0].options;
  expect(option.costs).toEqual(state === "dirty"
    ? ["Discards local changes in that copy.", "Deletes 2 ignored files (6.2 kB) that were never compared: node_modules, pkg/.DS_Store."]
    : ["Discards local changes in that copy."]);
});

test("a partly deleted copy without a comparison source cannot be offered", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "clean-wt-approval-")));
  roots.push(root);
  const target = partlyDeletedTarget(root, "dirty", []);
  const { source_checkout: _, ...facts } = target.checkout.partly_deleted;
  const { source_git_dir: __, ...checkout } = { ...target.checkout, partly_deleted: facts };

  const result = plan({ version: 1, targets: [{ ...target, checkout }] }, root);

  expect(result.code).toBe(2);
  expect(result.stderr).toContain("source");
});

test("a partly deleted copy without a targeted fingerprint cannot be offered", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "clean-wt-approval-")));
  roots.push(root);
  const target = partlyDeletedTarget(root, "dirty", []);

  const result = plan({ version: 1, targets: [{ ...target, checkout: { ...target.checkout, fingerprint: "" } }] }, root);

  expect(result.code).toBe(2);
  expect(result.stderr).toContain("fingerprint");
});
