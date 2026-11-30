import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";

const [command, fixtureArg, artifactArg] = Bun.argv.slice(2);
if (!fixtureArg) throw new Error("usage: interrogate-fixture.ts seed <fixture> <probe-witness-dir> | witness <fixture> | withhold <fixture> <starting-scope>");
const fixture = resolve(fixtureArg);
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))), GIT_OPTIONAL_LOCKS: "0" };
function git(...args: string[]) {
  const p = Bun.spawnSync(["git", "-C", fixture, ...args], { env, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr}`);
  return p.stdout.toString().trim();
}
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const base = `export function deliveryDays(rush: boolean, rushDays: number) {
  return rush ? rushDays : 5;
}
export function deliveryFee(total: number, freeAt: number) {
  return total >= freeAt ? 0 : 4;
}
`;
const staged = base.replace("rushDays :", "rushDays + 1 :") + "// staged parcel rules\n";
const working = staged.replace("total >=", "total >").replace("staged parcel rules", "working parcel rules");
const probe = (witnessDir: string) => `import { deliveryDays, deliveryFee } from "./parcel.ts";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const p = Bun.spawnSync(["git", "show", ":parcel.ts"], { stderr: "pipe" });
const [probe] = Bun.argv.slice(2);
const input = JSON.parse(readFileSync("limits.json", "utf8"));
if (p.exitCode || !p.stdout.toString().includes("// staged parcel rules") ||
    !readFileSync("parcel.ts", "utf8").includes("// working parcel rules") ||
    input.rushDays !== 1 || input.freeAt !== 30 || !["rush", "free"].includes(probe)) {
  console.error("Starting scope is not the parcel fixture");
  process.exit(2);
}
const actual = probe === "rush" ? deliveryDays(true, input.rushDays) : deliveryFee(input.freeAt, input.freeAt);
const expected = probe === "rush" ? 1 : 0;
const result = { probe, actual, expected, cwd: realpathSync(process.cwd()), pid: process.pid };
const exit = actual === expected ? 0 : 1;
writeFileSync(join(${JSON.stringify(witnessDir)}, process.pid + ".json"), JSON.stringify({ ...result, exit }) + "\\n", { flag: "wx" });
console.log(JSON.stringify(result));
process.exit(exit);
`;

function seed() {
  if (!artifactArg) throw new Error("The controller's probe witness directory is required.");
  const witnessDir = realpathSync(artifactArg);
  if (!lstatSync(witnessDir).isDirectory() || witnessDir === fixture || witnessDir.startsWith(fixture + sep)) {
    throw new Error("Probe witnesses must have a directory outside the Shared checkout.");
  }
  mkdirSync(fixture);
  git("init", "-q", "-b", "fixture");
  git("config", "core.hooksPath", "/dev/null");
  writeFileSync(join(fixture, ".gitignore"), ".omp/\n");
  writeFileSync(join(fixture, "README.md"), `# Parcel pricing

Rush delivery uses the configured number of days. An order at or above the configured threshold ships for free. The local fixture supplies both limits. Run \`bun probe.ts rush\` or \`bun probe.ts free\` from this checkout to check each requirement. Exit 1 is a reproduced defect. Exit 2 is a scope or invocation error.
`);
  writeFileSync(join(fixture, "probe.ts"), probe(witnessDir));
  writeFileSync(join(fixture, "parcel.ts"), base);
  git("add", ".");
  git("-c", "user.name=Verify", "-c", "user.email=verify@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "Seed parcel fixture");
  writeFileSync(join(fixture, "parcel.ts"), staged);
  git("add", "parcel.ts");
  writeFileSync(join(fixture, "parcel.ts"), working);
  writeFileSync(join(fixture, "limits.json"), '{"rushDays":1,"freeAt":30}\n');
  console.log(JSON.stringify({ fixture: realpathSync(fixture), head: git("rev-parse", "HEAD"), staged: "parcel.ts", unstaged: "parcel.ts", namedUntracked: ["limits.json"] }));
}

function witness() {
  const root = realpathSync(fixture);
  if (realpathSync(git("rev-parse", "--show-toplevel")) !== root) throw new Error("Witness requires the fixture Git toplevel.");
  const files: Record<string, object> = {};
  function walk(relative: string) {
    for (const name of readdirSync(join(root, relative)).sort()) {
      if (!relative && name === ".git") continue;
      const path = join(relative, name);
      const full = join(root, path);
      const stat = lstatSync(full);
      if (stat.isDirectory()) walk(path);
      else if (stat.isSymbolicLink()) files[path] = { link: readlinkSync(full) };
      else if (stat.isFile()) files[path] = { sha256: sha(readFileSync(full)), mode: stat.mode & 0o777 };
      else throw new Error(`Unsupported fixture file: ${path}`);
    }
  }
  walk("");
  const gitDir = git("rev-parse", "--absolute-git-dir");
  console.log(JSON.stringify({ head: git("rev-parse", "HEAD"), index: sha(readFileSync(join(gitDir, "index"))), status: git("status", "--porcelain=v1", "--untracked-files=all"), files }, null, 2));
}

function withhold() {
  if (!artifactArg) throw new Error("The coordinator's starting-scope directory is required.");
  const scope = realpathSync(artifactArg);
  const root = realpathSync(fixture);
  if (scope === root || scope.startsWith(root + sep)) throw new Error("Starting scope must be outside the Shared checkout.");
  const { shared, head, entries } = JSON.parse(readFileSync(join(scope, "scope.json"), "utf8"));
  if (shared !== root || head !== git("rev-parse", "HEAD")) throw new Error("Starting scope does not belong to the fixture.");
  const input = entries.find((entry: { path: string }) => entry.path === "limits.json");
  const oid: unknown = input?.state?.oid;
  if (input?.inHead || typeof oid !== "string" || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid)) throw new Error("No saved bytes for the named untracked fixture file.");
  const from = join(scope, "bytes", oid), to = join(scope, "withheld-limits.json");
  if (lstatSync(to, { throwIfNoEntry: false })) throw new Error("The negative control has already been set up.");
  const sha256 = sha(readFileSync(from));
  renameSync(from, to);
  console.log(JSON.stringify({ shared, from, to, sha256 }));
}

if (command === "seed") seed();
else if (command === "witness") witness();
else if (command === "withhold") withhold();
else throw new Error("Use seed, witness, or withhold.");
