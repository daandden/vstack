import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { ASK_REASONS, isObj, Refusal, VISUAL_KINDS, type Obj } from "./fields.ts";
import { END_STATES } from "./progress.ts";

export type Diagnostic = { code: string; path: string; message: string; allowed?: readonly unknown[] | string };
export type Contract = {
  type: "object" | "array" | "string" | "number" | "boolean" | "literal" | "union" | "record" | "unknown";
  purpose?: string;
  fields?: Record<string, Contract>;
  required?: readonly string[];
  oneOf?: readonly string[];
  items?: Contract;
  min?: number;
  max?: number;
  integer?: boolean;
  values?: readonly unknown[];
  variants?: Record<string, Contract>;
  discriminator?: string;
  select?: (value: Obj) => Contract;
  expected?: string;
  selection?: string;
  diagnosticPrefix?: string;
  check?: (value: Obj, path: string) => Diagnostic[];
};
const string: Contract = { type: "string" };
const number: Contract = { type: "number" };
const boolean: Contract = { type: "boolean" };
const enumeration = (...values: unknown[]): Contract => ({ type: "literal", values });
const array = (items: Contract, min = 1, max?: number): Contract => ({ type: "array", items, min, ...(max === undefined ? {} : { max }) });
const strings: Contract = { ...array({ ...string, expected: "non-empty string" }), expected: "array of non-empty strings" };
const unknown: Contract = { type: "unknown", expected: "field value checked against the target Result" };
const object = (fields: Record<string, Contract>, required = Object.keys(fields)): Contract => ({ type: "object", fields, required });
const union = (variants: Record<string, Contract>, discriminator?: string): Contract => ({ type: "union", variants, ...(discriminator ? { discriminator } : {}) });
const optional = (required: Record<string, Contract>, extra: Record<string, Contract> = {}) => object({ ...required, ...extra }, Object.keys(required));
const ref = string;
const figureContract = (extra: Record<string, Contract> = {}) => {
  const fields = { kind: enumeration(...Object.keys(VISUAL_KINDS).filter(k => k !== "prose")), ...extra };
  return union({ attachment: optional({ attachment: ref }, fields), text: optional({ text: string }, fields) });
};
const figure = figureContract();
const questionFigure = figureContract({ problem: enumeration("before", "after") });
const canonical = union({ file: object({ file: string }), commit: object({ commit: string }), tracker: object({ tracker: string, revision: string }) });
const axes = array(optional({ axis: enumeration("standards", "spec", "blast-radius"), status: enumeration("findings", "clean", "skipped", "unavailable", "blocked") }, { reason: string }));
const card = optional({ title: string, label: string, blocking: boolean, impact: string, action: string, evidence: string }, { ref });
export const REPAIRS = ["not-started", "being-fixed", "fixed", "not-tested", "skipped"] as const;
export const PROOF_OUTCOMES = ["passed", "failed", "skipped"] as const;
const proofs = optional({
  title: string,
  entries: array(optional({ tested: string, outcome: enumeration(...PROOF_OUTCOMES), failure: string }, { detail: string, evidence: string })),
}, { summary: string });
export const OUTCOMES = ["succeeded", "failed", "blocked", "skipped", "unknown", "noted"] as const;
const eventOutcome = {
  ...union({ state: enumeration(...OUTCOMES), described: object({ state: enumeration(...OUTCOMES, "picked"), text: string }) }),
  expected: "an event outcome or { state, text }",
};
const entryContracts = {
  cards: card,
  review: optional({ ...card.fields!, axis: enumeration("standards", "spec", "blast-radius"), location: string }, {
    repair: { ...enumeration(...REPAIRS), selection: "required for blocking findings" }, diff: string,
  }),
  ledger: optional({ claim: string, status: enumeration("confirmed", "cleared", "unproven"), evidence: string, missing_proof: string, consequence: string }, { ref }),
  table: optional({ cells: { ...array({ type: "string", expected: "string" }, 0) } }, { ref }),
  code: { ...optional({ file: string }, { ref, line: { ...number, integer: true, min: 1 }, mark: { ...number, integer: true, min: 1 }, revision: string, language: string, code: string, diff: string, note: string }), oneOf: ["code", "diff"] },
  timeline: optional({ title: string, outcome: eventOutcome }, { ref, time: string, detail: string, evidence: string, attachments: strings }),
} satisfies Record<string, Contract>;
entryContracts.review.required = [...card.required!, "axis", "location"];
const table: Contract = object({ columns: strings, rows: array(object({ cells: array({ type: "string", expected: "string" }) })) });
const checkCells = (value: Obj, path: string): Diagnostic[] => {
  if (!Array.isArray(value.columns) || !Array.isArray(value.rows)) return [];
  const width = value.columns.length;
  return value.rows.flatMap((row, index) => isObj(row) && Array.isArray(row.cells) && row.cells.length !== width
    ? [{ code: "invalid_length", path: `${path}.rows[${index}].cells`, message: `cells must list ${width} strings, one per column`, allowed: `${width} strings, one per column` }] : []);
};
table.check = checkCells;
const block = union({ table: object({ table }), prose: object({ prose: string }), list: optional({ list: strings }, { ordered: boolean }), steps: object({ steps: array(object({ title: string, text: string })) }), code: optional({ code: string }, { language: string, source: string }), figure: object({ figure: ref }) });
const uncertainty = union({ plusminus: object({ plusminus: { ...number, min: 0 }, of: string }), low: object({ low: number, high: number, of: string }) });
const points = array(object({ x: number, y: number }));
const measuredValue = optional({ series: ref }, {
  value: number, points,
  samples: { type: "union", variants: { count: { ...number, integer: true, min: 1 }, raw: array(number) }, expected: "positive integer count or non-empty array of finite numbers" },
  uncertainty,
});
const missingMeasurement = object({ series: ref, missing: string });
const measured: Contract = { type: "union", variants: { measured: measuredValue, missing: missingMeasurement }, select: value => value.missing !== undefined ? missingMeasurement : measuredValue };
const bar = optional({}, { label: string, date: string, value: { ...number, min: 0 }, missing: string, marked: boolean });
bar.oneOf = ["label", "date"];
bar.check = (value, path) => {
  if (typeof value.date === "string" && (!/^\d{4}-\d{2}-\d{2}$/.test(value.date) || !Number.isFinite(Date.parse(value.date)) || !new Date(value.date).toISOString().startsWith(value.date))) {
    return [{ code: "invalid_value", path: `${path}.date`, message: "give a calendar date as YYYY-MM-DD" }];
  }
  if ((value.value === undefined) === (value.missing === undefined)) return [{ code: "invalid_union", path, message: "give one value or a reason it is missing" }];
  return [];
};
const chartFields = { name: string, unit: string };
const chartExtras = { note: string, finding: optional({ title: string }, { detail: string }) };
const barChart = optional({ ...chartFields, bars: array(bar) }, chartExtras);
function checkBars(value: Obj, path: string): Diagnostic[] {
  if (!Array.isArray(value.bars)) return [];
  const dated = isObj(value.bars[0]) && value.bars[0].date !== undefined;
  const labels = new Set<string>();
  return value.bars.flatMap((b, i) => {
    if (!isObj(b)) return [];
    const key = dated ? b.date : b.label;
    if (typeof key !== "string") return [{ code: "invalid_value", path: `${path}.bars[${i}]`, message: "use dates or labels throughout one chart" }];
    if (labels.has(key)) return [{ code: "invalid_value", path: `${path}.bars[${i}]`, message: `duplicate bar: ${key}` }];
    labels.add(key);
    return [];
  });
}
barChart.check = checkBars;
const measurement = optional({ ref, ...chartFields }, {
  ...chartExtras, bars: array(bar), values: array(measured), x_unit: string,
  chart: enumeration("line", "scatter", "histogram"), better: enumeration("lower", "higher"), verdict: enumeration("better", "worse", "no-difference", "inconclusive"),
});
measurement.oneOf = ["values", "bars"];
measurement.check = (value, path) => {
  if (value.x_unit !== undefined && value.chart !== "line" && value.chart !== "scatter") return [{ code: "invalid_value", path: `${path}.x_unit`, message: "x_unit needs a line or scatter chart" }];
  if (value.bars !== undefined) return value.chart === undefined ? checkBars(value, path)
    : [{ code: "invalid_value", path: `${path}.chart`, message: "bars replace chart and values" }];
  if (!Array.isArray(value.values)) return [];
  if (value.chart !== undefined && value.values.every(v => isObj(v) && v.missing !== undefined)) {
    return [{ code: "invalid_chart_data", path: `${path}.values`, message: "a chart needs at least one measured series", allowed: "at least one series with chart data" }];
  }
  return value.values.flatMap((v, i): Diagnostic[] => {
    if (!isObj(v) || v.missing !== undefined) return [];
    const at = `${path}.values[${i}]`;
    const diagnostics: Diagnostic[] = [];
    const require = (field: string, expected: string) => {
      if (v[field] === undefined) diagnostics.push({ code: "required_field", path: `${at}.${field}`, message: `needs ${field}`, allowed: expected });
    };
    if (value.chart === "line" || value.chart === "scatter") {
      require("points", "non-empty array of { x: number, y: number }");
      if (Array.isArray(v.samples)) diagnostics.push({ code: "invalid_type", path: `${at}.samples`, message: "point charts use a sample count", allowed: "positive integer" });
    } else if (value.chart === "histogram") {
      require("samples", "non-empty array of finite numbers");
      if (v.samples !== undefined && !Array.isArray(v.samples)) diagnostics.push({ code: "invalid_type", path: `${at}.samples`, message: "histograms need raw samples", allowed: "non-empty array of finite numbers" });
      if (v.points !== undefined) diagnostics.push({ code: "invalid_value", path: `${at}.points`, message: "histograms use samples, not points", allowed: "omit points" });
    } else if (value.chart === undefined) {
      require("value", "finite number");
      if (v.points !== undefined) diagnostics.push({ code: "invalid_value", path: `${at}.points`, message: "points need a line or scatter chart", allowed: ["line", "scatter"] });
      if (Array.isArray(v.samples)) diagnostics.push({ code: "invalid_type", path: `${at}.samples`, message: "scalar measurements use a sample count", allowed: "positive integer" });
    }
    return diagnostics;
  });
};
const condition: Contract = { type: "union", select: value => condition.variants!["all" in value ? "all" : "any" in value ? "any" : "not" in value ? "not" : "value"]! };
const literal: Contract = { type: "union", variants: { string: { type: "string", expected: "string" }, number, boolean }, expected: "string, finite number, or boolean" };
condition.variants = { all: object({ all: array(condition) }), any: object({ any: array(condition) }), not: object({ not: condition }), value: optional({ value: ref }, Object.fromEntries(["eq", "ne", "lt", "le", "gt", "ge"].map(k => [k, literal]))) };
const effect: Contract = { type: "union", variants: { add: object({ add: number }), toggle: object({ toggle: enumeration(true) }), literal }, select: value => effect.variants!["add" in value ? "add" : "toggle"]! };
const demo = optional({
  states: array(optional({ name: ref, label: string }, { description: string }), 1, 32), start: ref,
  actions: array(object({ name: ref, label: string, transitions: array(optional({}, { from: strings, when: condition, to: ref, set: { type: "record", items: effect, min: 1 } }), 1, 16) }), 1, 32),
}, { values: array(object({ name: ref, label: string, initial: literal }), 1, 16) });
const quizAnswer = union({ choice: object({ choice: ref }), text: optional({ text: strings }, { case_sensitive: boolean }), number: optional({ number }, { tolerance: { ...number, min: 0 } }) });
const change: Contract = {
  ...optional({ why: string }, { what: string, added: string, title: string, location: string, diff: string }),
  selection: "required for a new revision: why, with exactly one of what or added. A new repair state of a finding is itself what changed, so it needs only why. diff shows the changed lines and needs location",
  check: (value, path) => (value.diff === undefined) === (value.location === undefined) ? []
    : [{ code: "invalid_union", path, message: "give diff and location together, or neither" }],
};
function checkChange(value: unknown, path: string, needsWhat = true): Diagnostic[] {
  if (value === undefined) return [{ code: "required_field", path: `${path}.change`, message: "say what changed in this revision and why", allowed: "{ what or added, why }" }];
  if (!isObj(value)) return [];
  const given = ["what", "added"].filter(key => value[key] !== undefined).length;
  return given === 1 || given === 0 && !needsWhat ? []
    : [{ code: "invalid_union", path: `${path}.change`, message: "give exactly one of what or added", allowed: ["what", "added"] }];
}
const shared = { ref, summary: string, attachments: strings, canonical, revises: ref, change };
const result = (purpose: string, fields: Record<string, Contract>, extra: Record<string, Contract> = {}): Contract => ({ ...optional({ kind: enumeration("result"), shape: string, title: string, ...fields }, { ...shared, ...extra }), purpose });

