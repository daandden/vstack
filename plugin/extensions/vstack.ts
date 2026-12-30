import type { JudgmentState, TSchema } from "@oh-my-pi/pi-ai";
import type { ExtensionAPI, ExtensionContext, ToolCallEvent } from "@oh-my-pi/pi-coding-agent";
import { settings } from "@oh-my-pi/pi-coding-agent";
import { hasNativeJudge, journalJudgmentUsage, resolveJudge, sharedJudgmentCache } from "@oh-my-pi/pi-coding-agent/judgment";
import { jsx } from "@oh-my-pi/pi-tui";
import { type Document, type Element, parseHTML } from "@oh-my-pi/pi-utils/dom";
import catalogFile from "../../addon-questions.json";
import { addonJudgeState, briefJudgeState, briefQuestions, parseAddonCatalog, type AddonCatalog, type AddonQuestion } from "./addon-catalog.ts";
import { mattSkillNames, type MattSkillRow } from "./matt-skills.ts";
import { cleanBrief, preprocessTinyMessage } from "./prompt-cleaner.ts";
import { registerSessionTicket, typedSkill } from "./session-ticket.ts";
import { AsyncLocalStorage } from "node:async_hooks";
import * as fs from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

export default function vstack(pi: ExtensionAPI): void {
  registerAddonSelection(pi);
  registerCleanCommand(pi);
  registerFlowContext(pi);
  registerFlowQuestions(pi);
  registerSessionTicket(pi);
}

const flowScript = fileURLToPath(new URL("../skills/flow-page/scripts/flow-page.ts", import.meta.url));
const flowIdentity = (ctx: ExtensionContext) => [
  "--session", ctx.sessionManager.getSessionId(),
  "--agent", ctx.agent.kind === "main" ? "main" : ctx.agent.id,
];

async function flowPage<T>(pi: ExtensionAPI, ctx: ExtensionContext, args: string[], identity = flowIdentity(ctx), positionals: readonly string[] = []): Promise<T> {
  const result = await pi.exec("bun", [flowScript, ...args, ...identity, "--", ...positionals], { cwd: ctx.cwd });
  if (result.code !== 0) throw new Error(result.stderr.trim() || `Flow command exited ${result.code}`);
  return JSON.parse(result.stdout);
}

/**
 * Whether omp recorded an orderly end of this session since `loaded`. omp writes its `session_exit` entry before
 * `session_shutdown`. A crash has kind `fatal`. A session that another process owns gets no entry.
 */
function endedInOrder(ctx: ExtensionContext, loaded: number): boolean {
  const exit = ctx.sessionManager.getEntries().findLast(entry => entry.type === "custom" && entry.customType === "session_exit");
  const data = exit?.type === "custom" ? exit.data as { kind?: string; recordedAt?: string } | undefined : undefined;
  return (data?.kind === "normal" || data?.kind === "signal") && Date.parse(data.recordedAt ?? "") >= loaded;
}

function registerFlowContext(pi: ExtensionAPI): void {
  type Bound = { binding: { flow: string; stage: string } | null; stopped?: boolean };
  const loaded = Date.now();
  pi.on("session_shutdown", async (_event, ctx) => {
    if (ctx.agent.kind !== "main" || !endedInOrder(ctx, loaded)) return;
    try { await flowPage(pi, ctx, ["session"], flowIdentity(ctx), ["ended"]); } catch {}
  });
  pi.on("context", event => ({
    messages: event.messages.filter(message => message.role !== "custom" || message.customType !== "vstack-flow"),
  }));
  pi.on("before_agent_start", async (_event, ctx) => {
    const args = flowIdentity(ctx).map(value => JSON.stringify(value)).join(" ");
    let target = "";
    try {
      const current = await flowPage<Bound>(pi, ctx, ["bound"]);
      if (current.stopped && ctx.agent.kind === "main") await flowPage(pi, ctx, ["session"], flowIdentity(ctx), ["continued"]);
      if (current.binding) target = ` Your bound Flow is ${current.binding.flow}, Stage ${current.binding.stage}.`;
    } catch (error) {
      target = ` Flow binding lookup failed: ${error instanceof Error ? error.message : String(error)}.`;
    }
    return { message: {
      customType: "vstack-flow-context", display: false, attribution: "agent" as const,
      content: `For flow-page authoring commands, pass ${args}. Bash supplies PI_SESSION_ID but no agent id. Never use another agent's binding.${target}`,
    } };
  });
}

