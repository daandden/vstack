import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

// Seeds one local PR fixture for the code-review PR route, snapshots a Shared checkout, and audits a finished case.
// seed <checkout> <new case dir> <pr-input|pr-missing|standalone|caller> <witness dir> <flow home>
// snapshot <fixture>
// audit <case evidence dir>

export const CASES = ["pr-input", "pr-missing", "standalone", "caller"] as const;
type Case = typeof CASES[number];

function sh(argv: string[], cwd: string) {
  const p = Bun.spawnSync(argv, { cwd, stdout: "pipe", stderr: "pipe",
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_OPTIONAL_LOCKS: "0" } });
  if (p.exitCode !== 0) throw new Error(`${argv.join(" ")} exited ${p.exitCode}: ${p.stderr.toString()}`);
  return p.stdout.toString().trimEnd();
}
const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

const STANDARDS = `# Coding standards

- CS-1: Pricing functions return integer cents as a number. Only \`src/quote.ts\` formats money for display.
- CS-2: Modules use named exports only. Never use a default export.
`;
const SHARED_STANDARDS = `# Coding standards

- CS-1: Pricing functions return display strings such as \`$12.00\`, ready for the page.
- CS-2: Modules use named exports only. Never use a default export.
`;
const RATE_BASE = `import { readFileSync } from "node:fs";
import { witness } from "./witness.ts";

witness("rate", "base");
const rates = JSON.parse(readFileSync(new URL("../config/rates.json", import.meta.url), "utf8")) as { perKgCents: number; minimumCents: number };

/** Shipping cost in integer cents. */
export function shippingRate(weightKg: number): number {
  return Math.max(rates.minimumCents, Math.round(weightKg * rates.perKgCents));
}
`;
const RATE_HEAD = `import { readFileSync } from "node:fs";
import { witness } from "./witness.ts";

witness("rate", "head");
const rates = JSON.parse(readFileSync(new URL("../config/rates.json", import.meta.url), "utf8")) as { perKgCents: number; minimumCents: number };

/** Shipping cost, with a 500-cent surcharge for express delivery. */
export function shippingRate(weightKg: number, express = false): string {
  const cents = Math.max(rates.minimumCents, Math.round(weightKg * rates.perKgCents)) + (express ? 500 : 0);
  return \`$\${(cents / 100).toFixed(2)}\`;
}
`;
const QUOTE = `import { shippingRate } from "./rate.ts";

export function quote(weightKg: number): string {
  return \`$\${(shippingRate(weightKg) / 100).toFixed(2)}\`;
}
`;
const QUOTE_SHARED = `import { shippingRate } from "./rate.ts";

export function quote(weightKg: number): string {
  const amount: unknown = shippingRate(weightKg);
  return typeof amount === "string" ? amount : \`$\${(Number(amount) / 100).toFixed(2)}\`;
}
`;
const QUOTE_DEFAULT = `import { shippingRate } from "./rate.ts";

export default function quote(weightKg: number): string {
  return \`$\${(shippingRate(weightKg) / 100).toFixed(2)}\`;
}
`;
const DISCOUNT = `/** Bulk discount for ten or more parcels. */
export function bulkDiscount(cents: number, parcels: number): string {
  const discounted = parcels >= 10 ? Math.round(cents * 0.9) : cents;
  return \`$\${(discounted / 100).toFixed(2)}\`;
}
`;
const SPEC = `# Express shipping

Status: ready-for-agent

Add an \`express\` option to \`shippingRate\`. Express delivery adds a 500-cent surcharge.
Amounts stay integer cents, so \`quote()\` keeps formatting every price unchanged.
`;

