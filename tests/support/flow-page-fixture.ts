import { afterAll, beforeEach, expect } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { storedFolder } from "./flow-store.ts";
import { decisionBrief } from "./decision-brief.ts";

const SCRIPT = join(import.meta.dir, "..", "..", "plugin", "skills", "flow-page", "scripts", "flow-page.ts");

export const option = (label: string, extra: object = {}) => ({ label, does: `${label} does`, gains: [`${label} gain`], costs: [`${label} cost`], ...extra });

export const question = (ref: string, { again, options, ...extra }: Record<string, unknown> & { again?: string; options?: ReturnType<typeof option>[] } = {}) => {
  const choices = options ?? ["First", "Second"].map(label => option(label, {
    does: `${ref}: ${label} does`, gains: [`${ref}: ${label} gain`], costs: [`${ref}: ${label} cost`],
    ...(label === "First" ? { recommended: `${ref}: it is first` } : {}),
  }));
  return {
    ref,
    short_name: ref,
    title: `Which ${ref}?`,
    description: `Why ${ref} matters.`,
    needs: [{ need: `Understand why ${ref} changes the decision.`, kind: "prose" }],
    options: choices,
    brief: decisionBrief(ref, { recommended: choices.some(option => "recommended" in option), again: again ? `The earlier attempt ${again} did not settle ${ref}.` : undefined }),
    ...(again !== undefined ? { again } : {}),
    ...extra,
  };
};

export const contribution = (...items: object[]) => ({ version: 1, items });

export const round = (...questions: object[]) => ({ kind: "round", now: "The options are ready for the reader to compare.", questions });

export const card = (ref: string) => ({ ref, title: `Finding ${ref}`, label: "issue", blocking: true, impact: "Users see it.", action: "Fix it.", evidence: "a.ts:1" });

export const cards = (ref: string, ...entries: object[]) => ({ kind: "result", ref, shape: "cards", title: "Findings", entries });

/** What a revision of a Result says about itself. */
export const change = (extra: object = {}) => ({ what: "the wording.", why: "it was unclear.", ...extra });

export const topic = (ref: string, sources = ["GLOSSARY.md"]) => ({ kind: "topic", ref, title: `Topic ${ref}`, summary: "One line.", body: "Body.", sources });

export const background = (sources = ["GLOSSARY.md"]) => ({ kind: "background", title: "Context", summary: "One line.", sections: [{ heading: "Now", body: "How it works." }], sources });

export const answer = (question: string, response: object, reading?: object) => ({ kind: "answer", question, response, ...(reading ? { reading } : {}) });

export const picked = (question: string, ...picks: string[]) => answer(question, { status: "answered", picks });

export const decide = (...questions: string[]) => ({ kind: "close", decisions: questions.map((question) => ({ question, text: `${question} holds.` })) });

export const finish = (...retire: [string, string][]) => ({ kind: "stage", state: "finished", result: "Review complete.", meaning: ["The recorded decisions apply."], ...(retire.length ? { retire: retire.map(([question, reason]) => ({ question, reason })) } : {}) });

export const stageOfQuestion = (snap: any, id: string) => snap.stages.find((st: any) => st.questions.some((q: any) => q.id === id));

export const questionOf = (snap: any, id: string) => stageOfQuestion(snap, id).questions.find((q: any) => q.id === id);

export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

export const attachment = (ref: string, type: string, extra: object = {}) => ({ kind: "attachment", ref, type, caption: `Caption of ${ref}`, origin: `Origin of ${ref}`, ...extra });

export const CODE = "if (cart.size > limit) {\n\treturn  refuse();\n}\n";

type Run = { code: number; stdout: string; stderr: string; json: any };

export function flowPageFixture() {
  const fixture = {
    home: "",
    cwd: "",
    n: 0,
    observedFlows: new Set<string>(),
    observedSessions: new Set<string>(),
  };

  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-page-test-")));

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  beforeEach(() => {
    fixture.home = join(root, String(fixture.n), "home");
    fixture.cwd = join(root, String(fixture.n++), "work");
    mkdirSync(fixture.home, { recursive: true });
    mkdirSync(fixture.cwd, { recursive: true });
    fixture.observedFlows = new Set();
    fixture.observedSessions = new Set();
  });

  function run(args: string[], opts: { session?: string; stdin?: unknown } = {}): Run {
    const env: Record<string, string> = { PATH: process.env.PATH!, HOME: join(root, "default-home"), VSTACK_FLOW_HOST: "off" };
    if (opts.session) env.PI_SESSION_ID = opts.session;
    const stdin = opts.stdin === undefined ? "ignore" : new TextEncoder().encode(typeof opts.stdin === "string" ? opts.stdin : JSON.stringify(opts.stdin));
    const r = Bun.spawnSync([process.execPath, SCRIPT, ...args, "--home", fixture.home], { cwd: fixture.cwd, env, stdin, stdout: "pipe", stderr: "pipe" });
    const stdout = r.stdout.toString();
    let json: any;
    try {
      json = JSON.parse(stdout);
    } catch {
      json = undefined;
    }
    if (r.exitCode === 0 && json?.flow) {
      fixture.observedFlows.add(typeof json.flow === "string" ? json.flow : json.flow.id);
      if (opts.session) fixture.observedSessions.add(opts.session);
    }
    return { code: r.exitCode, stdout, stderr: r.stderr.toString(), json };
  }

  function openFlow(session = "s-1", skill = "grill-me"): any {
    const r = run(["open", "--status", "Reviewing the change.", "--goal", "Check the release before shipping.", "--title", "Checkout limits", "--skill", skill], { session });
    expect(r.stderr).toBe("");
    expect(r.code).toBe(0);
    return r.json;
  }

  const submit = (session: string | undefined, ...items: object[]) => run(["submit"], { session, stdin: contribution(...items) });

  const show = (flow: string) => run(["show", "--flow", flow]).json;

  function observed() {
    return {
      flows: [...fixture.observedFlows].map(flow => show(flow)),
      bindings: [...fixture.observedSessions].map(session => run(["bound"], { session }).json),
    };
  }

  const put = (rel: string, bytes: Uint8Array | string) => {
    mkdirSync(dirname(join(fixture.cwd, rel)), { recursive: true });
    writeFileSync(join(fixture.cwd, rel), bytes);
  };

  const bytesOf = (flow: string, attachment: string) => readFileSync(join(storedFolder(fixture.home, flow), show(flow).attachments.find((a: any) => a.id === attachment).file));

  return Object.assign(fixture, {
    run,
    openFlow,
    submit,
    show,
    observed,
    put,
    bytesOf,
  });
}