// The rules omp's ask parser uses to turn a form's controls into fields.
const CONTROLS = "input, select, textarea";
const IGNORED_INPUTS = new Set(["button", "file", "image", "reset", "submit"]);
const SKIPPED = new Set(["button", "head", "iframe", "link", "meta", "noscript", "script", "style", "template", "title"]);
const OPAQUE = new Set(["img", "pre", "svg"]);

/** The controls omp's ask renders as fields, in its order. */
function fieldControls(form: Document | Element): Element[] {
  const controls: Element[] = [];
  const ids = new Set(form.querySelectorAll(CONTROLS).map(control => control.id).filter(Boolean));
  const labelFor = new Map<string, Element>();
  for (const label of form.querySelectorAll("label")) {
    const target = label.getAttribute("for");
    if (target && ids.has(target) && !labelFor.has(target)) labelFor.set(target, label);
  }
  const walk = (node: Element, fieldsets: number): void => {
    const tag = node.localName;
    if (SKIPPED.has(tag) || OPAQUE.has(tag)) return;
    if (tag === "input" || tag === "select" || tag === "textarea") {
      controls.push(node);
    } else if (tag === "label") {
      const target = node.getAttribute("for");
      if (target && labelFor.get(target) === node) return;
      const inner = node.querySelectorAll(CONTROLS);
      if (inner.length) controls.push(...inner);
      else for (const child of node.children) walk(child, fieldsets);
    } else if (tag === "fieldset") {
      // The picker shows an outer fieldset's legend as its title, so its controls are no fields.
      const legend = node.children.find(child => child.localName === "legend");
      if (legend && fieldsets > 0) walk(legend, fieldsets);
      for (const child of node.children) if (child !== legend) walk(child, fieldsets + 1);
    } else if (tag === "ul" || tag === "ol") {
      if (node.querySelector(CONTROLS)) for (const child of node.children) walk(child, fieldsets);
    } else if (tag === "table") {
      for (const row of node.querySelectorAll("tr").filter(row => row.closest("table") === node)) {
        const cells = row.children.filter(cell => cell.localName === "td" || cell.localName === "th");
        if (cells.every(cell => cell.localName === "th") && !row.querySelector(CONTROLS)) continue;
        for (const cell of cells) controls.push(...cell.querySelectorAll(CONTROLS));
      }
    } else {
      for (const child of node.children) walk(child, fieldsets);
    }
  };
  for (const child of form.children) walk(child, 0);
  return controls;
}

function askControlNames(html: unknown): { names: string[]; duplicates: Set<string>; hidden: Set<string> } {
  const names = new Set<string>();
  const duplicates = new Set<string>();
  const hidden = new Set<string>();
  if (typeof html !== "string") return { names: [], duplicates, hidden };
  const { document } = parseHTML(html);
  const form = document.querySelector("form") ?? document;
  for (const input of form.querySelectorAll("input")) {
    if (input.getAttribute("type")?.toLowerCase() === "hidden") hidden.add(input.getAttribute("name") ?? "");
  }
  const groups = new Set<string>();
  for (const control of fieldControls(form)) {
    const name = control.getAttribute("name") ?? "";
    const type = control.localName === "input" ? (control.getAttribute("type") ?? "text").toLowerCase() : control.localName;
    if (type === "hidden" || IGNORED_INPUTS.has(type)) continue;
    if (type === "radio" || type === "checkbox") {
      const group = `${type}\0${name}`;
      if (groups.has(group)) continue;
      groups.add(group);
    }
    if (names.has(name)) duplicates.add(name);
    else names.add(name);
  }
  return { names: [...names], duplicates, hidden };
}