export const resultContracts: Record<string, Contract> = {
  cards: result("Present findings or actions as individual cards.", { entries: array(entryContracts.cards) }),
  ledger: result("Track claims, evidence, missing proof, and consequences.", { entries: array(entryContracts.ledger) }),
  table: result("Compare rows under shared columns.", { columns: array({ ...union({ text: string, column: optional({ label: string }, { type: enumeration("text", "number", "status") }) }), expected: "string or column object" }), rows: array(entryContracts.table) }, { label: string }),
  document: result("Explain a topic in ordered sections with text, tables, code, and figures.", { sections: array(object({ heading: string, blocks: array(block) })) }, { label: string, citations: array(object({ ref, source: string })), limitations: strings, sources: strings }),
  prototype: { ...result("Let readers try sample answer rows, a state demo or a runnable artifact.", {}, {
    demo, artifact: ref, rows: array(object({ q: { ...number, integer: true, min: 1 }, title: string, answer: string, detail: string })),
  }), oneOf: ["demo", "artifact", "rows"] },
  comparison: result("Assess alternatives against criteria and record a verdict.", {
    alternatives: array(optional({ ref, name: string }, { summary: string, attachments: strings }), 2),
    criteria: array(optional({ ref, name: string }, { description: string })),
    assessments: array(optional({ alternative: ref, criterion: ref, finding: string }, { evidence: string, score: { ...number, min: 0 } })),
    verdict: optional({ outcome: enumeration("chosen", "tie", "inconclusive"), reason: string }, { alternative: ref }),
  }, { label: string, max_score: number, method: string, limits: string }),
  metrics: result("Report measured values, baselines, and uncertainty.", { workload: string, outcome: string, series: array(optional({ ref, label: string }, { baseline: enumeration(true) })), measurements: array(measurement) }, { environment: string }),
  code: result("Show source excerpts or unified diffs with file locations.", { entries: array(entryContracts.code) }, { label: string }),
  timeline: result("Record events and their outcomes in publication order.", { entries: array(entryContracts.timeline) }, { label: string }),
  quiz: result("Offer optional practice in the picker.", { questions: array(optional({ ref, prompt: string, answer: quizAnswer, explanation: string }, { context: string, choices: array(optional({ ref, label: string }, { detail: string })) })) }),
  script: result("Show how to run a script, what it leaves and how to check success.", { commands: string, leaves: string, worked: string }, { before: string }),
  review: result("Report standards, spec, and blast-radius review findings.", { axes, entries: array(entryContracts.review, 0) }, { proofs }),
};
for (const [shape, contract] of Object.entries(resultContracts)) contract.fields!.shape = enumeration(shape);
resultContracts.comparison!.check = (value, path) => {
  const max = value.max_score;
  if (typeof max === "number" && max <= 0) return [{ code: "out_of_range", path: `${path}.max_score`, message: "max_score must be positive" }];
  if (typeof max === "number" && Array.isArray(value.criteria) && !Number.isFinite(max * value.criteria.length)) {
    return [{ code: "out_of_range", path: `${path}.max_score`, message: "the maximum total must be finite" }];
  }
  if (!Array.isArray(value.assessments)) return [];
  return value.assessments.flatMap((a, i) => {
    if (!isObj(a) || typeof a.score !== "number") return [];
    if (max === undefined) return [{ code: "required_field", path: `${path}.max_score`, message: "scores need a shared max_score" }];
    return typeof max === "number" && a.score > max
      ? [{ code: "out_of_range", path: `${path}.assessments[${i}].score`, message: `score exceeds max_score of ${max}` }] : [];
  });
};
resultContracts.metrics!.required = resultContracts.metrics!.required!.filter(key => key !== "series");
resultContracts.metrics!.check = (value, path) => value.series === undefined && Array.isArray(value.measurements) && value.measurements.some(m => isObj(m) && m.values !== undefined)
  ? [{ code: "required_field", path: `${path}.series`, message: "measurements with values need series" }] : [];
