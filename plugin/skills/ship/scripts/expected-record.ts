import { isAbsolute } from "node:path";

type ExpectedRecord = {
  head_sha: string;
  base_sha: string;
  patch_id: string;
  required_steps: string[];
  human_needed_steps: string[];
  author_suite?: { receipt: string; tested_tree: string; scope?: "full" | "scoped" | "static" };
};

const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const sha = (value: unknown): value is string => typeof value === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);

export function parseExpectedRecord(source: string): ExpectedRecord {
  let record: unknown;
  try {
    record = JSON.parse(source);
  } catch {
    throw new Error("Write expected.json as a valid JSON object.");
  }
  if (record === null || typeof record !== "object" || Array.isArray(record)) {
    throw new Error("Write expected.json as a JSON object.");
  }
  const { head_sha, base_sha, patch_id, required_steps, human_needed_steps, author_suite } = record as Record<string, unknown>;
  if (!sha(head_sha) || !sha(base_sha) || typeof patch_id !== "string") {
    throw new Error("Set full head_sha and base_sha commit IDs and a string patch_id in expected.json.");
  }
  if (!Array.isArray(required_steps) || required_steps.length === 0 || !required_steps.every(text)) {
    throw new Error("Set required_steps in expected.json to a nonempty array of unique nonempty step IDs.");
  }
  const required = new Set(required_steps);
  if (required.size !== required_steps.length) {
    throw new Error("Remove duplicate IDs from required_steps in expected.json.");
  }
  if (!Array.isArray(human_needed_steps) || !human_needed_steps.every(text) ||
      new Set(human_needed_steps).size !== human_needed_steps.length) {
    throw new Error("Set human_needed_steps in expected.json to an array of unique required step IDs. Use [] when none need a human answer.");
  }
  for (const id of human_needed_steps) {
    if (!required.has(id)) {
      throw new Error(`human_needed_steps contains ${JSON.stringify(id)}, which is not in required_steps. Correct the ID or remove it.`);
    }
  }
  let suite: ExpectedRecord["author_suite"];
  if (author_suite !== undefined) {
    const { receipt, tested_tree, scope } = (author_suite ?? {}) as Record<string, unknown>;
    if (!text(receipt) || !isAbsolute(receipt) || !sha(tested_tree)) {
      throw new Error("Set author_suite to the absolute author check receipt path and full tested_tree ID.");
    }
    if (scope !== undefined && scope !== "full" && scope !== "scoped" && scope !== "static") {
      throw new Error("Copy author_suite.scope from the author check receipt's check result: full, scoped, or static. Omit it for a version 1 receipt.");
    }
    suite = { receipt, tested_tree, ...(scope === undefined ? {} : { scope }) };
  }
  return { head_sha, base_sha, patch_id, required_steps, human_needed_steps, author_suite: suite };
}