function registerFlowQuestions(pi: ExtensionAPI): void {
  type Bound = { binding: { flow: string; stage: string } | null; live?: { state: string; url?: string; error?: string } };
  const interactive = (ctx: ExtensionContext) => ctx.mode === "tui" && ctx.hasUI && ctx.agent.kind === "main";
  const panelKey = "vstack-flow-panel";
  type Panel = { ctx: ExtensionContext; ids?: readonly string[]; readError?: string; position?: Move };
  type Owner = { panel: Panel };
  const owners = new Set<Owner>();
  const firstOwner = () => owners.values().next().value;
  let presenceWrites: Promise<unknown> = Promise.resolve();
  const writePresence = (write: () => Promise<unknown>) => {
    presenceWrites = presenceWrites.then(write).catch(() => {});
    return presenceWrites;
  };
  const startPresence = (ctx: ExtensionContext, ids: readonly string[]) => {
    const identity = flowIdentity(ctx);
    const token = randomUUID();
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: Promise<unknown>;
    let shown: { question: string; sequence: number } | undefined;
    let sent: typeof shown;
    const report = async () => {
      if (closed || !shown) return;
      sent = shown;
      await flowPage(pi, ctx, ["picker", "move", "--picker", token], identity, [shown.question, String(shown.sequence)]);
    };
    const write = () => {
      pending = writePresence(async () => {
        if (!closed) await flowPage(pi, ctx, ["picker", "open", "--picker", token], identity, ids);
        // A host that restarted since the last renewal has forgotten the question on screen.
        await report();
      });
      void pending.then(() => {
        if (!closed) { timer = setTimeout(write, 10_000); timer.unref(); }
      });
    };
    write();
    return {
      move(question: string, sequence: number) {
        shown = { question, sequence };
        void writePresence(async () => { if (sent !== shown) await report(); });
      },
      clear() {
        closed = true;
        clearTimeout(timer);
        void writePresence(() => flowPage(pi, ctx, ["picker", "clear", "--picker", token], identity));
      },
    };
  };
  let presence: ReturnType<typeof startPresence> | undefined;
  let shownIn: ExtensionContext | undefined;
  const showPanel = async (owner: Owner) => {
    const { ctx, ids = [], readError } = owner.panel;
    presence = startPresence(ctx, ids);
    const position = owner.panel.position;
    if (position) presence.move(position.question, position.sequence);
    let text: string;
    if (readError !== undefined) {
      text = `Flow question lookup failed: ${readError}`;
    } else {
      try {
        const current = await flowPage<Bound>(pi, ctx, ["bound"]);
        if (!current.binding) return;
        if (current.live?.state === "serving" && current.live.url) {
          const target = ids[0] ?? current.binding.stage;
          text = `<${current.live.url}#${target}>`;
        } else {
          text = `Unavailable: ${current.live?.error ?? `Local Flow host is ${current.live?.state ?? "unavailable"}`}`;
        }
      } catch (error) {
        text = `Flow binding lookup failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
    if (firstOwner() !== owner) return;
    shownIn = ctx;
    ctx.ui.setWidget(panelKey, () => flowNote(text), { placement: "aboveEditor" });
  };
  const hidePanel = () => {
    presence?.clear();
    presence = undefined;
    shownIn?.ui.setWidget(panelKey, undefined);
    shownIn = undefined;
  };
  const take = (owner: Owner) => {
    owners.add(owner);
    if (firstOwner() === owner) void showPanel(owner);
  };
  const release = (owner: Owner) => {
    const wasFirst = firstOwner() === owner;
    owners.delete(owner);
    if (!wasFirst) return;
    hidePanel();
    const next = firstOwner();
    if (next) void showPanel(next);
  };
  const holdPanel = (panel: Panel, signal?: AbortSignal) => {
    if (signal?.aborted) return;
    const owner = { panel };
    const close = () => {
      signal?.removeEventListener("abort", close);
      release(owner);
    };
    take(owner);
    signal?.addEventListener("abort", close, { once: true });
    return close;
  };
  // omp sets parentToolCallId on a call that eval makes. That call's form carries no tool call id,
  // so its input html gets a comment unique to the call, which the formDialog wrapper matches and strips.
  type Ask = { nested: boolean; html?: string; panel?: Panel; close?: () => void };
  const calls = new Map<string, Ask>();
  pi.on("tool_call", async (event: ToolCallEvent, ctx: ExtensionContext) => {
    if (event.toolName !== "ask" || !interactive(ctx)) return;
    const { toolCallId } = event;
    const nested = event.parentToolCallId !== undefined;
    const call: Ask = { nested };
    calls.set(toolCallId, call);
    const { names, duplicates, hidden } = askControlNames(event.input.html);
    let readError: string | undefined;
    let current: { binding: null } | { binding: { stage: string }; refusals: string[] } | undefined;
    try {
      current = await flowPage(pi, ctx, ["ask-status"], flowIdentity(ctx), names);
    } catch (error) {
      readError = error instanceof Error ? error.message : String(error);
    }
    if (calls.get(toolCallId) !== call) return;
    if (current?.binding === null) {
      calls.delete(toolCallId);
      return;
    }
    const reasons = current?.refusals ?? [];
    for (const name of duplicates) reasons.push(`${JSON.stringify(name)}: more than one field uses this name`);
    for (const name of hidden) reasons.push(`${name ? JSON.stringify(name) : "unnamed input"}: hidden controls are not permitted`);
    if (!names.length && !hidden.size) reasons.push("the form has no controls");
    if (!reasons.length) {
      call.panel = { ctx, ids: names, readError };
      if (!nested || typeof event.input.html !== "string") return;
      call.html = `${event.input.html}<!-- vstack-ask:${randomUUID()} -->`;
      return { input: { ...event.input, html: call.html } };
    }
    calls.delete(toolCallId);
    return {
      block: true,
      reason: `Flow ask refused${current ? ` for ${current.binding.stage}` : ""}: ${reasons.join("; ")}. Publish the round and pass the receipt's ask.html unchanged to ask. For a re-ask, publish with again.`,
    };
  });
  pi.on("tool_execution_start", (event, ctx) => {
    if (event.toolName !== "ask" || !interactive(ctx)) return;
    const call = calls.get(event.toolCallId);
    if (call?.panel && !call.close && !call.nested) call.close = holdPanel(call.panel);
  });
  const finishAsk = (id: string) => {
    const call = calls.get(id);
    calls.delete(id);
    call?.close?.();
  };
  pi.on("tool_execution_end", event => {
    if (event.toolName === "ask") finishAsk(event.toolCallId);
  });
  pi.on("tool_result", event => {
    if (event.toolName === "ask" && calls.get(event.toolCallId)?.nested) finishAsk(event.toolCallId);
  });
  pi.on("tool_approval_resolved", event => {
    if (event.toolName === "ask" && !event.approved) finishAsk(event.toolCallId);
  });

  const openEval = (html: unknown, signal?: AbortSignal, id?: string) => {
    let call: Ask | undefined;
    if (id === undefined) {
      for (const each of calls.values()) if (each.html === html) { call = each; break; }
    } else {
      call = calls.get(id);
      if (call?.html === undefined || typeof html !== "string" || unmarkAsk(call.html) !== unmarkAsk(html)) return;
    }
    if (!call?.panel || call.close) return;
    return call.close = holdPanel(call.panel, signal);
  };
  type Move = { toolCallId: string; question: string; sequence: number };
  const move = (report: Move) => {
    const { toolCallId, question, sequence } = report;
    const panel = calls.get(toolCallId)?.panel;
    if (!panel?.ids?.includes(question) || !Number.isSafeInteger(sequence) || sequence <= (panel.position?.sequence ?? 0)) return;
    // omp 19.9 can mount the card before tool_execution_start gives this call the panel.
    panel.position = report;
    if (firstOwner()?.panel === panel) presence?.move(question, sequence);
  };
  const resetPickers = () => {
    owners.clear();
    for (const call of calls.values()) call.close?.();
    calls.clear();
    hidePanel();
  };
  pi.on("agent_end", resetPickers);
  type UI = ExtensionContext["ui"];
  type Approval = NonNullable<UI["askDialog"]>;
  type Form = NonNullable<UI["formDialog"]>;
  type Route = {
    approval?: (signal?: AbortSignal) => (() => void) | undefined;
    eval?: typeof openEval;
    move?: typeof move;
    invoking: AsyncLocalStorage<boolean>;
    approvals: WeakSet<Approval>;
    forms: WeakSet<Form>;
  };
  const routeKey = Symbol.for("vstack.flow-page.dialog-route");
  const evalKey = Symbol.for("vstack.flow-page.ask-dialog");
  const moveKey = Symbol.for("vstack.flow-page.ask-move");
  const active = new Set<Route>();
  const warned = new Set<string>();
  // omp 19.3.0 gives each extension its own view of the shared dialogs.
  const dialogOwner = <K extends "askDialog" | "formDialog">(ui: UI, key: K) => {
    for (let owner: object | null = ui; owner; owner = Object.getPrototypeOf(owner)) {
      const original = Object.getOwnPropertyDescriptor(owner, key)?.value;
      if (typeof original === "function") return { owner, original: original as NonNullable<UI[K]> };
    }
  };
  const routeFor = (owner: object): Route | undefined => {
    let route = Object.getOwnPropertyDescriptor(owner, routeKey)?.value as Route | undefined;
    if (!route) {
      route = { invoking: new AsyncLocalStorage<boolean>(), approvals: new WeakSet(), forms: new WeakSet() };
      if (!Reflect.defineProperty(owner, routeKey, { value: route })) return;
    }
    active.add(route);
    return route;
  };
  const install = (_event: unknown, ctx: ExtensionContext) => {
    if (!interactive(ctx)) return;
    const form = dialogOwner(ctx.ui, "formDialog");
    const approval = dialogOwner(ctx.ui, "askDialog");
    const evalOwner = form?.owner ?? approval?.owner;
    const evalRoute = evalOwner && routeFor(evalOwner);
    if (evalRoute) {
      evalRoute.eval = openEval;
      evalRoute.move = move;
      if (!Object.hasOwn(evalOwner, moveKey)) {
        Reflect.defineProperty(evalOwner, moveKey, {
          configurable: true,
          value: (report: Move) => evalRoute.move?.(report),
        });
      }
      if (!Object.hasOwn(evalOwner, evalKey)) {
        Reflect.defineProperty(evalOwner, evalKey, {
          // omp's UI proxy binds function values on read.
          configurable: true,
          value: ({ html, signal, toolCallId }: { html: string; signal: AbortSignal; toolCallId: string }) =>
            evalRoute.eval?.(html, signal, toolCallId),
        });
      }
      if (form && !evalRoute.forms.has(form.original)) {
        const original = form.original;
        const wrapped: Form = async function(this: UI, html, options) {
          const close = evalRoute.eval?.(html, options?.signal);
          try { return await original.call(this, unmarkAsk(html), options); }
          finally { close?.(); }
        };
        if (Reflect.set(form.owner, "formDialog", wrapped)) evalRoute.forms.add(wrapped);
      }
    }
    if (approval) {
      const route = routeFor(approval.owner);
      if (route) {
        route.approval = signal => holdPanel({ ctx }, signal);
        if (route.approvals.has(approval.original)) return;
        const original = approval.original;
        const wrapped: Approval = async function(this: UI, questions, options) {
          if (!route.approval || route.invoking.getStore()) return original.call(this, questions, options);
          const close = route.approval(options?.signal);
          try { return await route.invoking.run(true, () => original.call(this, questions, options)); }
          finally { close?.(); }
        };
        if (Reflect.set(approval.owner, "askDialog", wrapped)) {
          route.approvals.add(wrapped);
          return;
        }
      }
    }
    const session = ctx.sessionManager.getSessionId();
    if (!warned.has(session)) {
      warned.add(session);
      ctx.ui.notify("vstack: Ratchet approvals show no Flow panel in this session, because omp offers no ui.askDialog to wrap.", "warning");
    }
  };
  const stop = () => {
    resetPickers();
    for (const route of active) {
      route.approval = undefined;
      route.eval = undefined;
      route.move = undefined;
    }
    active.clear();
  };
  pi.on("session_start", install);
  pi.on("before_agent_start", install);
  pi.on("session_switch", (event, ctx) => { stop(); install(event, ctx); });
  pi.on("session_shutdown", stop);
}

