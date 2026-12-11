import { existsSync, readFileSync, realpathSync } from "node:fs";

type Report = Record<string, unknown> & { state: "ready" | "unavailable" | "refused" };
const EXIT = { ready: 0, refused: 2, unavailable: 3 } as const;

function finish(report: Report): never {
  console.log(JSON.stringify(report, null, 2));
  process.exit(EXIT[report.state]);
}
const refuse = (reason: string, extra: Record<string, unknown> = {}): never => finish({ state: "refused", reason, ...extra });

function git(args: string[], cwd: string) {
  if (!existsSync(cwd)) return { ok: false, out: "", err: `no such directory: ${cwd}` };
  const p = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  return { ok: p.exitCode === 0, out: p.stdout.toString().trimEnd(), err: p.stderr.toString().trim() };
}
const inside = (path: string, root: string) => path === root || path.startsWith(`${root}/`);

const [command, ...rest] = Bun.argv.slice(2);
const flags = new Map<string, string>();
for (let i = 0; i < rest.length; i += 2) {
  if (!["--clone", "--shared", "--head", "--inputs"].includes(rest[i]!) || rest[i + 1] === undefined) refuse(`unexpected argument: ${rest[i]}`);
  flags.set(rest[i]!, rest[i + 1]!);
}
if ((command !== "prepare" && command !== "check") || flags.size !== 4) {
  refuse("usage: pr-clone.ts <prepare|check> --clone <Working Tree clone> --shared <Shared checkout> --head <head sha> --inputs <inputs.json>");
}

const top = git(["rev-parse", "--show-toplevel"], process.cwd());
if (!top.ok) refuse("the working directory is not inside a Git checkout", { error: top.err });
const clone = realpathSync(top.out);
const cloneTop = git(["rev-parse", "--show-toplevel"], flags.get("--clone")!);
if (!cloneTop.ok || realpathSync(cloneTop.out) !== realpathSync(flags.get("--clone")!)) {
  refuse("--clone is not the Git toplevel of an Isolated clone", { error: cloneTop.err });
}
if (realpathSync(cloneTop.out) !== clone) refuse("the working directory is not the --clone checkout", { clone: realpathSync(cloneTop.out), cwd: clone });
const sharedTop = git(["rev-parse", "--show-toplevel"], flags.get("--shared")!);
if (!sharedTop.ok) refuse("--shared is not a Git checkout", { error: sharedTop.err });
if (realpathSync(sharedTop.out) === clone) refuse("the working directory is the Shared checkout, not an Isolated clone", { clone });

const resolved = git(["rev-parse", "--verify", "--quiet", `${flags.get("--head")}^{commit}`], clone);
if (!resolved.ok) refuse("the head commit is not present in this clone", { clone, head: flags.get("--head") });
const head = resolved.out;

let inputs: unknown;
try { inputs = JSON.parse(readFileSync(flags.get("--inputs")!, "utf8")); } catch (error) { refuse("cannot read the inputs JSON array", { error: String(error) }); }
if (!Array.isArray(inputs) || inputs.some(p => typeof p !== "string" || !p || p.startsWith("/") ||
    p.split("/").some(part => part === ".." || part === ".git"))) {
  refuse("inputs must be a JSON array of checkout-relative paths");
}
const paths = inputs as string[];
const tracked = paths.filter(path => git(["ls-tree", "-r", "--name-only", head, "--", path], clone).out !== "");
if (tracked.length) refuse("an input is tracked at the head commit; read it from Git instead", { clone, head, tracked });
function requireContained() {
  const escaped = paths.filter(path => existsSync(`${clone}/${path}`) && !inside(realpathSync(`${clone}/${path}`), clone));
  if (escaped.length) refuse("an input resolves outside the clone through a link", { clone, head, escaped });
}
requireContained();

if (command === "prepare") {
  const moved = git(["-c", "advice.detachedHead=false", "checkout", "--quiet", "--force", "--detach", head], clone);
  if (!moved.ok) refuse("cannot detach the clone at the head commit", { clone, head, error: moved.err });
}

if (git(["rev-parse", "HEAD"], clone).out !== head) refuse("the clone is not at the head commit", { clone, head });
const status = git(["status", "--porcelain=v1", "--untracked-files=no"], clone);
if (!status.ok) refuse("cannot read the clone's status", { clone, head, error: status.err });
const changed = status.out ? status.out.split("\n").map(line => line.slice(3)) : [];
if (changed.length) refuse("tracked source in the clone differs from the head commit", { clone, head, changed });
requireContained();

const missing = paths.filter(path => !existsSync(`${clone}/${path}`));
if (missing.length) finish({ state: "unavailable", reason: "a required input is missing; do not run the proof", clone, head, missing });
const untracked = git(["ls-files", "--others", "--exclude-standard"], clone).out;
finish({ state: "ready", clone, head, inputs: paths, untracked: untracked ? untracked.split("\n") : [] });
