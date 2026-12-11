import { readFileSync } from "node:fs";
import { basename, isAbsolute, parse, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { askFormHtml } from "../../flow-page/scripts/ask-form.ts";
import type { Option, Question, Receipt } from "../../flow-page/scripts/model.ts";
import { displayField, FIELD_SEPARATOR, formatBytes } from "./display.ts";
import { isTargetedFingerprint, type Fingerprint } from "./fingerprint.ts";

const CATEGORIES = ["source", "configuration", "scratch", "design", "generated-metadata", "other"] as const;
type Recommendation = "keep" | "remove";
type InspectedTarget = {
  readonly path: string;
  readonly fingerprint: Fingerprint<"targeted">;
  readonly repository: string;
  readonly verdict: string;
  readonly integrationGap: boolean;
  readonly action: Recommendation;
  readonly source?: string;
  readonly unverifiedIgnored: readonly { path: string; files: number; bytes: number }[];
};
type ApprovalQuestion = Pick<Question, "title" | "description" | "needs"> & {
  brief: Required<Pick<NonNullable<Question["brief"]>, "unblocks" | "undo" | "no_as_today" | "no_recommendation" | "ask_reason" | "evidence_checked">>;
  ref: string;
  results?: string[];
  multi: true;
  options: Omit<Option, "recommended" | "preview">[];
};

export type ApprovalChoice = { letter: string; label: string; path: string; fingerprint: Fingerprint<"targeted">; recommendation: Recommendation; source?: string };
type ApprovalRound = {
  question_ref: string;
  mapping: ApprovalChoice[];
  contribution: { version: 1; items: [{ kind: "round"; now: string; questions: [ApprovalQuestion] }] };
};
export type ApprovalPlan = { version: 1; rounds: ApprovalRound[] };

function object(value: unknown, at: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${at} must be an object`);
  return value as Record<string, unknown>;
}

function text(value: unknown, at: string): string {
  if (typeof value !== "string" || !value.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) throw new Error(`${at} must be nonempty text without control characters`);
  return value;
}

function oneLine(value: unknown, at: string): string {
  const line = text(value, at);
  if (/[\r\n\u0085\u2028\u2029]/.test(line)) throw new Error(`${at} must be one line`);
  return line;
}

function empty(value: unknown, at: string): void {
  if (!Array.isArray(value) || value.length !== 0) throw new Error(`${at} must be an empty array`);
}

function readTargets(value: unknown): InspectedTarget[] {
  const input = object(value, "input");
  if (input.version !== 1 || !Array.isArray(input.targets)) throw new Error("input requires version 1 and a targets array");
  const paths = new Set<string>();
  return input.targets.map((value, i) => {
    const at = `targets[${i}]`;
    const target = object(value, at);
    const checkout = object(target.checkout, `${at}.checkout`);
    const path = text(checkout.path, `${at}.checkout.path`);
    if (!isAbsolute(path) || resolve(path) !== path || path === parse(path).root || /[\r\n\t]/.test(path)) throw new Error(`${at}.checkout.path must be a normalized absolute checkout path`);
    if (paths.has(path)) throw new Error(`${at}.checkout.path duplicates another target: ${path}`);
    paths.add(path);
    if (typeof checkout.kind !== "string" || !["ovnfs", "linked-worktree", "standalone-clone", "task-isolation", "orphaned-worktree"].includes(checkout.kind)) throw new Error(`${at}.checkout.kind is protected or unsupported`);
    if (checkout.outcome === "vanished" || checkout.outcome === "replaced" || checkout.outcome === "inspection failed") {
      throw new Error(`${at}.checkout has a protected ${checkout.outcome} outcome`);
    }
    const partly = checkout.outcome === "partly deleted" ? partlyDeleted(checkout, at) : undefined;
    const states = partly ? ["dirty", "clean"] : ["dirty"];
    if (checkout.verdict !== "unused" || !states.includes(checkout.state as string) || checkout.automatic !== false) throw new Error(`${at}.checkout must be unused, ${states.join(" or ")}, and nonautomatic`);
    empty(checkout.owners, `${at}.checkout.owners`);
    empty(checkout.reasons, `${at}.checkout.reasons`);
    empty(checkout.unique_history, `${at}.checkout.unique_history`);
    const fingerprint = checkout.fingerprint;
    if (!isTargetedFingerprint(fingerprint)) throw new Error(`${at}.checkout.fingerprint must be a current targeted fingerprint; run a new inventory`);
    const namedTarget = `${at} (${path})`;
    const repository = oneLine(target.repository, `${namedTarget}.repository`);
    const verdict = oneLine(target.verdict, `${namedTarget}.verdict`);
    if (!Array.isArray(target.contents) || target.contents.length === 0) throw new Error(`${at}.contents must describe the remaining contents`);
    for (const [n, value] of target.contents.entries()) {
      const content = object(value, `${at}.contents[${n}]`);
      if (!CATEGORIES.some((category) => category === content.category)) throw new Error(`${at}.contents[${n}].category must be ${CATEGORIES.join(", ")}`);
      text(content.detail, `${at}.contents[${n}].detail`);
    }
    const rawIntegration = object(target.integration, `${at}.integration`);
    if (("evidence" in rawIntegration) === ("gap" in rawIntegration)) throw new Error(`${at}.integration requires exactly one evidence or gap`);
    if ("evidence" in rawIntegration) text(rawIntegration.evidence, `${at}.integration.evidence`);
    else text(rawIntegration.gap, `${at}.integration.gap`);
    const recommendation = object(target.recommendation, `${at}.recommendation`);
    const action = recommendation.action;
    if (action !== "keep" && action !== "remove") throw new Error(`${at}.recommendation.action must be keep or remove`);
    text(target.classification, `${at}.classification`);
    text(target.risk, `${at}.risk`);
    text(recommendation.reason, `${at}.recommendation.reason`);
    return { path, fingerprint, repository, verdict, action, integrationGap: "gap" in rawIntegration, ...partly, unverifiedIgnored: partly?.unverifiedIgnored ?? [] };
  });
}
function pickerName(value: string): string {
  return value.replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\badr\s*\d+/giu, " ").trim();
}

function pickerField(value: string): string {
  return displayField(value).replace(/^ +| {2,}| +$/g, spaces => "\\u0020".repeat(spaces.length));
}

function partlyDeleted(checkout: Record<string, unknown>, at: string): { source: string; unverifiedIgnored: InspectedTarget["unverifiedIgnored"] } {
  const facts = object(checkout.partly_deleted, `${at}.checkout.partly_deleted`);
  const source = facts.source_checkout ?? checkout.source_git_dir;
  if (typeof source !== "string" || !isAbsolute(source)) throw new Error(`${at}.checkout needs the comparison source it was inspected against`);
  const groups = facts.unverified_ignored;
  if (!Array.isArray(groups)) throw new Error(`${at}.checkout.partly_deleted.unverified_ignored must be an array`);
  const unverifiedIgnored = groups.map((value, n) => {
    const group = object(value, `${at}.checkout.partly_deleted.unverified_ignored[${n}]`);
    if (!Number.isSafeInteger(group.files) || !Number.isSafeInteger(group.bytes)) throw new Error(`${at}.checkout.partly_deleted.unverified_ignored[${n}] needs file and byte counts`);
    return { path: text(group.path, `${at}.checkout.partly_deleted.unverified_ignored[${n}].path`), files: group.files as number, bytes: group.bytes as number };
  });
  return { source, unverifiedIgnored };
}

function unverifiedCost(groups: InspectedTarget["unverifiedIgnored"]): string | undefined {
  if (groups.length === 0) return undefined;
  const files = groups.reduce((sum, group) => sum + group.files, 0);
  const bytes = groups.reduce((sum, group) => sum + group.bytes, 0);
  return `Deletes ${files} ignored ${files === 1 ? "file" : "files"} (${formatBytes(bytes)}) that were never compared: ${groups.map(({ path }) => displayField(path)).join(", ")}.`;
}

function plan(targets: InspectedTarget[]): ApprovalPlan {
  const rounds: ApprovalRound[] = [];
  for (const action of ["remove", "keep"] as const) {
    const group = targets.filter((target) => target.action === action);
    const groupName = `Agent says ${action}`;
    for (let offset = 0; offset < group.length; offset += 26) {
      const number = rounds.length + 1;
      const batch = group.slice(offset, offset + 26);
      let gaps = 0;
      const mapping = batch.map(({ path, fingerprint, repository, integrationGap, source }, i) => {
        if (integrationGap) gaps++;
        const label = [`Checkout ${offset + i + 1}: ${pickerName(basename(path)) || "unnamed"}`, pickerName(repository), groupName].filter(Boolean).join(FIELD_SEPARATOR);
        return { letter: String.fromCharCode(65 + i), label, path, fingerprint, recommendation: action, ...(source ? { source } : {}) };
      });
      const question: ApprovalQuestion = {
        ref: `cleanup-approval-${number}`,
        title: `Which checkouts may be removed from "${groupName}" (batch ${number})?`,
        description: "Select only the checkouts you want removed. Unselected checkouts stay. Recommendations do not authorize removal. Removal still requires the safety checks to pass.",
        brief: {
          unblocks: "Run the final safety checks and remove only the checkouts you select.",
          undo: "Removal discards uncommitted changes and cannot be undone.",
          no_as_today: "Every selected option removes a checkout. Select none to leave all checkouts in place.",
          no_recommendation: "Each checkout has its own recommendation. Nothing is selected because removal needs your explicit choice.",
          ask_reason: "irreversible",
          evidence_checked: `Targeted inventory found no live owner, protection reason, or unique commit history for ${batch.length} dirty ${batch.length === 1 ? "checkout" : "checkouts"}. None qualified for automatic removal. The integration check reported gaps for ${gaps} of them.`,
        },
        needs: [{ need: "Compare the verdicts and recommendations to decide which checkouts to remove.", kind: "prose" }],
        multi: true,
        options: mapping.map(({ label }, i) => {
          const unverified = unverifiedCost(batch[i]!.unverifiedIgnored);
          return {
            label,
            does: [batch[i]!.path, batch[i]!.repository, batch[i]!.verdict].map(pickerField).join(FIELD_SEPARATOR),
            gains: ["Frees the checkout directory."],
            costs: ["Discards local changes in that copy.", ...(unverified ? [unverified] : [])],
          };
        }),
      };
      rounds.push({
        contribution: { version: 1, items: [{
          kind: "round",
          now: `Inspection found ${mapping.length} unused ${mapping.length === 1 ? "checkout" : "checkouts"} with uncommitted changes in this "${groupName}" batch.`,
          questions: [question],
        }] },
        question_ref: question.ref,
        mapping,
      });
    }
  }
  return { version: 1, rounds };
}

function checkForm(round: ApprovalRound, receipt: Receipt & { ask?: { html: string } }): void {
  const id = receipt?.refs?.[round.question_ref];
  const title = typeof receipt?.ask?.questions?.[0]?.question === "string" && receipt.ask.questions[0].question;
  const prefix = title && /^Q[1-9]\d*\. /.exec(title)?.[0];
  if (typeof id !== "string" || !/^question-[1-9]\d*$/.test(id) || !prefix) throw new Error("receipt does not identify the approval question");
  const question = round.contribution.items[0].questions[0];
  const expected = [{
    id, question: prefix + question.title, multi: true,
    options: round.mapping.map(({ letter, label }) => ({ label: `${letter}. ${label}` })),
  }];
  const details = new Map([[id, question.options.map(o => o.does)]]);
  if (!isDeepStrictEqual(receipt.ask?.questions, expected) || receipt.ask?.html !== askFormHtml(expected, details)) {
    throw new Error("native confirmation does not match the investigated targets; do not ask or authorize removal");
  }
}

try {
  const args = Bun.argv.slice(2);
  const check = args[0] === "check-form";
  if (args.length !== (check ? 4 : 1) || args[0].startsWith("--")) {
    throw new Error("usage: bun approval.ts <investigated-evidence.json | -> | check-form <investigated-evidence.json> <question-ref> <receipt.json>");
  }
  const file = args[check ? 1 : 0];
  const approval = plan(readTargets(JSON.parse(readFileSync(file === "-" ? 0 : file, "utf8"))));
  if (check) {
    const round = approval.rounds.find(r => r.question_ref === args[2]);
    if (!round) throw new Error(`no investigated approval round named ${args[2]}`);
    checkForm(round, JSON.parse(readFileSync(args[3], "utf8")));
    process.stdout.write('{"ok":true}\n');
  } else process.stdout.write(`${JSON.stringify(approval, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`clean-wt approval: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}