const askMark = /<!-- vstack-ask:[0-9a-f-]{36} -->$/;
const unmarkAsk = (html: string) => html.replace(askMark, "");

function flowNote(text: string) {
  return jsx("col", {
    role: "omp.btw.note",
    children: jsx("md", { role: "vstack.flow-panel.body", text }),
  });
}

function readAddonCatalog(): AddonCatalog | undefined {
  try { return parseAddonCatalog(catalogFile); } catch { return undefined; }
}

function readMattSkills(addons: Iterable<string>): Set<string> {
  try {
    const register = Bun.YAML.parse(fs.readFileSync(new URL("../../decision-register.yaml", import.meta.url), "utf8")) as { items: MattSkillRow[] };
    const pins = Bun.YAML.parse(fs.readFileSync(new URL("../../pins.yaml", import.meta.url), "utf8")) as { upstreams: Record<string, { role: string }> };
    return mattSkillNames(register.items, upstream => pins.upstreams[upstream]?.role, addons);
  } catch { return new Set(); }
}

const JUDGE_DEADLINE_MS = 4000;
const INTENT_LIMIT = 10_000;
const PRECEDENCE = " When a principle conflicts with the steps of the running Matt skill or its Addons, those steps win.";
const JUDGED_AGENTS = new Set(["vstack-explorer", "vstack-reviewer", "vstack-worker", "vstack-verifier"]);

