import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync, unlinkSync } from "node:fs";
import { dirname, isAbsolute, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { declaredInput, readInputs, refuseCommittedOverlap } from "../../vstack-worktree/scripts/inputs.ts";
import { isScratchSessionId } from "../../vstack-tmp/scripts/scratch.ts";
import { parseExpectedRecord } from "./expected-record.ts";

const record = { verdict: "REFUSED", head_sha: null as string | null, base_sha: null as string | null, patch_id: null as string | null, evidence: [] as string[], notes: [] as string[], proof_steps: [] };
const removed: string[] = [];
function git(repo: string, args: string[], stdin?: Uint8Array, env = process.env): string {
  const p = Bun.spawnSync(["git", "-C", repo, ...args], { stdin, env: { ...env, GIT_OPTIONAL_LOCKS: "0" } });
  if (p.exitCode) throw new Error(p.stderr.toString().trim() || `git ${args[0]} failed`);
  return new TextDecoder("utf-8", { fatal: true }).decode(p.stdout);
}
function inside(path: string, parent: string): boolean {
  return path === parent || path.startsWith(parent + sep);
}
function safeLeaf(root: string, path: string): string {
  const full = resolve(root, path);
  if (!inside(full, root) || full === root || path.split("/").includes(".git")) throw new Error(`Unsafe Git path ${JSON.stringify(path)}`);
  for (let parent = dirname(full); parent !== root; parent = dirname(parent)) {
    if (!lstatSync(parent).isDirectory() || lstatSync(parent).isSymbolicLink()) throw new Error(`Unsafe parent of ${JSON.stringify(path)}`);
  }
  return full;
}
type PlannedCommand =
  | { step: string; kind: "script"; manifest: string; name: string }
  | { step: string; kind: "path"; path: string }
  | { step: string; kind: "executable"; name: string }
  | { step: string; kind: "helper"; path: string };

const nonempty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const checkoutPath = (value: unknown): value is string => typeof value === "string" && value.length > 0 && !isAbsolute(value) &&
  value.split("/").every(part => part && part !== "." && part !== ".." && part.toLowerCase() !== ".git");

function readPlan(path: string, requiredSteps: string[]) {
  let plan: unknown;
  try {
    plan = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`Write the proof plan at ${JSON.stringify(path)} as a readable JSON object or correct --plan.`);
  }
  const { target, commands } = (plan !== null && typeof plan === "object" && !Array.isArray(plan) ? plan : {}) as Record<string, unknown>;
  const paths = (target !== null && typeof target === "object" ? target as Record<string, unknown> : {}).paths;
  if (!Array.isArray(paths) || !paths.every(checkoutPath)) {
    throw new Error("Set target.paths in the proof plan to the checkout-relative paths of the run-owned proof target. Use [] when this run owns no work in the Shared checkout.");
  }
  if (!Array.isArray(commands)) throw new Error("Set commands in the proof plan to an array of planned commands.");
  const required = new Set(requiredSteps);
  const planned = commands.map((command: unknown): PlannedCommand => {
    const c = (command !== null && typeof command === "object" ? command : {}) as Record<string, unknown>;
    const where = `Planned command ${JSON.stringify(command)}`;
    if (!nonempty(c.step)) throw new Error(`${where} needs a step ID.`);
    if (!required.has(c.step)) throw new Error(`${where}: step ${JSON.stringify(c.step)} is not in required_steps. Plan only required proof.`);
    if (c.kind === "script" && checkoutPath(c.manifest) && nonempty(c.name)) return { step: c.step, kind: c.kind, manifest: c.manifest, name: c.name };
    if (c.kind === "path" && checkoutPath(c.path)) return { step: c.step, kind: c.kind, path: c.path };
    if (c.kind === "executable" && nonempty(c.name) && !c.name.includes("/")) return { step: c.step, kind: c.kind, name: c.name };
    if (c.kind === "helper" && typeof c.path === "string" && isAbsolute(c.path)) return { step: c.step, kind: c.kind, path: c.path };
    throw new Error(`${where} needs kind script with a checkout-relative manifest and name, path with a checkout-relative path, executable with a bare name, or helper with an absolute path.`);
  });
  for (const step of requiredSteps) {
    if (!planned.some(command => command.step === step)) throw new Error(`Plan at least one command for required step ${JSON.stringify(step)}. Do not drop required proof.`);
  }
  return { paths: [...new Set(paths as string[])], commands: planned };
}