resultContracts.table!.check = checkCells;
for (const contract of Object.values(resultContracts)) {
  const { check } = contract;
  contract.check = (value, path) => [
    ...(value.revises !== undefined ? checkChange(value.change, path)
      : value.change === undefined ? [] : [{ code: "invalid_value", path: `${path}.change`, message: "change goes with revises" }]),
    ...(check?.(value, path) ?? []),
  ];
}

const decisionBrief = optional({
  unblocks: string,
  undo: { ...string, diagnosticPrefix: "Rule 7: say how hard the choice is to undo; " },
  ask_reason: { ...enumeration(...Object.keys(ASK_REASONS)), diagnosticPrefix: "Settle-or-ask test: " },
  evidence_checked: { ...string, expected: "non-empty string", diagnosticPrefix: "Settle-or-ask test: " },
}, {
  asked_again_because: { ...string, selection: "required when again is set: say what came of the earlier answer; otherwise absent" },
  again_note: { ...string, selection: "optional short reason beside Asked again, only with again" },
  no_recommendation: { ...string, selection: "required when no option has recommended; otherwise absent" },
  no_as_today: { ...string, selection: "Rule 6: give a reason when no option is as_today; otherwise absent" },
});
const tradeoff = { ...strings, max: 3, diagnosticPrefix: "Rule 6: give one to three gains and one to three costs; " };
const question = optional({
  title: string, description: string, brief: decisionBrief,
  needs: array(object({ need: string, kind: enumeration(...Object.keys(VISUAL_KINDS)) })),
  options: array(optional({ label: string, does: string, gains: tradeoff, costs: tradeoff }, {
    recommended: { ...string, selection: "one line of reason on exactly one option unless brief.no_recommendation is set" },
    as_today: { ...boolean, selection: "Rule 6: mark exactly one option true unless brief.no_as_today explains why none qualifies" },
    preview: figure,
  }), 1, 26),
}, { ref, short_name: { ...string, selection: "required for every question in a round with several questions" }, again: ref, reopens: ref, today: array(object({ text: string, source: string })), terms: array(object({ term: string, text: string })), topics: strings, results: strings, example: string,
  reopened_by_answer: { ...ref, selection: "with reopens, when an answer or picker note asked for it: that question's id" },
  reopened_by_message: { ...string, selection: "with reopens, when a chat message asked for it: the user's exact words; give this or reopened_by_answer" },
  table: { ...object({ columns: strings, rows: array(object({ cells: strings })) }), check: checkCells },
  figures: { ...array(questionFigure), selection: "Rule 8: at most one option-diagram, a captured Mermaid flowchart of at most six nodes with arrows labelled with each option letter, all the same style" },
  multi: boolean, clears: { ...ref, selection: "an existing open or resolved blocker" }, bigger: boolean });
