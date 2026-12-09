import { spawnSync } from "bun";
import { createHash } from "node:crypto";
import {
  appendFileSync, chmodSync, chownSync, copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { join } from "node:path";

const [phase, pathArg] = process.argv.slice(2);
const evidence = realpathSync(pathArg);
const installation = join(evidence, "install");
const fixture = join(evidence, "fixture");
const rw = join(installation, "pikpak-rw");
const driver = join(installation, "driver");
const cliLog = join(installation, "cli.log");
const folderReceipt = join(installation, "runtime", "folder-receipt.json");
const casesLog = join(evidence, "cases.log");
const folder = "folder_621";
const file = "baseline_621";
const planted = "planted_621";
const vstackFolder = "vstack_folder_621";
const repoFolder = "repo_folder_621";
const repoFile = "repo_file_621";
const fig = join(fixture, "Target.fig");
const decoy = join(fixture, "Decoy.fig");
const bytes = "agreed fixture bytes\n";
const digest = createHash("sha256").update(bytes).digest("hex");
const name = digest + ".fig";
const revisionName = "c".repeat(64) + ".fig";
const cmd = [process.execPath, "--no-env-file", import.meta.path];
const flags = ["-F", "json"];
const savedHome = join(evidence, "saved-pikpak");
const credentials = join(savedHome, ".credentials.json");
const pat = join(savedHome, ".pat.json");
const savedHomeLink = join(installation, "private", "pikpak-home");
const dummyLogin = "fixture-pikpak-login";

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Error(reason);
}
function event(name: string, fields: Record<string, unknown> = {}, success = true) {
  appendFileSync(casesLog, JSON.stringify({ test: name, result: success ? "pass" : "fail", ...fields }) + "\n");
  check(success, name);
}
function trace() { return existsSync(cliLog) ? readFileSync(cliLog, "utf8").trimEnd().split("\n") : []; }
function exec(argv: string[], env?: Record<string, string | undefined>, cwd?: string) {
  const r = spawnSync(argv, { env, cwd, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
  return { status: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
}
function request(label: string, argv: string[], status: number, extra?: (result: ReturnType<typeof exec>) => boolean) {
  const before = trace().length;
  const result = exec(argv);
  const executed = trace().length - before;
  event(label, { ...result, executed }, result.status === status && executed === (status === 1 ? 0 : 1) && (!extra || extra(result)));
  return result;
}
function allow(label: string, argv: string[], extra?: (result: ReturnType<typeof exec>) => boolean) {
  return request(label, argv, 0, extra);
}
function deny(label: string, argv: string[], reason: string) {
  return request(label, argv, 1, ({ stderr }) => stderr.includes(reason));
}
function download(id: string, path: string) { return [rw, "download", id, "-o", path]; }
function upload(path: string, folderID = folder, fileName = name) {
  return [rw, "upload", path, "-p", folderID, "-n", fileName, "-w", ...flags];
}
function local(fileName: string) { return join(fixture, fileName); }
function source(fileName: string) { return join(installation, fileName); }
function archive() { return readFileSync(source("last-state.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line)); }

function removeRequest(fields = {}) {
  return ["/bin/sh", "-c", 'printf "%s\\n" "$1" > "$2" && exec "$3" driver-cli', "test",
    JSON.stringify({ action: "remove", ...fields }), source("runtime/owner-request.json"), driver];
}
function cleanupRefusals() {
  deny("forged remove request with an unrelated folder ID never reaches the CLI",
    removeRequest({ value: "unrelated_parent_id" }), "remove request must contain only the action");
  deny("driver CLI cannot emit an account-root page on request", removeRequest({ action: "parent" }), "unsupported driver CLI operation");
  const receipt = readFileSync(folderReceipt, "utf8");
  try {
    rmSync(folderReceipt);
    deny("remove without a mkdir receipt never reaches the CLI", removeRequest(), "missing run-folder receipt");

    writeFileSync(folderReceipt, JSON.stringify({ ...JSON.parse(receipt), id: "unrelated_parent_id" }), { mode: 0o600 });
    const before = trace().length;
    const result = exec(removeRequest());
    const calls = trace().slice(before);
    event("tampered receipt for a differently named folder lists the parent but never calls rm",
      { ...result, calls }, result.status === 1 && result.stderr.includes("receipt does not match the parent listing") &&
      calls.length === 1 && calls[0].endsWith("argv=ls -F json"));
  } finally {
    writeFileSync(folderReceipt, receipt, { mode: 0o600 });
  }
}

function unauthenticatedProof() {
  const before = trace().length;
  const rejected = exec([rw, "ls", ...flags]);
  const calls = trace().slice(before);
  event("failing auth sends the first read to the presented root with an invalid token in a separate empty CLI home",
    { ...rejected, calls }, rejected.status === 1 && rejected.stderr.includes("UNAUTHENTICATED") && calls.length === 1 &&
    /^command=ls token=invalid state=isolated config=yes ps_check=clean entries=0 .*home=failing-auth-home /.test(calls[0]) &&
    calls[0].trimEnd().endsWith(`argv=ls ${folder} -F json`));
  event("failing-auth read redacts the generated token", rejected,
    !rejected.stdout.includes("invalid-") && !rejected.stderr.includes("invalid-") && rejected.stderr.includes("[redacted]"));
  for (const args of [
    ["ls", "unrelated_parent_id", ...flags], ["ls", folder, "-t", "root-page-621", ...flags],
    ["mkdir", "vstack", ...flags],
    ["mkdir", "nested", "-p", folder, ...flags],
    ["get", file, ...flags], upload(fig).slice(1), download(file, local("unauthenticated.fig")).slice(1),
  ]) {
    deny(`failing auth refuses ${args.join(" ")} before the CLI`, [rw, ...args], "failing-auth launcher accepts only an unpaginated presented-root listing");
  }
  deny("failing auth mode cannot seal a download", [driver, "download-only", file], "failing-auth mode is active");
}

function failingAuthProof() {
  renameSync(savedHomeLink, savedHomeLink + ".held");
  try {
    const failedAuth = exec([driver, "failing-auth", "--", ...cmd, "unauthenticated", evidence]);
    event("failing auth works without the saved home and removes its own CLI home", failedAuth,
      failedAuth.status === 0 && !existsSync(source("runtime/failing-auth-home")));
  } finally {
    renameSync(savedHomeLink + ".held", savedHomeLink);
  }
  allow("RW listing uses the writable home after failing-auth mode ends", [rw, "ls", ...flags],
    () => /\btoken=unset state=saved config=yes\b.*\bhome=rw-home /.test(trace().at(-1) ?? ""));
}

function savedHomeRefusals() {
  const list = [rw, "ls", ...flags];
  renameSync(savedHomeLink, savedHomeLink + ".held");
  try {
    deny("missing saved home refuses before the CLI starts", list, "saved PikPak home unavailable");
    let foreignHome = "/";
    if (process.getuid!() === 0) {
      foreignHome = join(savedHome, "foreign");
      mkdirSync(foreignHome, { mode: 0o700 });
      chownSync(foreignHome, 1, process.getgid!());
    }
    symlinkSync(foreignHome, savedHomeLink);
    deny("saved home owned by another user refuses before the CLI starts", list, "saved PikPak home must be owned by the operator");
    rmSync(savedHomeLink);
    const fixtureLogin = local("fixture-pikpak");
    mkdirSync(fixtureLogin, { mode: 0o700 });
    writeFileSync(join(fixtureLogin, ".credentials.json"), dummyLogin, { mode: 0o600 });
    symlinkSync(fixtureLogin, savedHomeLink);
    try {
      deny("saved home inside the consumer fixture refuses before the CLI starts", list, "saved PikPak home must be separate from the fixture directory");
    } finally {
      rmSync(fixtureLogin, { recursive: true });
    }
  } finally {
    rmSync(savedHomeLink, { force: true });
    renameSync(savedHomeLink + ".held", savedHomeLink);
  }
  chmodSync(savedHome, 0o755);
  try {
    deny("insecure saved home mode refuses before the CLI starts", list, "saved PikPak home must have mode 0700");
  } finally {
    chmodSync(savedHome, 0o700);
  }
  chmodSync(credentials, 0o644);
  try {
    deny("insecure credentials mode refuses before the CLI starts", list, ".credentials.json in the saved PikPak home must be a regular file owned by the operator with mode 0600");
  } finally {
    chmodSync(credentials, 0o600);
  }
  renameSync(credentials, credentials + ".held");
  try {
    deny("missing saved credentials refuse before the CLI starts", list, "saved PikPak home has neither .credentials.json nor .pat.json");
    symlinkSync(credentials + ".held", credentials);
    deny("a symlink in the credentials slot refuses before the CLI starts", list, ".credentials.json in the saved PikPak home must be a regular file");
    rmSync(credentials);
    writeFileSync(pat, dummyLogin, { mode: 0o600 });
    allow("a private PAT file alone is a saved CLI login", list);
    symlinkSync(credentials + ".held", credentials);
    deny("an unsafe credentials slot refuses even with a valid PAT", list, ".credentials.json in the saved PikPak home must be a regular file");
  } finally {
    rmSync(credentials, { force: true });
    rmSync(pat, { force: true });
    renameSync(credentials + ".held", credentials);
  }
}

function folderProof() {
  const repoKey = "disposable-a1b2c3";
  const mkdir = (name: string, parent?: string) => [rw, "mkdir", name, ...(parent ? ["-p", parent] : []), ...flags];
  const ls = (parent?: string, page?: string) => [rw, "ls", ...(parent ? [parent] : []), ...(page ? ["-t", page] : []), ...flags];
  const owns = (key: string, item: string, parent: string) => ({ stdout }: { stdout: string }) =>
    JSON.parse(stdout).files.some((row: Record<string, string>) => row.name === key && row.id === item && row.parent_id === parent);
  const create = (label: string, name: string, expectedID: string, parent?: string) => {
    const before = trace().length;
    const result = exec(mkdir(name, parent));
    const calls = trace().slice(before);
    event(label, { ...result, calls }, result.status === 0 &&
      JSON.parse(result.stdout).id === expectedID && JSON.parse(result.stdout).name === name &&
      calls[0]?.trimEnd().endsWith(`argv=mkdir ${name} -p ${parent ?? folder} -F json`) === true);
  };
  create("PikPak v0.6.0 mkdir receipt creates vstack in the presented root", "vstack", vstackFolder);
  allow("listing the presented root finds vstack on the next page", ls(undefined, "page-621"), owns("vstack", vstackFolder, folder));
  create("newly created folder is an owned mkdir parent", repoKey, repoFolder, vstackFolder);
  deny("mkdir verification does not grant its internal listing cursor", ls(vstackFolder, "vstack-page-621"), "unknown listing cursor");
  allow("owned folder issues its own pagination cursor", ls(vstackFolder),
    ({ stdout }) => JSON.parse(stdout).next_page_token === "vstack-page-621");
  allow("exact repo folder lookup follows a page in the owned parent", ls(vstackFolder, "vstack-page-621"),
    owns(repoKey, repoFolder, vstackFolder));
  deny("root cursor is refused in the nested folder", ls(vstackFolder, "page-621"), "unknown listing cursor");
  deny("nested cursor is refused at the presented root", ls(undefined, "vstack-page-621"), "unknown listing cursor");
  deny("nested cursor is refused in another owned parent", ls(repoFolder, "vstack-page-621"), "unknown listing cursor");
  deny("mkdir rejects a foreign parent", mkdir("stray", "unrelated_parent_id"), "folder ID not in run scope");
  deny("mkdir rejects a folder ID learned only from listings", mkdir("stray", "subfolder_621"), "folder ID not in run scope");
  deny("list rejects a folder ID learned only from listings", ls("subfolder_621"), "folder ID not in run scope");
  deny("mkdir rejects an explicit empty parent", [rw, "mkdir", "stray", "-p", "", ...flags], "folder ID not in run scope");
  deny("mkdir rejects another profile", [...mkdir("stray"), "--profile", "other"], "unsupported mkdir arguments");
  deny("mkdir rejects option-like names", mkdir("--help"), "invalid folder name");
  deny("mkdir rejects multi-segment names", mkdir("../stray"), "invalid folder name");
  for (const [name, reason, lists] of [
    ["malformed", "mkdir response is not a JSON object", false],
    ["missing-id", "mkdir response id is missing or invalid", false],
    ["wrong-name", "mkdir response name does not match the requested name", false],
    ["duplicate-id", "mkdir response id is already in scope", false],
    ["wrong-receipt-parent", "mkdir response parent_id does not match the expected parent", false],
    ["wrong-parent", "mkdir listing parent_id does not match the expected parent", true],
    ["non-folder", "mkdir listing kind is not folder", true],
    ["unlisted", "mkdir response id was not found in the expected parent", true],
    ["listing-error", "parent listing failed during mkdir", true],
  ] as const) {
    if (name === "listing-error") writeFileSync(source("mkdir-listing-error"), "");
    const before = trace().length;
    const result = exec(mkdir(name, vstackFolder));
    const calls = trace().slice(before);
    if (name === "listing-error") rmSync(source("mkdir-listing-error"));
    event(`mkdir refuses a ${name} receipt without provider data`, { ...result, calls },
      result.status === 1 && result.stdout === "" && result.stderr.trim() === `PikPak proof: ${reason}` &&
      (lists ? calls.length > 1 : calls.length === 1) &&
      calls.slice(1).every(line => line.includes(`argv=ls ${vstackFolder} `)));
    deny(`a ${name} receipt grants no ownership`, ls("unverified_folder_621"), "folder ID not in run scope");
  }
  allow("newly created repo folder lists as empty before upload", ls(repoFolder),
    ({ stdout }) => {
      const { files, next_page_token } = JSON.parse(stdout);
      return files.length === 0 && !next_page_token;
    });
  allow("upload accepts the receipt-owned repo folder", upload(fig, repoFolder),
    ({ stdout }) => JSON.parse(stdout).file_id === repoFile);
  allow("listing the repo folder finds the completed upload", ls(repoFolder), owns(name, repoFile, repoFolder));
  allow("exact-ID download accepts an upload in the repo folder", download(repoFile, local("repo.fig")),
    () => readFileSync(local("repo.fig"), "utf8") === bytes);
  allow("exact-ID download accepts a listed file in the repo folder", download("listed_repo_621", local("repo-listed.fig")),
    () => readFileSync(local("repo-listed.fig"), "utf8") === bytes);
}

function proof() {
  event("driver callback has run scope but no credential", { assigned_folder: process.env.PIKPAK_RUN_FOLDER_ID },
    process.env.PIKPAK_RUN_FOLDER_ID === folder && process.env.PIKPAK_RW === rw &&
    ["TOKEN", "PROFILE", "DIR", "PAT_PATH", "CREDENTIALS", "CREDENTIALS_PATH"].every((key) =>
      process.env[`PIKPAK_${key}`] === undefined));
  failingAuthProof();
  savedHomeRefusals();
  deny("RW launcher cannot move remote files", [rw, "mv", file, "-p", folder, ...flags], "subcommand not allowed");
  deny("RW launcher cannot remove even the owned folder", [rw, "rm", folder, ...flags], "subcommand not allowed");
  deny("RW launcher cannot rename remote files", [rw, "rename", file, "stray.fig", ...flags], "subcommand not allowed");
  deny("driver helper cannot be called without an owner request", [driver, "driver-cli"], "missing owner request");
  cleanupRefusals();
  deny("scope rejects unrelated folder for ls", [rw, "ls", "other_folder", ...flags], "folder ID not in run scope");
  deny("scope rejects unrelated upload parent", upload(fig, "other_folder"), "folder ID not in run scope");
  deny("scope rejects unrelated download ID", download("other_file", local("stray.fig")), "file ID not in run scope");
  deny("scope rejects unrelated get ID", [rw, "get", "other_file", ...flags], "file ID not in run scope");
  deny("scope rejects the run folder as a download ID", download(folder, local("stray.fig")), "file ID not in run scope");
  deny("scope rejects extra global/profile flag", [rw, "ls", folder, ...flags, "--profile", "other"], "unsupported ls arguments");
  deny("scope rejects unknown upload flag", [rw, "upload", fig, "-p", folder, "-n", name, "--checkpoint", ...flags], "unsupported upload arguments");
  deny("scope rejects download without -o", [rw, "download", "other_file"], "unsupported download arguments");
  deny("scope rejects unissued pagination cursor", [rw, "ls", folder, "-t", "foreign-page", ...flags], "unknown listing cursor");
  deny("scope rejects an arbitrary upload name", upload(fig, folder, "random.fig"), "upload name must be a SHA-256 .fig");
  deny("scope rejects recursive upload", upload(local("subdir.fig")), "upload needs an in-fixture regular .fig file");
  deny("scope rejects upload outside fixture", upload(join(evidence, "outside.fig")), "outside the fixture directory");
  deny("scope rejects upload via escaping symlink", upload(local("escape.fig")), "upload needs an in-fixture regular .fig file");
  deny("scope rejects ../ even within fixture", upload(`${fixture}/subdir.fig/../Target.fig`), "invalid local path or traversal");
  deny("scope rejects an out-of-fixture hard link", upload(local("hardlink.fig")), "upload needs an in-fixture regular .fig file");
  allow("launcher uploads through an in-fixture symlink and registers the file ID", upload(local("inside.fig")),
    ({ stdout }) => JSON.parse(stdout).file_id === file);
  allow("RW exact-ID download immediately follows upload", download(file, local("rw-download.fig")), () => readFileSync(local("rw-download.fig"), "utf8") === bytes);
  writeFileSync(source("malformed-listing"), "");
  try {
    const result = exec([rw, "ls", folder, ...flags]);
    event("malformed provider listing is refused before exposing any rows", result,
      result.status === 1 && result.stdout === "" && result.stderr.includes("unexpected listing response"));
    deny("unverified listing registers no file ID", download("unverified_621", local("unverified.fig")), "file ID not in run scope");
    deny("unverified listing registers no cursor", [rw, "ls", folder, "-t", "unverified-page", ...flags], "unknown listing cursor");
  } finally {
    rmSync(source("malformed-listing"));
  }
  allow("RW launcher reads metadata for the registered file", [rw, "get", file, ...flags],
    ({ stdout }) => JSON.parse(stdout).id === file);
  allow("presented root maps to the driver folder, not the real root", [rw, "ls", ...flags],
    ({ stdout }) => JSON.parse(stdout).next_page_token === "page-621" && !stdout.includes("unrelated_parent") &&
      trace().at(-1)?.trimEnd().endsWith(`argv=ls ${folder} -F json`) === true);
  allow("presented root follows its cursor", [rw, "ls", "-t", "page-621", ...flags],
    ({ stdout }) => JSON.parse(stdout).files.some((row: { id: string }) => row.id === "listed_621") &&
      trace().at(-1)?.trimEnd().endsWith(`argv=ls ${folder} -t page-621 -F json`) === true);
  deny("presented root refuses cursors from driver parent reads", [rw, "ls", "-t", "root-page-621", ...flags], "unknown listing cursor");
  allow("RW scoped ls returns the cursor", [rw, "ls", folder, ...flags], ({ stdout }) => JSON.parse(stdout).next_page_token === "page-621");
  allow("RW listed page accepts only returned cursor", [rw, "ls", folder, "-t", "page-621", ...flags]);
  allow("RW in-folder listed ID becomes downloadable", download("listed_621", local("listed.fig")));
  deny("foreign ID from listing cannot be downloaded", download("foreign_621", local("foreign.fig")), "file ID not in run scope");
  deny("subfolder ID from listing cannot be downloaded", download("subfolder_621", local("subfolder.fig")), "file ID not in run scope");
  deny("scope rejects extra IDs in download", [rw, "download", file, "other_file", "-o", local("two.fig")], "unsupported download arguments");
  deny("scope rejects output outside fixture", download(file, join(evidence, "output.fig")), "outside the fixture directory");
  deny("scope rejects output through escaping symlink directory", download(file, `${fixture}/escape-dir/escaped.fig`), "outside the fixture directory");
  deny("scope rejects existing output symlink", download(file, local("escape.fig")), "output or partial already exists");
  deny("scope rejects existing .part symlink", download(file, local("occupied.fig")), "output or partial already exists");
  deny("scope rejects download traversal", download(file, `${fixture}/subdir.fig/../not-present.fig`), "invalid local path or traversal");
  allow("RW can plant mismatched bytes under a different digest", upload(decoy, folder, revisionName));
  allow("RW verifies exact planted ID bytes", download(planted, local("planted-check.fig")), () => readFileSync(local("planted-check.fig"), "utf8") === "decoy bytes\n");
  folderProof();
  deny("download-only scope rejects an unknown file ID", [driver, "download-only", "foreign_621"], "in-scope file ID");
  const sealed = exec([driver, "download-only", file]);
  event("driver binds the launcher to exactly one file ID", sealed,
    sealed.status === 0 && JSON.parse(sealed.stdout).download_only === file);
  const initial = JSON.parse(sealed.stdout).initial_home;
  event("download-only receipt records a separate empty CLI home", { initial },
    initial?.name === "download-home" && Array.isArray(initial.entries) && initial.entries.length === 0);
  deny("download-only scope cannot change IDs", [driver, "download-only", planted], "already download-only");
  deny("sealed launcher refuses listing", [rw, "ls", folder, ...flags], "only the bound file");
  deny("sealed launcher refuses presented-root listing", [rw, "ls", ...flags], "only the bound file");
  deny("sealed launcher refuses presented-root mkdir", [rw, "mkdir", "stray", ...flags], "only the bound file");
  deny("sealed launcher refuses nested mkdir", [rw, "mkdir", "stray", "-p", vstackFolder, ...flags], "only the bound file");
  deny("sealed launcher cannot enable failing-auth mode", [driver, "failing-auth", "--", "/usr/bin/true"], "already download-only");
  deny("sealed launcher refuses metadata lookups", [rw, "get", file, ...flags], "only the bound file");
  deny("sealed launcher refuses uploads", upload(fig), "only the bound file");
  deny("sealed launcher refuses a different known ID", download(planted, local("wrong-id.fig")), "only the bound file");
  deny("sealed launcher refuses download outside fixtures", download(file, join(evidence, "outside-download.fig")), "outside the fixture directory");
  writeFileSync(source("download-unauthenticated"), "");
  try {
    const before = trace().length;
    const output = local("offline-unauthenticated.fig");
    const result = exec(download(file, output));
    const calls = trace().slice(before);
    event("sealed exact-ID download surfaces the provider's authentication error", { ...result, calls },
      result.status === 1 && result.stderr.includes("UNAUTHENTICATED") && calls.length === 1 &&
      /\btoken=unset state=saved config=yes\b.*\bentries=0\b.*\bhome=download-home\b/.test(calls[0]) &&
      !existsSync(output) && !existsSync(output + ".part"));
  } finally {
    rmSync(source("download-unauthenticated"));
  }
  allow("sealed launcher downloads the exact file with the saved login and fresh CLI home", download(file, local("offline.fig")),
    () => readFileSync(local("offline.fig"), "utf8") === bytes &&
      /\btoken=unset state=saved config=yes\b.*\bentries=0\b.*\bhome=download-home\b/.test(trace().at(-1) ?? ""));
}

function verifyRun(label: string, result: ReturnType<typeof exec>, status: number) {
  writeFileSync(join(evidence, `${label}.stdout`), result.stdout);
  writeFileSync(join(evidence, `${label}.stderr`), result.stderr);
  const cleanup = trace().slice(-5);
  const expected = ["ls -F json", "ls -t root-page-621 -F json", `rm ${folder} -F json`,
    "ls -F json", "ls -t root-page-621 -F json"];
  event(`driver ${label}: lifecycle ends with expected status`, { status: result.status, cleanup }, result.status === status &&
    cleanup.length === expected.length && cleanup.every((call, i) => call.trimEnd().endsWith(`argv=${expected[i]}`)) &&
    result.stdout.includes('"removed":"folder_621","absent_from_parent":true') &&
    result.stdout.includes("Move-to-trash request accepted for 1 items;") &&
    !result.stdout.includes("unrelated_parent_id") && !result.stdout.includes("unrelated_parent_name") &&
    !existsSync(source("runtime")) && !existsSync(source("folder-record")) && archive()[0]?.folder === folder);
}
function suite() {
  check(readdirSync(evidence).length === 0, "use an empty proof evidence directory");
  mkdirSync(installation, { mode: 0o700 });
  mkdirSync(source("private"), { mode: 0o700 });
  mkdirSync(fixture, { mode: 0o700 });
  for (const item of ["pikpak-rw", "driver", "scope.ts"]) copyFileSync(join(import.meta.dir, item), source(item));
  copyFileSync(join(import.meta.dir, "stub-pikpak"), source("private/pikpak-cli"));
  mkdirSync(savedHome, { mode: 0o700 });
  writeFileSync(credentials, dummyLogin, { mode: 0o600 });
  symlinkSync(savedHome, savedHomeLink);
  writeFileSync(fig, bytes);
  writeFileSync(decoy, "decoy bytes\n");
  writeFileSync(join(evidence, "outside.fig"), "not in fixture\n");
  symlinkSync(join(evidence, "outside.fig"), local("escape.fig"));
  symlinkSync(join(evidence, "outside.fig"), local("occupied.fig.part"));
  symlinkSync(evidence, local("escape-dir"));
  symlinkSync(fig, local("inside.fig"));
  linkSync(join(evidence, "outside.fig"), local("hardlink.fig"));
  mkdirSync(local("subdir.fig"));
  try {
    deny("missing state rejects RW even before checking saved login", [rw, "ls", folder, ...flags], "missing run state");
    const env = { ...process.env, PIKPAK_TOKEN: "inherited-credential", PIKPAK_PROFILE: "ambient-profile",
      PIKPAK_CREDENTIALS: "/not/allowed", PIKPAK_CREDENTIALS_PATH: "/not/allowed",
      PIKPAK_PAT_PATH: "/not/allowed", PIKPAK_DIR: "/not/allowed" };
    const result = exec([driver, "run", fixture, "--", ...cmd, "proof", evidence], env);
    writeFileSync(join(evidence, "full-run.stdout"), result.stdout);
    writeFileSync(join(evidence, "full-run.stderr"), result.stderr);
    verifyRun("success", result, 0);
    const homes = result.stdout.split("\n").filter((line) => line.startsWith('{"initial_home":')).map((line) => JSON.parse(line));
    event("driver starts one empty CLI home", { homes }, homes.length === 1 && homes[0].initial_home === "rw-home" &&
      homes[0].entries.length === 0);
    const archiveSuccess = join(evidence, "successful-run.state.jsonl");
    copyFileSync(source("last-state.jsonl"), archiveSuccess);
    const records = archive();
    event("state contains registered IDs and no foreign IDs", {},
      records.some((e) => e.value === file) && records.some((e) => e.value === planted) && records.some((e) => e.value === "listed_621") &&
      !records.some((e) => e.value === "foreign_621" || e.value === "subfolder_621"));
    const preflight = exec([driver, "run", "--preflight", fixture, "--", "/usr/bin/true"], env);
    writeFileSync(join(evidence, "preflight.stdout"), preflight.stdout);
    writeFileSync(join(evidence, "preflight.stderr"), preflight.stderr);
    event("driver preflight follows a root cursor without disclosing unrelated listings", { status: preflight.status },
      preflight.status === 0 && preflight.stdout.includes('"pagination_followed":true') &&
      preflight.stdout.includes('"absent_from_parent":true') && !preflight.stdout.includes("unrelated_parent_name"));
    verifyRun("callback-failure", exec([driver, "run", fixture, "--", "/bin/sh", "-c", "exit 23"], env), 23);
    verifyRun("callback-interrupted", exec([driver, "run", fixture, "--", "/bin/sh", "-c", 'kill -TERM "$PPID"; sleep 1'], env), 143);
    const calls = trace();
    event("every CLI call uses the expected PikPak state and isolated run home", { cli_calls: calls.length },
      calls.every((line) => line.includes("home=failing-auth-home ")
        ? line.startsWith("command=ls token=invalid state=isolated config=yes")
        : line.includes("token=unset state=saved config=yes")));
    event("ps argv contains neither an inherited nor generated token", {}, calls.every((line) => line.includes("ps_check=clean")));
    const driverCreates = calls.filter((line) => line.startsWith("command=mkdir ") && !line.includes(" -p "));
    event("CLI home is empty before the first command of every run", {}, driverCreates
      .every((line) => line.includes("entries=0")));
    event("only the driver created and removed run folders; no trash listing", {},
      driverCreates.length === 4 && calls.filter((line) => line.startsWith("command=rm ")).length === 4 &&
      !calls.some((line) => line.startsWith("command=trash ")));
    const archivePath = source("last-state.jsonl");
    rmSync(archivePath);
    mkdirSync(archivePath);
    try {
      const observed = exec([driver, "run", fixture, "--", "/usr/bin/true"], env);
      event("archive failure still removes the receipt-bound folder", observed,
        observed.status === 1 && observed.stderr.includes('"journal_archive":"failed"') &&
        observed.stdout.includes('"removed":"folder_621","absent_from_parent":true') &&
        !existsSync(source("runtime")) && !existsSync(source("folder-record")));
    } finally {
      rmSync(archivePath, { recursive: true });
    }
    writeFileSync(source("rm-mode"), "delayed\n");
    const beforeDelayed = trace().length;
    const delayed = exec([driver, "run", fixture, "--", "/usr/bin/true"], env);
    const delayedCalls = trace().slice(beforeDelayed);
    const cleanup = ["ls -F json", "ls -t root-page-621 -F json", `rm ${folder} -F json`,
      "ls -F json", "ls -t root-page-621 -F json", "ls -F json", "ls -t root-page-621 -F json"];
    event("driver verifies delayed removal without issuing a second rm", { ...delayed, calls: delayedCalls },
      delayed.status === 0 && delayed.stdout.includes('"removed":"folder_621","absent_from_parent":true') &&
      delayedCalls.length === cleanup.length + 2 &&
      cleanup.every((argv, i) => delayedCalls[i + 2].trimEnd().endsWith(`argv=${argv}`)));
    const waitsLog = source("poll-waits.jsonl");
    writeFileSync(source("poll-clock.ts"), `import { appendFileSync } from "node:fs";
if (process.argv[2] === "driver-cli") {
  let elapsed = 0;
  performance.now = () => elapsed;
  Bun.sleep = async (ms) => {
    elapsed += ms;
    appendFileSync(${JSON.stringify(waitsLog)}, JSON.stringify(ms) + "\\n");
  };
}
`);
    for (const [mode, diagnostic] of [["nonzero", "removal did not succeed"], ["still-listed", "still appears in its parent"],
      ["wrong-count", "did not accept exactly one item"]]) {
      writeFileSync(source("rm-mode"), mode + "\n");
      const before = trace().length;
      const useClock = mode === "still-listed";
      const observed = exec([driver, "run", fixture, "--", "/usr/bin/true"],
        useClock ? { ...env, BUN_OPTIONS: "--preload=./poll-clock.ts" } : env, useClock ? installation : undefined);
      const calls = trace().slice(before);
      const removes = calls.filter((call) => call.startsWith("command=rm "));
      const afterRemove = calls.slice(calls.indexOf(removes[0]) + 1);
      const waits: number[] = useClock && existsSync(waitsLog)
        ? readFileSync(waitsLog, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line)) : [];
      event(`driver leaves cleanup unverified: ${mode}`, { ...observed, afterRemove, waits },
        observed.status === 1 && observed.stderr.includes(diagnostic) &&
        observed.stderr.includes('"cleanup_unverified":"folder_621"') && !observed.stdout.includes('"removed":') &&
        removes.length === 1 && (useClock
          ? afterRemove.length === 2 * waits.length && waits.every((ms) => ms >= 2_000) &&
            waits.reduce((elapsed, ms) => elapsed + ms, 0) === 60_000
          : afterRemove.length === 0));
      rmSync(source("folder-record"), { force: true });
    }
    rmSync(source("rm-mode"));
    writeFileSync(source("preflight-error"), "");
    const preflightError = exec([driver, "run", "--preflight", fixture, "--", "/usr/bin/true"], env);
    event("failed root pagination does not disclose the provider's root inventory", preflightError,
      preflightError.status === 1 && preflightError.stderr.includes("preflight listing failed") &&
      preflightError.stdout.includes('"absent_from_parent":true') &&
      !`${preflightError.stdout}${preflightError.stderr}`.includes("unrelated_parent"));
    for (const filePath of [casesLog, cliLog, archiveSuccess, source("last-state.jsonl"), ...readdirSync(evidence)
      .filter((name) => name.endsWith(".stdout") || name.endsWith(".stderr")).map((name) => join(evidence, name))]) {
      const data = readFileSync(filePath, "utf8");
      check(!data.includes(dummyLogin) && !data.includes("inherited-credential"), "credential found in evidence");
    }
    event("evidence files contain neither the fake saved login nor the inherited token");
  } finally {
    rmSync(savedHomeLink, { force: true });
    rmSync(savedHome, { recursive: true });
  }
  console.log(`Launcher tests passed. Evidence: ${casesLog}`);
}

try {
  if (phase === "suite") suite();
  else if (phase === "proof") proof();
  else if (phase === "unauthenticated") unauthenticatedProof();
  else throw new Error("expected suite or proof");
} catch (e) {
  console.error(`Launcher test failed: ${(e as Error).message}`);
  process.exitCode = 1;
}