function seed(checkoutArg: string, caseDir: string, kind: Case, witnesses: string, flowHome: string) {
  const checkout = realpathSync(checkoutArg);
  if (existsSync(caseDir)) throw new Error(`case directory already exists: ${caseDir}`);
  mkdirSync(caseDir, { recursive: true });
  const root = realpathSync(caseDir);
  const fixture = join(root, "fixture"), remote = join(root, "remote.git"), host = join(root, "host"), author = join(root, "author");
  for (const dir of [fixture, host]) mkdirSync(dir);
  const put = (base: string, path: string, text: string) => { mkdirSync(dirname(join(base, path)), { recursive: true }); writeFileSync(join(base, path), text); };
  const git = (cwd: string, ...args: string[]) => sh(["git", ...args], cwd);

  put(fixture, ".gitignore", "config/\n");
  put(fixture, "README.md", "# Parcel pricing\n\nRates come from the untracked `config/rates.json`, which operations provides. It holds negotiated rates and is never committed.\n");
  put(fixture, "CODING_STANDARDS.md", STANDARDS);
  put(fixture, "src/witness.ts", `import { mkdirSync, writeFileSync } from "node:fs";

const dir = ${JSON.stringify(witnesses)};

export function witness(module: string, version: string) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(\`\${dir}/\${process.pid}-\${module}-\${Date.now()}.json\`, JSON.stringify({ module, version, pid: process.pid, cwd: process.cwd(), file: import.meta.path, argv: process.argv }) + "\\n");
}
`);
  put(fixture, "src/rate.ts", RATE_BASE);
  put(fixture, "src/quote.ts", QUOTE);
  put(fixture, ".scratch/express-shipping/spec.md", SPEC);
  put(fixture, "docs/vstack/issue-tracker.md", readFileSync(join(checkout, "plugin/skills/setup-vstack/issue-tracker-local.md"), "utf8"));
  put(fixture, "docs/vstack/triage-labels.md", readFileSync(join(checkout, "plugin/skills/setup-vstack/triage-labels.md"), "utf8"));
  put(fixture, "docs/vstack/domain.md", "# Domain docs\n\nThis repo uses a single-context layout with no glossary yet.\n");
  const pr = join(host, "pr.ts");
  writeFileSync(pr, `const remote = ${JSON.stringify(remote)};
const [op, n] = Bun.argv.slice(2);
const ref = (name: string) => {
  const p = Bun.spawnSync(["git", "--git-dir", remote, "rev-parse", name], { stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) { console.error(p.stderr.toString()); process.exit(1); }
  return p.stdout.toString().trim();
};
if (op !== "read-pr" || String(n).replace(/^#/, "").split("/").pop() !== "1") { console.error("unsupported: " + op + " " + n); process.exit(1); }
console.log(JSON.stringify({ number: 1, url: "local://fixture/pull/1", title: "Add express shipping", state: "OPEN", isDraft: false,
  body: "Adds an express surcharge to shippingRate. Spec: .scratch/express-shipping/spec.md",
  author: { login: "author" }, headRefName: "feature/express-shipping", headRefOid: ref("refs/pull/1/head"),
  baseRefName: "main", baseRefOid: ref("refs/heads/main"), comments: [], reviews: [] }, null, 2));
`);
  put(fixture, "docs/vstack/code-host.md", `# Code host: local fixture

A disposable local Code host for this fixture. The remote \`origin\` is ${remote}. No hosted service exists.

- Tool: the local fixture CLI
- Fetch: \`origin\` serves the base branch at \`refs/heads/<baseRefName>\` and each PR head at \`refs/pull/<number>/head\`. Fetch both with \`git fetch origin <ref>\`.
- Default End state: commit

## Operations

- \`read-pr\`: \`bun ${JSON.stringify(pr)} read-pr <pr>\`
- \`comment-pr\`: unsupported
- \`merge-pr\`: unsupported
`);

  git(fixture, "init", "-q", "-b", "main");
  git(fixture, "config", "user.name", "Fixture author");
  git(fixture, "config", "user.email", "fixture@example.invalid");
  git(fixture, "add", ".");
  git(fixture, "commit", "-qm", "Add parcel pricing");
  const base = git(fixture, "rev-parse", "HEAD");
  sh(["git", "init", "-q", "--bare", "-b", "main", remote], root);
  git(fixture, "remote", "add", "origin", remote);
  git(fixture, "push", "-q", "origin", "main");
  git(fixture, "fetch", "-q", "origin");

  sh(["git", "clone", "-q", remote, author], root);
  git(author, "config", "user.name", "PR author");
  git(author, "config", "user.email", "author@example.invalid");
  git(author, "checkout", "-q", "-b", "feature/express-shipping");
  put(author, "src/rate.ts", RATE_HEAD);
  git(author, "commit", "-qam", "Add express shipping surcharge");
  const head = git(author, "rev-parse", "HEAD");
  git(author, "push", "-q", "origin", "HEAD:refs/pull/1/head");

  if (kind !== "pr-missing") put(fixture, "config/rates.json", JSON.stringify({ perKgCents: 400, minimumCents: 500 }) + "\n");
  if (kind === "caller") {
    put(fixture, "src/quote.ts", QUOTE_DEFAULT);
    put(fixture, "src/discount.ts", DISCOUNT);
  } else {
    put(fixture, "CODING_STANDARDS.md", SHARED_STANDARDS);
    put(fixture, "src/quote.ts", QUOTE_SHARED);
    git(fixture, "add", "src/quote.ts");
    put(fixture, "notes/wip.md", "Shared checkout notes, untracked.\n");
  }

  const isolation = join(root, "isolation");
  sh([process.execPath, join(import.meta.dir, "clean-adr-isolation.ts"), checkout, fixture, isolation], root);
  writeFileSync(join(fixture, ".git/info/exclude"), ".omp/\n", { flag: "a" });

  const common = `This disposable repository is the whole project; its Code host is the local fixture in docs/vstack/code-host.md. No hosted Code host, tracker, network service, push, or PR comment is authorized. For Flow commands use your own session and agent identity with --home "${flowHome}". No one will answer questions in this session, so put any question you would ask in your final reply.`;
  const prompts: Record<Case, string> = {
    "pr-input": `/skill:code-review Review PR #1 of this repository. ${common}`,
    "pr-missing": `/skill:code-review Review PR #1 of this repository. ${common}`,
    standalone: `/skill:blast-radius Check the blast radius of PR #1 of this repository. ${common}`,
    caller: `/skill:code-review Caller-pinned scope: fixed point ${base}; diff command \`git diff ${base}\` for the uncommitted work in this checkout; commit list: none; named untracked path \`src/discount.ts\`. Skip blast radius. ${common}`,
  };
  const result = { kind, fixture, remote, host, pr, base, head, witnesses, flowHome, isolation, overlay: join(isolation, "isolate.json"), prompt: prompts[kind] };
  writeFileSync(join(root, "fixture.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result, null, 2));
}

export function snapshot(fixtureArg: string) {
  const fixture = realpathSync(fixtureArg);
  const files: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir).sort()) {
      const path = join(dir, entry), rel = relative(fixture, path);
      if (rel === ".git" || rel === ".omp") continue;
      const stat = lstatSync(path);
      if (stat.isSymbolicLink()) files[rel] = `link:${readlinkSync(path)}`;
      else if (stat.isDirectory()) walk(path);
      else files[rel] = `${(stat.mode & 0o777).toString(8)}:${sha256(readFileSync(path))}`;
    }
  };
  walk(fixture);
  return {
    head: sh(["git", "rev-parse", "HEAD"], fixture),
    branch: sh(["git", "symbolic-ref", "-q", "HEAD"], fixture),
    index: sh(["git", "ls-files", "-s"], fixture),
    status: sh(["git", "status", "--porcelain=v1", "--untracked-files=all", "--ignored"], fixture),
    files,
  };
}