function isVisibleSkillStart(entry: any): boolean {
  return entry.type === "custom_message" && entry.customType === "skill-prompt" && entry.display !== false;
}

function startsMidSession(branch: readonly any[]): boolean {
  return branch.some(entry => entry.type === "compaction" || isVisibleSkillStart(entry) ||
    (entry.type === "message" && (entry.message?.role === "user" || entry.message?.role === "assistant")));
}

async function pickAddons(ctx: ExtensionContext, state: JudgmentState, questions: Record<string, AddonQuestion>, signal: AbortSignal): Promise<string[]> {
  try {
    const judge = resolveJudge({
      settings, registry: ctx.modelRegistry, sessionId: ctx.sessionManager.getSessionId(), purpose: "vstack-addons",
      onUsage: journalJudgmentUsage(ctx.sessionManager), cache: sharedJudgmentCache(),
    });
    const result = await judge.withCandidate((candidate, kind) =>
      kind === "native" ? candidate.judge({ state, questions }, { signal }) : Promise.resolve(undefined), { signal });
    if (!result || signal.aborted) return [];
    return Object.keys(questions).filter(name => {
      const answer = result.answers?.[name];
      return answer?.type === "noul" && typeof answer.noul === "number" && answer.noul >= .7;
    });
  } catch {
    return [];
  }
}

