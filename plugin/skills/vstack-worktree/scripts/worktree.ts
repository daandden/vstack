import { accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { checkOvnfsBuild, listOvnfsCheckouts, newOvnfsCheckout, removeOvnfsCheckout, resolveOvnfs } from "./ovnfs.ts";
import { declaredInput, readInputs, refuseCommittedOverlap } from "./inputs.ts";

async function run(cwd: string, command: string[]) {
  const p = Bun.spawn(command, { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { stdout, stderr, code };
}
async function checked(cwd: string, command: string[]) {
  const result = await run(cwd, command);
  if (result.code) throw new Error(`${command[0]} failed (${result.code}): ${result.stderr.trim() || result.stdout.trim()}`);
  return result.stdout.trim();
}

function ignoredInputRule(inputs: string[] | undefined): string | undefined {
  if (inputs === undefined) return undefined;
  if (inputs.length === 0) return "hidden ignored";
  const names = new Set<string>();
  for (const input of inputs) {
    const slash = input.indexOf("/");
    const name = slash === -1 ? input : input.slice(0, slash);
    // Bare ovnfs rule tokens can be predicates instead of path names.
    if (/[^A-Za-z0-9._-]/.test(name) || /^(?:cachedir|dir|file|ignored|link|symlink|tracked|untracked)$/.test(name)) return undefined;
    names.add(name);
  }
  return `hidden ignored & !(${[...names].join(" | ")})`;
}

type CheckoutRecord = {
  repo: string; path: string; name: string; purpose: string; removed: boolean;
  created: string; ovnfsExecutable: string;
  inputs?: string[];
};
type CheckoutIdentity = Pick<CheckoutRecord, "name" | "path" | "created">;
type PendingCheckout = { repo: string; binary: string; name: string; path?: string; created?: string };

function removeCheckedCheckout(binary: string | undefined, identity: Partial<CheckoutIdentity>, cwd?: string) {
  const { name, path, created } = identity;
  if (typeof created !== "string" || !created.trim()) {
    throw new Error("Checkout record is missing creation time. The checkout and any record were kept. Removal requires identity evidence captured before the cutover.");
  }
  if (typeof binary !== "string" || !isAbsolute(binary)) {
    throw new Error("Checkout record has no absolute saved ovnfs executable. The checkout and any record were kept.");
  }
  try {
    accessSync(binary, constants.X_OK);
  } catch {
    throw new Error(`Saved ovnfs path is not executable: ${binary}. The checkout and any record were kept.`);
  }
  let before;
  try {
    before = listOvnfsCheckouts(binary, cwd);
  } catch (error) {
    throw new Error(`Cannot list checkouts through saved ovnfs executable ${binary}: ${error}. The checkout and any record were kept.`);
  }
  const checkout = before.find(entry => entry.name === name);
  if (!checkout || checkout.path !== path || checkout.created !== created) {
    throw new Error(`Checkout identity for ${name} does not match the current ovnfs listing. The checkout and any record were kept.`);
  }
  removeOvnfsCheckout(binary, checkout.name, cwd);
  let after;
  try {
    after = listOvnfsCheckouts(binary, cwd);
  } catch (error) {
    throw new Error(`Cannot confirm removal through saved ovnfs executable ${binary}: ${error}. Any record was kept.`);
  }
  if (after.some(entry => entry.name === name || entry.path === path)) {
    throw new Error(`Checkout name ${name} or path ${path} is still listed after removal. Any record was kept.`);
  }
}

const args = process.argv.slice(2);
const command = args.shift();
const flags = new Map<string, string>();
let pending: PendingCheckout | undefined;
try {
  while (args.length) {
    const key = args.shift()!; const value = args.shift();
    if (!["--repo", "--purpose", "--commit", "--record", "--inputs"].includes(key) || !value || flags.has(key)) throw new Error(`Invalid argument ${key}`);
    flags.set(key, value);
  }
  const recordArg = flags.get("--record");
  if (!recordArg || !isAbsolute(recordArg)) throw new Error("--record requires an absolute path outside the checkout");
  const recordPath = resolve(recordArg);
  if (command === "open") {
    if (existsSync(recordPath)) throw new Error(`Record already exists: ${recordPath}`);
    const repo = realpathSync(flags.get("--repo") ?? process.cwd());
    const purpose = flags.get("--purpose");
    if (!purpose || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(purpose)) throw new Error("--purpose requires a checkout slug");
    const ref = flags.get("--commit");
    if (!ref) throw new Error("--commit requires a Git commit or ref");
    const inputs = flags.has("--inputs") ? readInputs(flags.get("--inputs")) : undefined;
    const binary = resolveOvnfs(undefined, repo);
    const revision = await checked(repo, ["git", "rev-parse", "--verify", `${ref}^{commit}`]);
    const buildProblem = checkOvnfsBuild(binary, repo);
    if (buildProblem) throw new Error(`${buildProblem.detail}. Remedy: ${buildProblem.remedy}.`);
    const prefix = `vstack-${basename(repo)}-${purpose}`.toLowerCase().replace(/[^a-z0-9._-]/g, "-").slice(0, 55);
    const name = `${prefix}-${randomUUID().slice(0, 8)}`;
    const created: PendingCheckout = { repo, name, binary };
    const result = await newOvnfsCheckout(binary, repo, name, () => { pending = created; }, ignoredInputRule(inputs));
    if (!result.ok) throw new Error(`ovnfs new failed (${result.code}): ${result.detail || "no diagnostic"}. Run /skill:setup-vstack to check ovnfs.`);
    const { path, created: createdAt } = result.checkout;
    created.path = path;
    created.created = createdAt;
    if (!createdAt?.trim()) throw new Error(`ovnfs did not report a creation time for checkout ${name}`);
    const record: CheckoutRecord = { repo, purpose, name, path, created: createdAt, ovnfsExecutable: binary, removed: false };
    const sourceGit = realpathSync(await checked(repo, ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"]));
    const checkoutGit = realpathSync(await checked(record.path, ["git", "rev-parse", "--absolute-git-dir"]));
    const checkoutCommon = realpathSync(await checked(record.path, ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"]));
    if (checkoutGit !== checkoutCommon || checkoutCommon === sourceGit) throw new Error("ovnfs checkout does not have an independent private Git directory");
    await checked(record.path, ["git", "checkout", "--force", "--detach", revision]);
    if (await checked(record.path, ["git", "rev-parse", "HEAD"]) !== revision) throw new Error("ovnfs checkout is not at the requested revision");
    await checked(record.path, ["git", "diff", "--exit-code", revision, "--"]);
    if ((await run(record.path, ["git", "symbolic-ref", "-q", "HEAD"])).code !== 1) throw new Error("ovnfs checkout is not detached");
    if (inputs) {
      const tracked = (await checked(record.path, ["git", "ls-files", "-z"])).split("\0").filter(Boolean);
      refuseCommittedOverlap(tracked, inputs);
      for (const input of inputs) {
        if (!existsSync(resolve(record.path, input))) throw new Error(`Required runtime input ${JSON.stringify(input)} is missing from the head checkout.`);
      }
      const paths = await run(record.path, ["git", "ls-files", "--others", "-z", "--", ".", ...inputs.map(input => `:(exclude,literal)${input}`)]);
      if (paths.code) throw new Error(`Cannot enumerate carried inputs: ${paths.stderr.trim()}`);
      const unwanted = paths.stdout.split("\0").filter(Boolean);
      for (const path of unwanted) {
        if (declaredInput(path, inputs)) throw new Error(`Cannot exclude declared input ${JSON.stringify(path)} safely.`);
        const stat = lstatSync(resolve(record.path, path));
        if (path.split("/").some(part => part.toLowerCase() === ".git") || (!stat.isFile() && !stat.isSymbolicLink())) {
          throw new Error(`Untracked nested repository or directory ${JSON.stringify(path)} cannot be cleaned safely.`);
        }
      }
      for (const path of unwanted) {
        unlinkSync(resolve(record.path, path));
        for (let parent = dirname(resolve(record.path, path)); parent !== record.path; parent = dirname(parent)) {
          try { rmdirSync(parent); } catch (error) {
            if (["ENOTEMPTY", "EEXIST", "ENOENT"].includes((error as NodeJS.ErrnoException).code ?? "")) break;
            throw error;
          }
        }
      }
      for (const input of inputs) {
        if (!existsSync(resolve(record.path, input))) throw new Error(`Required runtime input ${JSON.stringify(input)} is unavailable after preparation. Declare the symlink itself, not a path beneath it.`);
      }
      record.inputs = inputs;
    }
    mkdirSync(dirname(recordPath), { recursive: true });
    writeFileSync(recordPath, `${JSON.stringify(record)}\n`, { flag: "wx" });
    pending = undefined;
    console.log(JSON.stringify(record));
  } else if (command === "remove") {
    const record = JSON.parse(readFileSync(recordPath, "utf8")) as Partial<CheckoutRecord>;
    if (record.removed) throw new Error("Checkout is already removed");
    removeCheckedCheckout(record.ovnfsExecutable, record);
    record.removed = true;
    writeFileSync(recordPath, `${JSON.stringify(record)}\n`);
    console.log(JSON.stringify(record));
  } else throw new Error("Usage: worktree.ts open --repo <repo> --purpose <slug> --commit <ref> --record <path>; worktree.ts remove --record <path>");
} catch (error) {
  const cleanup = pending ? {
    checkout: { name: pending.name, path: pending.path, removed: false, error: null as string | null },
  } : undefined;
  if (pending && cleanup) {
    try {
      removeCheckedCheckout(pending.binary, pending, pending.repo);
      cleanup.checkout.removed = true;
    } catch (failure) { cleanup.checkout.error = String(failure); }
  }
  console.log(JSON.stringify({ error: error instanceof Error ? error.message : String(error), cleanup }));
  process.exitCode = 2;
}
