const CATEGORIES = ["source", "configuration", "scratch", "design", "generated-metadata", "other"] as const;

/** What an investigator says about one checkout. */
export type Finding = {
  repository: string; verdict: string; contents: { category: (typeof CATEGORIES)[number]; detail: string }[];
  integration: { evidence: string } | { gap: string }; classification: string; risk: string;
  recommendation: { action: "keep" | "remove"; reason: string };
};

export function object(value: unknown, at: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${at} must be an object`);
  return value as Record<string, unknown>;
}

export function text(value: unknown, at: string): string {
  if (typeof value !== "string" || !value.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) throw new Error(`${at} must be nonempty text without control characters`);
  return value;
}

function oneLine(value: unknown, at: string): string {
  const line = text(value, at);
  if (/[\r\n\u0085\u2028\u2029]/.test(line)) throw new Error(`${at} must be one line`);
  return line;
}

/** Throws at the first field that is missing or wrong. `named` starts the messages about the two fields that the user reads first. */
export function readFinding(value: unknown, at: string, named = at): Finding {
  const input = object(value, at);
  const repository = oneLine(input.repository, `${named}.repository`);
  const verdict = oneLine(input.verdict, `${named}.verdict`);
  if (!Array.isArray(input.contents) || input.contents.length === 0) throw new Error(`${at}.contents must describe the remaining contents`);
  const contents = input.contents.map((value, n) => {
    const content = object(value, `${at}.contents[${n}]`);
    const category = CATEGORIES.find(category => category === content.category);
    if (!category) throw new Error(`${at}.contents[${n}].category must be ${CATEGORIES.join(", ")}`);
    return { category, detail: text(content.detail, `${at}.contents[${n}].detail`) };
  });
  const integration = object(input.integration, `${at}.integration`);
  if (("evidence" in integration) === ("gap" in integration)) throw new Error(`${at}.integration requires exactly one evidence or gap`);
  const compared = "evidence" in integration
    ? { evidence: text(integration.evidence, `${at}.integration.evidence`) }
    : { gap: text(integration.gap, `${at}.integration.gap`) };
  const recommendation = object(input.recommendation, `${at}.recommendation`);
  const action = recommendation.action;
  if (action !== "keep" && action !== "remove") throw new Error(`${at}.recommendation.action must be keep or remove`);
  return {
    repository, verdict, contents, integration: compared,
    classification: text(input.classification, `${at}.classification`), risk: text(input.risk, `${at}.risk`),
    recommendation: { action, reason: text(recommendation.reason, `${at}.recommendation.reason`) },
  };
}