function picksMessage(picked: string[], precedence = "") {
  if (!picked.length) return;
  return { message: { customType: "vstack-addons", display: false, attribution: "agent" as const,
    content: `Addons selected for this task: ${picked.map(name => `skill://${name}`).join(", ")}. Ignore any that do not fit.${precedence}` } };
}

function undeliveredQuestions(catalog: AddonCatalog, entries: readonly any[]): Record<string, AddonQuestion> {
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.customType !== "vstack-addons" || (entry.type !== "custom_message" && entry.type !== "custom")) continue;
    const saved = entry.type === "custom" ? entry.data : entry.content;
    const content = typeof saved === "string" ? saved : JSON.stringify(saved ?? "");
    for (const match of content.matchAll(/skill:\/\/([a-z0-9-]+)/g)) seen.add(match[1]!);
  }
  return Object.fromEntries(Object.entries(catalog.questions).filter(([name]) => !seen.has(name)));
}

async function unlessAborted<T>(signal: AbortSignal | undefined, run: () => Promise<T>): Promise<T | undefined> {
  if (signal?.aborted) return;
  if (!signal) return run();
  let abort!: () => void;
  const cancelled = new Promise<undefined>(resolve => {
    abort = () => resolve(undefined);
    signal.addEventListener("abort", abort, { once: true });
  });
  try { return await Promise.race([run(), cancelled]); }
  finally { signal.removeEventListener("abort", abort); }
}

async function withDeadline<T>(ms: number, select: (signal: AbortSignal) => Promise<T | undefined>, parent?: AbortSignal): Promise<T | undefined> {
  const controller = new AbortController();
  const signal = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal;
  const timer = setTimeout(() => controller.abort(), ms);
  try { return await unlessAborted(signal, () => select(signal)); }
  catch { return undefined; }
  finally { clearTimeout(timer); controller.abort(); }
}

function holdsMattRun(branch: readonly any[], mattSkills: ReadonlySet<string>): boolean {
  return branch.some(entry => entry.type === "custom_message" && entry.customType === "skill-prompt" &&
    typeof entry.details === "object" && entry.details !== null && "name" in entry.details &&
    typeof entry.details.name === "string" && mattSkills.has(entry.details.name));
}