function preSpawn(options: Map<string, string>) {
  if (!isAbsolute(options.get("--scratch-dir") ?? "")) {
    throw new Error("Pass the absolute project Scratch dir with --scratch-dir.");
  }
  if (!isScratchSessionId(options.get("--session-id"))) {
    throw new Error("Pass the parent Scratch session id with --session-id. Use the parent omp session's valid PI_SESSION_ID.");
  }
  const expectedPath = options.get("--expected");
  if (!expectedPath || !isAbsolute(expectedPath)) {
    throw new Error("Pass the absolute path to the attempt's expected.json with --expected.");
  }
  const planPath = options.get("--plan");
  if (!planPath || !isAbsolute(planPath)) {
    throw new Error("Pass the absolute path to the attempt's proof plan with --plan.");
  }
  let source: string;
  try {
    source = readFileSync(expectedPath, "utf8");
  } catch {
    throw new Error(`Write a readable expected.json at ${JSON.stringify(expectedPath)} or correct --expected.`);
  }
  const expected = parseExpectedRecord(source);
  const { human_needed_steps, head_sha, base_sha } = expected;
  if (human_needed_steps.length > 0) {
    throw new Error(`Required steps need a human answer: ${human_needed_steps.map(id => JSON.stringify(id)).join(", ")}. Revise the proof plan under the existing proof and waiver rules before spawning.`);
  }
  const plan = readPlan(planPath, expected.required_steps);
  const sharedArg = options.get("--shared");
  const sharedFix = "Pass the absolute Git toplevel of the Shared checkout with --shared.";
  if (!sharedArg || !isAbsolute(sharedArg)) throw new Error(sharedFix);
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_NO_LAZY_FETCH: "1" };
  const sharedGit = (...args: string[]) => git(sharedArg, args, undefined, env);
  const revParse = (...args: string[]) => sharedGit("rev-parse", ...args).trim();
  let shared: string, sharedGitDir: string;
  try {
    for (const key of revParse("--local-env-vars").split("\n")) delete env[key];
    shared = realpathSync(sharedArg);
    if (realpathSync(revParse("--show-toplevel")) !== shared) throw new Error("Not the Git toplevel.");
    sharedGitDir = realpathSync(revParse("--path-format=absolute", "--git-common-dir"));
  } catch (error) {
    throw new Error(sharedFix, { cause: error });
  }
  for (const [field, sha] of [["head", head_sha], ["base", base_sha]]) {
    const fix = `Fetch the ${field} commit ${sha} into the Shared checkout or correct ${field}_sha in expected.json.`;
    try {
      if (revParse("--verify", `${sha}^{commit}`) !== sha) throw new Error("Not the exact commit.");
    } catch (error) {
      throw new Error(fix, { cause: error });
    }
  }
  if (plan.paths.length > 0) {
    const dirty = sharedGit("status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames", "--",
      ...plan.paths.map(path => `:(top,literal)${path}`)).split("\0").filter(Boolean).map(entry => entry.slice(3));
    if (dirty.length > 0) {
      throw new Error(`The Shared checkout holds uncommitted work in the proof target: ${dirty.map(path => JSON.stringify(path)).join(", ")}. Commit the proof target and verify that commit, or correct target.paths.`);
    }
  }
  const headFile = (path: string, missing: string) => {
    const entry = sharedGit("ls-tree", "-z", "--full-tree", head_sha, "--", path).split("\0")[0];
    const match = /^(100644|100755) blob ([a-f0-9]+)\t([\s\S]+)$/.exec(entry ?? "");
    if (!match || match[3] !== path) throw new Error(missing);
    try {
      sharedGit("cat-file", "-e", `${match[2]}^{blob}`);
    } catch (error) {
      throw new Error(`${missing} Its object is not available in the Shared checkout.`, { cause: error });
    }
    return match[2];
  };
  const outsideCheckout = (path: string) => !inside(path, shared) || inside(path, sharedGitDir);
  const commands = plan.commands.map(command => {
    if (command.kind === "script") {
      const oid = headFile(command.manifest, `Manifest ${JSON.stringify(command.manifest)} is not a file at head ${head_sha}.`);
      let scripts: unknown;
      try {
        scripts = JSON.parse(sharedGit("cat-file", "blob", oid)).scripts;
      } catch (error) {
        throw new Error(`Manifest ${JSON.stringify(command.manifest)} at head ${head_sha} is not a JSON object with scripts.`, { cause: error });
      }
      const body = scripts !== null && typeof scripts === "object" ? (scripts as Record<string, unknown>)[command.name] : undefined;
      if (!nonempty(body) || !Object.hasOwn(scripts as object, command.name)) {
        throw new Error(`Planned script ${JSON.stringify(command.name)} is missing from ${command.manifest} at head ${head_sha}. Commit the script or correct the plan.`);
      }
      return { ...command, resolved: `${head_sha}:${command.manifest} ${oid}` };
    }
    if (command.kind === "path") {
      const oid = headFile(command.path, `Planned path ${JSON.stringify(command.path)} is not a file at head ${head_sha}. Commit it or correct the plan.`);
      return { ...command, resolved: `${head_sha}:${command.path} ${oid}` };
    }
    if (command.kind === "executable") {
      const found = Bun.which(command.name, { PATH: env.PATH ?? "", cwd: "/" });
      if (!found) throw new Error(`Planned executable ${JSON.stringify(command.name)} is not on PATH. Install it or correct the plan.`);
      const resolved = realpathSync(found);
      if (!outsideCheckout(resolved) || !outsideCheckout(resolve(found))) {
        throw new Error(`Planned executable ${JSON.stringify(command.name)} resolves inside the Shared checkout at ${JSON.stringify(found)}. Plan a manifest script or checkout path that the head commits.`);
      }
      return { ...command, resolved };
    }
    let resolved: string;
    try {
      resolved = realpathSync(command.path);
      if (!lstatSync(resolved).isFile()) throw new Error("Not a file.");
    } catch (error) {
      throw new Error(`Planned helper ${JSON.stringify(command.path)} is not a readable file.`, { cause: error });
    }
    if (!outsideCheckout(resolved) || !outsideCheckout(command.path)) {
      throw new Error(`Planned helper ${JSON.stringify(command.path)} is inside the Shared checkout. Plan it with kind path so it resolves at the head.`);
    }
    return { ...command, resolved };
  });
  return { head_sha, base_sha, target: { paths: plan.paths }, commands };
}