const wordLimit = "Rule 3: use at most 130 words across title, description, example, Today facts and Term notes";
question.selection = `${wordLimit}. Rule 4: no file paths, filenames, ADR identifiers or skill identifiers in title, description, example or labels. A question about a slash command may name it.`;
function installedNames(): Set<string> {
  const names = new Set<string>();
  const collect = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const path of new Bun.Glob("*/SKILL.md").scanSync({ cwd: dir, followSymlinks: true })) names.add(path.split("/")[0]!);
  };
  collect(`${import.meta.dir}/../..`);
  const home = process.env.HOME;
  for (let dir = process.cwd(); dir !== home && dir !== dirname(dir); dir = dirname(dir)) {
    for (const base of [".omp", ".agent", ".agents"]) collect(join(dir, base, "skills"));
  }
  if (home) {
    collect(join(home, ".omp", "agent", "skills"));
    for (const base of [".agent", ".agents"]) collect(join(home, base, "skills"));
  }
  return names;
}
let skillNames: Set<string> | undefined;
function hasIdentifier(text: string): boolean {
  if (/(?:\bskill:\/\/|\/skill:|\bADR[\s#:_-]*\d+\b|\b(?!\d+(?:\.\d+)+\b)[\w-]+(?:\.[\w-]+)+\b)/iu.test(text)) return true;
  if (/(?:^|[\s(`'"])(?:[A-Z]:\\|[~.]\/|\.\.\/)[\w.-]|[\w.-]+(?:[/\\][\w.-]+){2}|\b(?:src|lib|app|docs|tests|scripts|node_modules)[/\\][\w.-]+|[\w.-]+\\[\w.-]+/iu.test(text)) return true;
  for (const [, token] of text.matchAll(/(?:^|[\s(`'"\[])\/([\w./-]+)/gu)) {
    if (!/^[a-z][\w-]*\.?$/iu.test(token!) || /^(?:bin|boot|dev|etc|home|lib|mnt|opt|private|root|tmp|usr|var|Users|Volumes|Applications)\.?$/iu.test(token!)) return true;
  }
  const names = text.toLowerCase().match(/\b[a-z0-9]+(?:-[a-z0-9]+)+\b/g);
  if (!names) return false;
  skillNames ??= installedNames();
  return names.some(name => skillNames!.has(name));
}
question.check = (value, path) => {
  const diagnostics: Diagnostic[] = [];
  const words = (text: unknown) => typeof text === "string" ? text.match(/\S+/gu)?.length ?? 0 : 0;
  let count = words(value.title) + words(value.description) + words(value.example);
  if (Array.isArray(value.today)) for (const fact of value.today) if (isObj(fact)) count += words(fact.text);
  if (Array.isArray(value.terms)) for (const note of value.terms) if (isObj(note)) count += words(note.term) + words(note.text);
  if (count > 130) diagnostics.push({ code: "too_many_words", path, message: wordLimit });
  const checkText = (text: unknown, field: string) => {
    if (typeof text === "string" && hasIdentifier(text)) diagnostics.push({
      code: "invalid_value", path: `${path}.${field}`, message: "Rule 4: use no file paths, file names with extensions, ADR identifiers or skill identifiers here",
    });
  };
  for (const field of ["title", "description", "example"]) checkText(value[field], field);
  if (Array.isArray(value.options)) value.options.forEach((o, i) => { if (isObj(o)) checkText(o.label, `options[${i}].label`); });
  const brief = value.brief;
  if (isObj(brief)) {
    const field = `${path}.brief.asked_again_because`;
    if (value.again !== undefined && brief.asked_again_because === undefined) {
      diagnostics.push({ code: "required_field", path: field, message: "say what came of the earlier answer or why none was recorded", allowed: "non-empty string" });
    } else if (value.again === undefined && brief.asked_again_because !== undefined) {
      diagnostics.push({ code: "invalid_value", path: field, message: "use asked_again_because only with again" });
    }
    if (value.again === undefined && brief.again_note !== undefined) {
      diagnostics.push({ code: "invalid_value", path: `${path}.brief.again_note`, message: "use again_note only with again" });
    }
  }
  if (Array.isArray(value.options) && value.options.length > 0 && value.options.every(isObj)) {
    let recommended = false;
    let asToday = 0;
    for (const [index, option] of value.options.entries()) {
      if (option.as_today === true) asToday++;
      if (typeof option.recommended === "string" && /[\n\r\u0085\u2028\u2029]/u.test(option.recommended)) diagnostics.push({
        code: "invalid_value", path: `${path}.options[${index}].recommended`, message: "Rule 6: write the recommendation reason on one line",
      });
      if (option.recommended === undefined) continue;
      if (recommended) diagnostics.push({ code: "invalid_value", path: `${path}.options[${index}].recommended`, message: "at most one option can be recommended" });
      recommended = true;
    }
    if (isObj(brief)) {
      if (asToday !== (brief.no_as_today === undefined ? 1 : 0)) diagnostics.push({
        code: "invalid_value", path: `${path}.brief.no_as_today`, message: "Rule 6: mark exactly one option as_today or give brief.no_as_today, never both",
      });
      const field = `${path}.brief.no_recommendation`;
      if (recommended && brief.no_recommendation !== undefined) {
        diagnostics.push({ code: "invalid_value", path: field, message: "give a recommendation or a reason for none, not both" });
      } else if (!recommended && brief.no_recommendation === undefined) {
        diagnostics.push({ code: "required_field", path: field, message: "recommend one option or explain why there is no recommendation", allowed: "non-empty string" });
      }
    }
  }
  return diagnostics;
};
const attachmentFields = { kind: enumeration("attachment"), type: enumeration("image", "video", "svg", "mermaid", "file", "trace", "evidence"), caption: string, origin: string };
const attachment = optional(attachmentFields, { ref, description: string, path: string, unavailable: string });
const mermaid = optional({ ...attachmentFields, type: enumeration("mermaid") }, { ref, description: string, path: string, narrow_path: string, unavailable: string, focus: strings });
const artifact = optional({ ...attachmentFields, type: enumeration("artifact"), launch: string, revision: string }, { ref, description: string, url: string, runtime: enumeration("html", "local-app", "terminal"), bundle: object({ entry: string, files: array(object({ path: string, source: string })) }), unavailable: string });
const taskStates = enumeration("pending", "active", "done", "skipped", "inapplicable");
const checkOutcomes = enumeration("passed", "failed", "pending");
const positiveCount: Contract = { ...number, integer: true, min: 1 };
const runResult = { passed: { ...number, integer: true, min: 0 }, reason: string };
const checkRun = optional({ number: positiveCount }, { total: positiveCount, allowed_by: ref, scope: string, ...runResult });
const userAction = optional({ title: string, steps: strings, tried: strings, safe: string }, { description: string });
const prStates = enumeration("open", "merged", "closed");
const item = (fields: Record<string, Contract>, extra: Record<string, Contract> = {}) => optional({ kind: string, ...fields }, extra);
const update = (key: string, create: Contract, edit: Contract): Contract => ({
  ...union({ create, update: edit }),
  selection: `${key} absent selects create; present selects update`,
  select: value => value[key] === undefined ? create : edit,
});
const reading = {
  resolved: optional({ outcome: enumeration("resolved"), decision: string, basis: string }, { maps_to: string }),
  unresolved: object({ outcome: enumeration("question", "concern", "ambiguous"), unresolved: string }),
};
const readingContract = { ...union(reading), selection: "outcome=resolved selects resolved; otherwise unresolved", select: (value: Obj) => value.outcome === "resolved" ? reading.resolved : reading.unresolved };
export const STAGE_MEANING = "Give one or more lines about what the decisions mean now. Required when the Stage records a pick, a resolved reading, a close decision, or an Assumed pick.";
export const contributionKinds: Record<string, Contract> = {
  background: item({ title: string, summary: string, sections: array(object({ heading: string, body: string })), sources: strings }, { ref, figures: array(figure) }),
  topic: item({ title: string, summary: string, body: string, sources: strings }, { ref, charts: array(barChart) }),
  attachment: { ...union({ file: attachment, mermaid, artifact }), selection: "type=artifact selects artifact; type=mermaid selects mermaid; otherwise file", select: value => value.type === "artifact" ? artifact : value.type === "mermaid" ? mermaid : attachment },
  result: union(resultContracts, "shape"),
  revise: {
    ...item({ result: ref }, { base: { ...number, integer: true, min: 1 }, set: { type: "record", items: unknown }, add: array({ type: "record", items: unknown }), change }),
    check: ({ set, add, change }, path) => checkChange(change, path, add !== undefined || !isObj(set) || Object.keys(set).join() !== "repair"),
  },
  corrects: item({ target: ref, replacement: ref, reason: string }),
  assumed: item({ decision: string, pick: string, why: string }, { ref, example: string }),
  round: {
    ...item({ now: { ...string, selection: "where the work stands, shared by the round's questions" }, questions: array(question) }),
    check({ questions }, path) {
      if (!Array.isArray(questions) || questions.length < 2) return [];
      return questions.flatMap((q, i) => isObj(q) && q.short_name === undefined ? [{
        code: "required_field", path: `${path}.questions[${i}].short_name`,
        message: "Give each question in a round of several questions a short_name for links.", allowed: "non-empty string",
      }] : []);
    },
  },
  answer: item({ question: ref, response: optional({ status: enumeration("answered", "empty", "cancelled", "timed-out", "headless") }, { picks: strings, text: string, note_on: string }) }, {
    reading: readingContract,
    notes: array(optional({ option: string, text: string, reading: string }, { images: strings })),
  }),
  "quiz-attempt": item({ question: ref, answer: string }),
  reading: item({ question: ref, reading: readingContract }, { ref }),
  close: item({ decisions: array(object({ question: ref, text: string }), 0) }, { ref, extra: strings }),
  retire: item({ question: ref, reason: string }),
  stage: item({ state: enumeration("finished"), result: { ...string, selection: "short outcome of this Stage" } }, {
    meaning: { ...strings, selection: STAGE_MEANING },
    retire: array(object({ question: ref, reason: string })),
  }),
  goal: item({ text: string }),
  status: item({ sentence: string }, { verdict: string, answers: object({ through: ref, result: string }) }),
  wayfinder: item({ tickets: array(optional({ id: string, title: string, url: string, state: enumeration("resolved", "frontier", "blocked", "claimed", "out-of-scope"), blockers: array(string, 0) }, { now: string, waits_for: { ...ref, selection: "the question or blocker of the user that holds up this ticket" } }), 0) }),
  plan: {
    ...item({}, { next: { ...strings, min: 0, selection: "planned steps after the current Stage, in order" }, later: { ...strings, min: 0, selection: "ideas that are not tickets yet" } }),
    check: (value, path) => value.next === undefined && value.later === undefined
      ? [{ code: "required_field", path, message: "give next, later, or both", allowed: "next or later" }] : [],
  },
  task: update("task", item({ title: string }, { ref, state: taskStates, evidence: strings, reason: string }), item({ task: ref }, { state: taskStates, evidence: strings, reason: string })),
  blocker: update("blocker", item({ text: string }, { ref, tasks: strings, user: userAction }), item({ blocker: ref, resolved: string })),
  "end-state": {
    ...item({}, {
      requested: enumeration(...END_STATES, "none"), reached: enumeration(...END_STATES), evidence: strings,
      have_now: { ...strings, selection: "required with reached: shipped; one line for each thing that the user has now" },
    }),
    check: ({ reached, have_now }, path) => reached === "shipped"
      ? have_now === undefined ? [{ code: "required_field", path: `${path}.have_now`, message: "say what the user has now that the work has shipped", allowed: strings.expected }] : []
      : have_now === undefined ? [] : [{ code: "invalid_value", path: `${path}.have_now`, message: "have_now goes with reached: shipped" }],
  },
  pr: update("pr", item({ url: string, state: prStates }, { ref, title: string }), item({ pr: ref, state: prStates })),
  check: update("check", item({ name: string, outcome: checkOutcomes }, { ref, evidence: strings, run: checkRun }), item({ check: ref, outcome: checkOutcomes }, { evidence: strings, ...runResult })),
};
for (const [kind, contract] of Object.entries(contributionKinds)) {
  for (const variant of contract.variants ? Object.values(contract.variants) : [contract]) {
    if (variant.fields?.kind) variant.fields.kind = enumeration(kind);
  }
}
export const contributionContract = object({ version: enumeration(1), items: array(union(contributionKinds, "kind")) });
const fieldPath = (path: string, key: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;

export function contractDiagnostics(input: unknown): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const visit = (value: unknown, contract: Contract, path: string): void => {
    const report = (code: string, message: string, allowed?: Diagnostic["allowed"]) => diagnostics.push({ code, path, message: (contract.diagnosticPrefix ?? "") + message, ...(allowed === undefined ? {} : { allowed }) });
    if (contract.type === "unknown") return;
    if (contract.select) {
      if (!isObj(value)) {
        if (contract === effect) { visit(value, literal, path); return; }
        report("invalid_type", "must be an object", "object"); return;
      }
      visit(value, contract.select(value), path);
      return;
    }
    if (contract.type === "union") {
      const variants = contract.variants!;
      if (contract.discriminator) {
        if (!isObj(value)) { report("invalid_type", "must be an object", "object"); return; }
        const key = value[contract.discriminator];
        if (typeof key !== "string" || !Object.hasOwn(variants, key)) {
          diagnostics.push({ code: "invalid_enum", path: fieldPath(path, contract.discriminator), message: `${contract.discriminator} must be one of ${Object.keys(variants).join(", ")}, got ${JSON.stringify(key)}`, allowed: Object.keys(variants) });
          return;
        }
        visit(value, variants[key]!, path);
      } else if (contract.expected) {
        const candidates = Object.values(variants);
        const chosen = candidates.find(c => c.type === typeof value || (c.type === "literal" && c.values?.includes(value)) || (isObj(value) && c.type === "object" && Object.keys(c.fields ?? {}).some(k => k in value)) || (Array.isArray(value) && c.type === "array"));
        if (chosen) visit(value, chosen, path);
        else report("invalid_type", `must be ${contract.expected}`, contract.expected);
      } else {
        const keys = isObj(value) ? Object.keys(variants).filter(k => value[k] !== undefined) : [];
        if (keys.length !== 1) { report("invalid_union", `must have exactly one of ${Object.keys(variants).join(", ")}`, Object.keys(variants)); return; }
        visit(value, variants[keys[0]!]!, path);
      }
      return;
    }
    if (contract.type === "literal") {
      if (!contract.values!.includes(value)) report("invalid_enum", `must be one of ${contract.values!.map(v => JSON.stringify(v)).join(", ")}, got ${JSON.stringify(value)}`, contract.values);
      return;
    }
    if (contract.type === "object" || contract.type === "record") {
      if (!isObj(value)) { report("invalid_type", "must be an object", "object"); return; }

      if (contract.type === "record") {
        if (contract.min && Object.keys(value).length < contract.min) report("too_few_items", "must name one or more fields", "one or more fields");
        for (const [key, v] of Object.entries(value)) visit(v, contract.items!, fieldPath(path, key));
        return;
      }
      for (const key of Object.keys(value)) if (!Object.hasOwn(contract.fields!, key)) diagnostics.push({ code: "unknown_field", path: fieldPath(path, key), message: `${key} is not a field here; the fields are ${Object.keys(contract.fields!).join(", ")}`, allowed: Object.keys(contract.fields!) });
      if (contract.oneOf && contract.oneOf.filter(key => value[key] !== undefined).length !== 1) report("invalid_union", `must have exactly one of ${contract.oneOf.join(" or ")}`, contract.oneOf);
      for (const key of contract.required!) if (value[key] === undefined) {
        const field = contract.fields![key]!;
        diagnostics.push({ code: "required_field", path: fieldPath(path, key), message: `${field.diagnosticPrefix ?? ""}needs ${key}`, allowed: field.expected ?? field.values ?? field.type });
      }
      for (const [key, c] of Object.entries(contract.fields!)) if (value[key] !== undefined) visit(value[key], c, fieldPath(path, key));
      diagnostics.push(...(contract.check?.(value, path) ?? []));
      return;
    }
    if (contract.type === "array") {
      if (!Array.isArray(value)) { report("invalid_type", `must be ${contract.expected ?? "an array"}`, contract.expected ?? "array"); return; }
      if (value.length < (contract.min ?? 0)) report("too_few_items", `must be an array with at least ${contract.min} items`, contract.min === 1 ? "one or more items" : `at least ${contract.min} items`);
      if (contract.max !== undefined && value.length > contract.max) report("too_many_items", `must have at most ${contract.max} items`, `at most ${contract.max} items`);
      value.forEach((v, i) => visit(v, contract.items!, `${path}[${i}]`));
      return;
    }
    if (typeof value !== contract.type || (contract.type === "number" && !Number.isFinite(value))) { report("invalid_type", `must be ${contract.expected ?? contract.type}`, contract.expected ?? (contract.type === "number" ? "finite number" : contract.type)); return; }
    if (contract.type === "string" && contract.expected !== "string" && !(value as string).trim()) report("invalid_value", "must be a non-empty string", "non-empty string");
    if (contract.type === "number") {
      if (contract.integer && !Number.isInteger(value)) report("invalid_value", "must be a whole number", "integer");
      if (contract.min !== undefined && (value as number) < contract.min) report("out_of_range", `must be ${contract.min} or more`, `number >= ${contract.min}`);
    }
  };
  visit(input, contributionContract, "$");
  return diagnostics;
}
export class ContributionRefusal extends Refusal {
  constructor(readonly diagnostics: Diagnostic[]) {
    super(diagnostics.map(d => {
      const location = [...d.path.matchAll(/\.([a-z]+)\[(\d+)\]/g)].map(m => {
        const key = m[1]!, index = m[2]!;
        return `${key === "entries" ? "entry" : key === "add" ? "add" : key.endsWith("s") ? key.slice(0, -1) : key} ${Number(index) + 1}`;
      }).join(": ");
      return `${d.code} ${d.path}${location ? ` (${location})` : ""}: ${d.message}`;
    }).join("\n"));
  }
}

const collectionNames: Record<string, string> = { item: "items", ticket: "tickets", question: "questions", option: "options", entry: "entries", row: "rows", section: "sections", block: "blocks", step: "steps", citation: "citations", alternative: "alternatives", criterion: "criteria", assessment: "assessments", measurement: "measurements", value: "values", figure: "figures", decision: "decisions", axis: "axes", transition: "transitions", state: "states", action: "actions" };

export function contributionPath(input: unknown, where: string): string {
  let path = "$";
  let value = input;
  for (const part of where.split(": ")) {
    if (part === "contribution") continue;
    const indexed = /^(?:quiz )?([a-z-]+) (\d+)(?: \([^)]+\))?$/.exec(part);
    const named = /^([a-z-]+) ([a-z0-9-]+)$/.exec(part);
    const collection = indexed ?? named;
    const key = collection ? (collectionNames[collection[1]!] ?? collection[1]!) : part;
    if (!isObj(value) || !Object.hasOwn(value, key)) break;
    value = value[key];
    path = fieldPath(path, key);
    if (indexed && Array.isArray(value)) {
      const index = Number(indexed[2]) - 1;
      path += `[${index}]`;
      value = value[index];
    } else if (named && Array.isArray(value)) {
      const index = value.findIndex(v => isObj(v) && v.name === named[2]);
      if (index < 0) break;
      path += `[${index}]`;
      value = value[index];
    } else if (named && isObj(value)) {
      const name = named[2]!;
      path = fieldPath(path, name);
      value = value[name];
    }
  }
  return path;
}

export function refusalDiagnostic(error: unknown, input: unknown): Diagnostic {
  if (!(error instanceof Refusal)) throw error;
  const location = error.location;
  let path = location ? contributionPath(input, location.where) : "$";
  if (location?.field) path = fieldPath(path, location.field);
  return { code: "invalid_value", path, message: error.message, ...(location?.allowed === undefined ? {} : { allowed: location.allowed }) };
}