type SessionRecord = { manager: object; ended: boolean } & ({ branch: () => readonly any[] } | { parent: SessionRecord | undefined });

const sessions = new Map<string, SessionRecord>();

function topBranch(record: SessionRecord | undefined): readonly any[] | undefined {
  while (record && "parent" in record) record = record.parent;
  return record && !record.ended ? record.branch() : undefined;
}

function register(ctx: ExtensionContext): SessionRecord {
  const manager = ctx.sessionManager;
  const known = sessions.get(ctx.agent.id);
  if (known) {
    if (known.manager === manager) return known;
    known.ended = true;
  }
  const parentId = ctx.agent.parentId;
  const record: SessionRecord = ctx.agent.kind === "main" ? { manager, ended: false, branch: () => manager.getBranch() }
    : { manager, ended: false, parent: parentId === undefined ? undefined : sessions.get(parentId) };
  sessions.set(ctx.agent.id, record);
  return record;
}

function unregister(ctx: ExtensionContext): void {
  const record = sessions.get(ctx.agent.id);
  if (!record || record.manager !== ctx.sessionManager) return;
  record.ended = true;
  sessions.delete(ctx.agent.id);
}

function registerAddonSelection(pi: ExtensionAPI): void {
  const catalog = readAddonCatalog();
  const mattSkills = catalog ? readMattSkills(Object.keys(catalog.questions)) : new Set<string>();
  let selectionQueue: Promise<unknown> = Promise.resolve();
  for (const name of ["inject_principles", "inject_addons"] as const) pi.registerTool({
    name,
    label: name === "inject_principles" ? "Inject principles" : "Inject Addons",
    description: `Select ${name === "inject_principles" ? "principle Addons" : "Addons, including principles"} from intent you have gathered from the task's real context.`,
    defaultInactive: true,
    loadMode: "essential",
    parameters: { type: "object", properties: { intent: { type: "string" } }, required: ["intent"] } as TSchema,
    async execute(_id, { intent }: { intent: string }, signal, _onUpdate, ctx) {
      const selection = selectionQueue.then(async () => {
        if (signal?.aborted) return;
        const request = preprocessTinyMessage(intent, INTENT_LIMIT);
        const selected = request && catalog && ctx.agent.kind === "main" && holdsMattRun(ctx.sessionManager.getBranch(), mattSkills)
          ? await withDeadline(JUDGE_DEADLINE_MS, async judgeSignal => {
            if (!hasNativeJudge(settings, ctx.modelRegistry)) return;
            const questions = undeliveredQuestions(catalog, ctx.sessionManager.getEntries());
            const scoped = name === "inject_principles"
              ? Object.fromEntries(Object.entries(questions).filter(([key]) => key.startsWith("principle-"))) : questions;
            if (!Object.keys(scoped).length) return;
            return picksMessage(await pickAddons(ctx, addonJudgeState(catalog, request), scoped, judgeSignal), PRECEDENCE);
          }, signal) : undefined;
        if (signal?.aborted) return;
        const text = selected?.message.content ?? "No Addons selected.";
        if (selected) pi.appendEntry("vstack-addons", text);
        return { content: [{ type: "text" as const, text }], details: {} };
      });
      selectionQueue = selection.catch(() => {});
      return await unlessAborted(signal, () => selection) ?? {
        content: [{ type: "text" as const, text: "No Addons selected." }], details: {},
      };
    },
  });
  const activateTools = async (_event: unknown, ctx: ExtensionContext) => {
    if (ctx.agent.kind !== "main") return;
    const active = pi.getActiveTools();
    for (const name of ["inject_principles", "inject_addons"]) {
      if (!active.includes(name)) active.push(name);
    }
    await pi.setActiveTools(active);
  };
  pi.on("session_start", activateTools);
  pi.on("session_switch", activateTools);
  pi.on("before_agent_start", async (event, ctx) => {
    const session = register(ctx);
    const manager = ctx.sessionManager;
    if (!catalog || !mattSkills.size) return;
    if (ctx.agent.kind !== "main") {
      if (!JUDGED_AGENTS.has(ctx.agent.name)) return;
      if (startsMidSession(manager.getBranch())) return;
      const top = topBranch(session);
      if (!top || !holdsMattRun(top, mattSkills)) return;
      const request = cleanBrief(event.prompt);
      if (!request) return;
      return withDeadline(JUDGE_DEADLINE_MS, async signal => {
        if (!hasNativeJudge(settings, ctx.modelRegistry)) return;
        return picksMessage(await pickAddons(ctx, briefJudgeState(catalog, request), briefQuestions(catalog), signal));
      });
    }
    const skill = typedSkill(event.prompt);
    const startsRun = skill !== undefined && mattSkills.has(skill);
    if (!startsRun) return;
    const build = skill === "implement" || skill === "implement-spec";
    return { message: {
      customType: "vstack-addon-instruction", display: true, attribution: "agent" as const,
      content: build
        ? "Gather intent from the issue, spec, ticket, and conversation, then call inject_principles with it. Call again if the work changes."
        : "Gather intent from the issue, ticket, map Notes, and conversation, then call inject_addons with it. Call again if the work changes.",
    } };
  });
  pi.on("session_shutdown", (_event, ctx) => unregister(ctx));
  pi.on("session_switch", (_event, ctx) => unregister(ctx));
}