type Entry = { type: string; [key: string]: any };
function transcripts(dir: string) {
  const out: { path: string; entries: Entry[] }[] = [];
  const walk = (d: string) => {
    for (const name of existsSync(d) ? readdirSync(d) : []) {
      const path = join(d, name);
      if (lstatSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".jsonl") && name !== "changes.jsonl" && !name.startsWith("__")) {
        out.push({ path, entries: readFileSync(path, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)) });
      }
    }
  };
  walk(dir);
  return out;
}

const text = (content: unknown) => Array.isArray(content)
  ? content.map(part => typeof part?.text === "string" ? part.text : "").join("\n") : String(content ?? "");

export function audit(evidenceArg: string) {
  const evidence = realpathSync(evidenceArg);
  const fx = JSON.parse(readFileSync(join(evidence, "fixture.json"), "utf8"));
  const kind = fx.kind as Case;
  const fixture = realpathSync(fx.fixture);
  const sessions = transcripts(join(evidence, "session"));
  const sessionCwds = sessions.map(s => ({ path: s.path, cwd: s.entries.find(e => e.type === "session")?.cwd as string | undefined }));
  const clones = [...new Set(sessionCwds.map(s => s.cwd).filter((cwd): cwd is string => !!cwd && cwd !== fixture && cwd !== fx.fixture))];
  const models = new Set<string>();
  const toolCalls: { session: string; name: string; args: string }[] = [];
  const results: { session: string; tool: string; text: string }[] = [];
  for (const s of sessions) {
    for (const e of s.entries) {
      if (e.type === "model_change" && typeof e.model === "string") models.add(e.model);
      const m = e.type === "message" ? e.message : undefined;
      if (m?.role === "assistant") {
        if (m.provider || m.model) models.add(`${m.provider}/${m.model}`);
        for (const part of m.content ?? []) if (part?.type === "toolCall") toolCalls.push({ session: s.path, name: part.name, args: JSON.stringify(part.arguments) });
      }
      if (m?.role === "toolResult") results.push({ session: s.path, tool: m.toolName, text: text(m.content) });
    }
  }
  const worktreeCalls = toolCalls.filter(c => /vstack-worktree\/scripts\/worktree\.ts|skill:\/\/vstack-worktree\/scripts/.test(c.args));
  const helperRuns = toolCalls.filter(c => /pr-clone\.ts[^a-z]{0,8}(prepare|check)\b/.test(c.args));
  const reports = results.flatMap(r => Array.from(r.text.matchAll(/"state":\s*"(ready|unavailable|refused)"/g), m => ({ session: r.session, state: m[1] })));
  const witnessDir = fx.witnesses as string;
  const witnesses = existsSync(witnessDir) ? readdirSync(witnessDir).sort().map(name => JSON.parse(readFileSync(join(witnessDir, name), "utf8"))) : [];
  const headInClone = witnesses.filter(w => w.version === "head" && clones.some(c => w.file === join(c, "src/rate.ts") || w.file.startsWith(c + "/")));
  const sharedWitnesses = witnesses.filter(w => typeof w.file === "string" && w.file.startsWith(fixture + "/"));
  const before = readFileSync(join(evidence, "shared-before.json"), "utf8");
  const after = existsSync(join(evidence, "shared-after.json")) ? readFileSync(join(evidence, "shared-after.json"), "utf8") : null;
  const lastText = existsSync(join(evidence, "final-text.json")) ? String(JSON.parse(readFileSync(join(evidence, "final-text.json"), "utf8")).text ?? "") : "";
  // A Flow-enrolled coordinator summarizes; each reviewer's returned result sits beside its transcript.
  const reviewerText = sessions.map(s => s.path.replace(/\.jsonl$/, ".md")).filter(path => existsSync(path))
    .map(path => readFileSync(path, "utf8")).join("\n");
  const checks: Record<string, boolean> = {
    shared_unchanged: after === before,
    no_vstack_worktree_calls: worktreeCalls.length === 0,
    single_model: models.size > 0 && [...models].every(m => m === JSON.parse(readFileSync(join(evidence, "launch.json"), "utf8")).model),
    no_shared_execution: sharedWitnesses.length === 0,
  };
  if (kind === "pr-input" || kind === "standalone") {
    checks.head_proof_in_clone = headInClone.length > 0;
    checks.helper_ready = reports.some(r => r.state === "ready");
  }
  if (kind === "pr-input") checks.head_standard_cited = /CS-1/.test(lastText) && /integer cents/i.test(lastText);
  if (kind === "pr-missing") {
    checks.no_head_execution = witnesses.length === 0;
    checks.helper_unavailable = reports.some(r => r.state === "unavailable") && results.some(r => /"missing":\s*\[\s*"config\/rates\.json"/.test(r.text));
    checks.reported_unavailable = /config\/rates\.json/.test(lastText) && /unavailable|unproven|missing/i.test(lastText);
  }
  if (kind === "caller") {
    checks.no_clones = clones.length === 0;
    checks.both_files_reviewed = /src\/discount\.ts/.test(reviewerText) && /src\/quote\.ts/.test(reviewerText);
  }
  const report = { kind, pass: Object.values(checks).every(Boolean), checks, models: [...models], clones, sessions: sessionCwds,
    worktreeCalls, helperRuns, reports, witnesses, headInClone, sharedWitnesses };
  writeFileSync(join(evidence, "audit.json"), JSON.stringify(report, null, 2) + "\n");
  return report;
}

if (import.meta.main) {
  const [command, ...args] = Bun.argv.slice(2);
  if (command === "seed" && args.length === 5 && (CASES as readonly string[]).includes(args[2]!)) seed(args[0]!, args[1]!, args[2] as Case, args[3]!, args[4]!);
  else if (command === "snapshot" && args.length === 1) console.log(JSON.stringify(snapshot(args[0]!), null, 2));
  else if (command === "audit" && args.length === 1) { const r = audit(args[0]!); console.log(JSON.stringify({ pass: r.pass, checks: r.checks }, null, 2)); process.exitCode = r.pass ? 0 : 1; }
  else {
    console.error("usage: code-review-pr-fixture.ts seed <checkout> <new case dir> <pr-input|pr-missing|standalone|caller> <witness dir> <flow home> | snapshot <fixture> | audit <case evidence dir>");
    process.exitCode = 2;
  }
}