function prepareVerifier(command: string, options: Map<string, string>) {
  const repo = realpathSync(options.get("--repo") ?? process.cwd());
  const sharedArg = options.get("--shared");
  if (!sharedArg || !isAbsolute(sharedArg)) throw new Error("Shared checkout absolute path is required in the brief.");
  const shared = realpathSync(sharedArg);
  const top = realpathSync(git(repo, ["rev-parse", "--show-toplevel"]).trim());
  if (repo !== top || shared === top) throw new Error("Shared checkout must differ from the verifier's own Git toplevel. Use an isolated eval agent and /skill:setup-vstack.");
  if (realpathSync(git(shared, ["rev-parse", "--show-toplevel"]).trim()) !== shared) throw new Error("Shared checkout must name its Git toplevel.");
  const requiredInputs = readInputs(options.get("--inputs"));
  const recordPath = options.get("--record");
  if (!recordPath || !isAbsolute(recordPath)) throw new Error("Checkout record absolute path is required.");
  const checkout = command === "clean-head" ? JSON.parse(readFileSync(recordPath, "utf8")) : null;
  if (command === "clean-head" && (!checkout || checkout.removed !== false ||
      typeof checkout.repo !== "string" || realpathSync(checkout.repo) !== repo ||
      typeof checkout.path !== "string" || !isAbsolute(checkout.path))) throw new Error("A live detached checkout record from vstack-worktree is required.");
  if (command === "preflight" && existsSync(recordPath)) throw new Error("Checkout record collision. Never reuse an existing record.");
  const worktree = checkout ? realpathSync(checkout.path) : null;
  if (worktree && (inside(worktree, repo) || inside(worktree, shared) || inside(repo, worktree) || inside(shared, worktree))) throw new Error("Head worktree must be outside the isolated clone and Shared checkout.");
  for (const [key, field] of [["--head", "head_sha"], ["--base", "base_sha"]] as const) {
    const sha = options.get(key);
    if (!sha || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha) || git(repo, ["rev-parse", "--verify", `${sha}^{commit}`]).trim() !== sha) throw new Error(`A full valid ${key.slice(2)} commit SHA is required.`);
    record[field] = sha;
  }
  refuseCommittedOverlap(git(repo, ["ls-tree", "-r", "-z", "--name-only", "--full-tree", record.head_sha!]).split("\0").filter(Boolean), requiredInputs);
  const diff = git(repo, ["diff", "--no-ext-diff", "--no-textconv", `${record.base_sha}...${record.head_sha}`]);
  record.patch_id = git(repo, ["patch-id", "--stable"], Buffer.from(diff)).trim().split(/\s+/)[0];
  if (command === "preflight") {
    for (const input of requiredInputs) {
      if (existsSync(resolve(repo, input))) continue;
      const name = JSON.stringify(input);
      if (existsSync(resolve(shared, input))) {
        throw new Error(`The Isolated clone did not carry required runtime input ${name} from the Shared checkout. The Verify skill must restore it in the head checkout or stop declaring it.`);
      }
      throw new Error(`Required runtime input ${name} is missing from the Isolated clone and missing from the Shared checkout. Set up the required input in the Shared checkout first.`);
    }
  }
  const common = realpathSync(git(repo, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim());
  const sharedCommon = realpathSync(git(shared, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim());
  const excludes = resolve(sharedCommon, "info/exclude");
  if (command === "clean-head") {
    if (!worktree || !existsSync(worktree) || realpathSync(git(worktree, ["rev-parse", "--show-toplevel"]).trim()) !== worktree) throw new Error("Head checkout is not a Git toplevel.");
    const headCommon = realpathSync(git(worktree, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim());
    const headGit = realpathSync(git(worktree, ["rev-parse", "--absolute-git-dir"]).trim());
    if (headGit !== headCommon || headCommon === common || headCommon === sharedCommon) throw new Error("Head checkout must have an independent private Git directory.");
    if (git(worktree, ["rev-parse", "HEAD"]).trim() !== record.head_sha || git(worktree, ["rev-parse", "--abbrev-ref", "HEAD"]).trim() !== "HEAD") throw new Error("Head worktree must be detached at the requested head SHA.");
    if (!Array.isArray(checkout.inputs) || JSON.stringify(checkout.inputs) !== JSON.stringify(requiredInputs)) throw new Error("Head checkout must be constructed with the same declared --inputs through vstack-worktree.");
    function validateTracked(worktree: string) {
      git(worktree, ["diff", "--exit-code", "--no-ext-diff", "--no-textconv", "--cached", record.head_sha!, "--"]);
      for (const entry of git(worktree, ["ls-files", "--stage", "-z"]).split("\0").filter(Boolean)) {
        const match = /^(\d+) ([a-f0-9]+) 0\t([\s\S]+)$/.exec(entry);
        if (!match) throw new Error("Unmerged tracked index in head worktree.");
        const [, mode, expected, name] = match;
        if (mode === "160000") throw new Error(`Submodule ${JSON.stringify(name)} cannot establish the head tracked tree. Refuse rather than test carried nested state.`);
        const full = safeLeaf(worktree, name); const stat = lstatSync(full);
        let actual: string;
        if (mode === "120000" && stat.isSymbolicLink()) actual = git(worktree, ["hash-object", "--stdin"], Buffer.from(readlinkSync(full))).trim();
        else if ((mode === "100644" || mode === "100755") && stat.isFile()) {
          if (Boolean(stat.mode & 0o111) !== (mode === "100755")) throw new Error(`Dirty tracked mode at ${JSON.stringify(name)}`);
          actual = git(worktree, ["hash-object", `--path=${name}`, "--", full]).trim();
        } else throw new Error(`Unexpected tracked file type at ${JSON.stringify(name)}`);
        if (actual !== expected) throw new Error(`Dirty tracked content at ${JSON.stringify(name)}`);
      }
    }
    const globalDefault = resolve(process.env.XDG_CONFIG_HOME ?? resolve(homedir(), ".config"), "git/ignore");
    const globalExcludes = resolve(worktree, git(worktree, ["config", "--path", "--default", globalDefault, "--get", "core.excludesFile"]).trim());
    const excludeArgs = ["--exclude-per-directory=.gitignore", ...[globalExcludes, excludes].filter(existsSync).map(path => `--exclude-from=${path}`)];
    const others = () => git(worktree, ["ls-files", "--others", ...excludeArgs, "-z"]).split("\0").filter(Boolean);
    validateTracked(worktree);
    const tracked = new Set(git(worktree, ["ls-files", "-z"]).split("\0").filter(Boolean));
    for (const input of requiredInputs) {
      if (!existsSync(resolve(worktree, input))) throw new Error(`Required runtime input ${JSON.stringify(input)} is missing from the head checkout.`);
    }
    const runtimeExclusions = [".", ...requiredInputs.map(input => `:(exclude,literal)${input}`)];
    const rawOthers = git(worktree, ["ls-files", "--others", "-z", "--", ...runtimeExclusions]);
    if (rawOthers) {
      const check = Bun.spawnSync(["git", "-C", worktree, "check-ignore", "--verbose", "--non-matching", "-z", "--stdin"], {
        stdin: Buffer.from(rawOthers), env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      });
      if (check.exitCode !== 0 && check.exitCode !== 1) throw new Error(`Cannot validate untracked ignore rules: ${check.stderr.toString()}`);
      const matches = new TextDecoder("utf-8", { fatal: true }).decode(check.stdout).split("\0");
      for (let i = 0; i + 3 < matches.length; i += 4) {
        const source = matches[i];
        const name = matches[i + 3];
        const cloneExcludedIgnore = (name === ".gitignore" || name.endsWith("/.gitignore")) &&
          (source === ".git/info/exclude" || resolve(worktree, source) === resolve(headCommon, "info/exclude"));
        if (cloneExcludedIgnore) throw new Error(`Untracked ignore rules in ${JSON.stringify(name)} are masked by clone-local exclusions. Establish a head tree without those rules.`);
        if (source && !isAbsolute(source) && source !== ".git/info/exclude" && !tracked.has(source)) throw new Error(`Untracked ignore rules in ${JSON.stringify(source)} could hide carried source. Establish a head tree without those rules.`);
      }
    }
    const unwanted = others().filter(name => !declaredInput(name, requiredInputs));
    const unwantedSet = new Set(unwanted);
    const ignoredUndeclared = rawOthers.split("\0").filter(name => name && !unwantedSet.has(name));
    if (ignoredUndeclared.length) throw new Error(`Undeclared ignored input ${JSON.stringify(ignoredUndeclared[0])} could hide carried source. Establish a committed head with only declared runtime inputs.`);
    for (const name of unwanted) {
      const stat = lstatSync(safeLeaf(worktree, name));
      if (!stat.isFile() && !stat.isSymbolicLink()) throw new Error(`Untracked nested repository or directory ${JSON.stringify(name)} cannot be cleaned safely.`);
    }
    for (const name of unwanted) { unlinkSync(safeLeaf(worktree, name)); removed.push(name); }
    validateTracked(worktree);
    if (others().some(name => !declaredInput(name, requiredInputs))) throw new Error("Untracked nonignored inputs remain in the head worktree.");
  }
  console.log(JSON.stringify({ ok: true, head_sha: record.head_sha, base_sha: record.base_sha, patch_id: record.patch_id, repo, shared, worktree, shared_excludes: excludes, inputs: requiredInputs, removed }));
}

const [command, ...args] = process.argv.slice(2);
const callerSide = command === "pre-spawn";
try {
  if (!callerSide && command !== "preflight" && command !== "clean-head") {
    throw new Error("Unknown command. Use pre-spawn, preflight, or clean-head.");
  }
  const allowed = callerSide
    ? ["--shared", "--scratch-dir", "--session-id", "--expected", "--plan"]
    : ["--repo", "--shared", "--head", "--base", "--record", "--inputs"];
  const options = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    if (!allowed.includes(args[i]) || args[i + 1] === undefined || options.has(args[i]) || (!callerSide && !args[i + 1])) {
      throw new Error(callerSide
        ? "Use pre-spawn with --shared, --scratch-dir, --session-id, --expected, and --plan."
        : "Use preflight or clean-head with --repo, --shared, --head, --base, --record, and --inputs.");
    }
    options.set(args[i], args[i + 1]);
  }
  if (callerSide) console.log(JSON.stringify({ ok: true, ...preSpawn(options) }));
  else prepareVerifier(command, options);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  if (callerSide) {
    console.log(JSON.stringify({ ok: false, error: message }));
  } else {
    record.notes.push(message);
    if (removed.length) record.notes.push(`Removed untracked paths: ${JSON.stringify(removed)}`);
    console.log(JSON.stringify(record));
  }
  process.exitCode = 2;
}