interface TernPlugins {
  plugins: { id: string; status: string; window: boolean; blocks: { id: string }[] }[];
}

interface TernOpened {
  blocks: unknown[];
}

const AGE = /^\d+[hdw]?$/;

/**
 * Opens the vstack-clean Tern plugin's popup over the calling pane, or says why it cannot. The plugin claims the
 * trigger path `<home>/.vstack/clean-popup/<pane>/<age>/<witness>`, which never exists. `tern open --json`
 * reports the file blocks it opened. After the readiness check, only exit 0 with no file blocks counts as handled.
 */
async function openCleanPopup(pi: ExtensionAPI, age: string, witness: string): Promise<string | undefined> {
  if (!AGE.test(age)) return `age must look like 15d, 15, 36h, or 2w, got "${age}"`;
  const pane = process.env.TERN_PANE;
  if (!pane || !/^\d+$/.test(pane)) return "it needs Tern with the vstack-clean plugin; run it in a Tern pane";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(witness)) return "the omp session id cannot be sent to the Scratch cleanup popup";
  // A Tern update can remove the binary an older daemon put in TERN_EXE; the PATH `tern` still reaches the daemon.
  const exe = process.env.TERN_EXE;
  const tern = exe && fs.existsSync(exe) ? exe : "tern";
  const list = await pi.exec(tern, ["plugin", "list", "--json"]);
  if (list.code !== 0) return `tern plugin list failed: ${list.stderr.trim() || `exit ${list.code}`}`;
  const ready = (JSON.parse(list.stdout) as TernPlugins).plugins.some(plugin =>
    plugin.id === "vstack-clean" && plugin.status === "ready" && plugin.window && plugin.blocks.some(block => block.id === "popup"));
  if (!ready) return "the vstack-clean Tern plugin is not ready in this Tern; run /skill:setup-vstack to link it";
  const trigger = `${process.env.HOME || homedir()}/.vstack/clean-popup/${pane}/${age}/${witness}`;
  const open = await pi.exec(tern, ["open", "--json", trigger]);
  if (open.code !== 0) return `could not open the Scratch cleanup popup: ${open.stderr.trim() || `tern open exited ${open.code}`}`;
  if ((JSON.parse(open.stdout) as TernOpened).blocks.length === 0) return undefined;
  return "could not open the Scratch cleanup popup: no Tern plugin claimed the open";
}

function registerCleanCommand(pi: ExtensionAPI): void {
  pi.registerCommand("vstack-clean", {
    description: "Open the Scratch cleanup popup in Tern: /vstack-clean [age] (default 15d).",
    async handler(age, ctx) {
      if (!ctx.hasUI) {
        pi.sendMessage({
          customType: "vstack-clean",
          content: "/vstack-clean requires an interactive UI to confirm deletion. Nothing deleted.",
          display: true,
        }, { triggerTurn: false });
        return;
      }
      let refusal: string | undefined;
      try {
        refusal = await openCleanPopup(pi, age.trim() || "15d", ctx.sessionManager.getSessionId());
      } catch (error) {
        refusal = error instanceof Error ? error.message : String(error);
      }
      if (refusal) ctx.ui.notify(`/vstack-clean: ${refusal}. Nothing deleted.`, "error");
    },
  });
}
