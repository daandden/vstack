import type { Subprocess } from "bun";
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeExecutable } from "./executable.ts";

type Place = {
  /** Holds the source repo. */
  dir: string;
  /** The checkout base. */
  base: string;
  /** A folder at the front of PATH. */
  bin: string;
  /** Runs ovnfs against the fixture's own daemon or its stand-in. */
  ovnfs: string;
  /** Opens an ovnfs checkout and returns its path. */
  open: (source: string, name: string) => string;
};

/**
 * One checkout per case that cleanup has to tell apart, in linked worktrees, a task sandbox, and ovnfs checkouts.
 * `git` and `ovnfs` on the fixture's PATH make two changes during the removals: the first `git worktree remove` writes
 * into `late-edit`, and the first `ovnfs rm` brings the removed folder of `came-back` back. While
 * the `hold` file exists, a scan stops at the first checkout whose contents it inspects.
 */
export function cleanupCheckouts({ dir, base, bin, ovnfs, open }: Place) {
  const repo = join(dir, "shop");
  const real = Bun.which("git")!;
  function git(cwd: string, ...args: string[]) {
    const done = Bun.spawnSync([real, "-c", "user.name=v", "-c", "user.email=v@v", "-c", "maintenance.auto=false", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
    if (done.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${done.stderr}`);
  }
  mkdirSync(base, { recursive: true });
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "README.md"), "shop\n");
  writeFileSync(join(repo, ".gitignore"), "node_modules/\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "init");
  // The default branch of the remote has one file that the source repo does not have yet.
  const origin = join(dir, "shop.git");
  git(dir, "clone", "-q", "--bare", repo, origin);
  const push = (name: string) => {
    const from = join(dir, "colleague");
    if (!existsSync(from)) git(dir, "clone", "-q", origin, from);
    writeFileSync(join(from, name), `${name}\n`);
    git(from, "add", ".");
    git(from, "commit", "-q", "-m", name);
    git(from, "push", "-q", "origin", "main");
  };
  push("landed.txt");
  git(repo, "remote", "add", "origin", origin);
  const tools = join(dir, "tools");
  git(dir, "clone", "-q", repo, tools);
  git(tools, "remote", "remove", "origin");
  const worktree = (name: string) => {
    git(repo, "worktree", "add", "-q", "-b", `feat/${name}`, join(base, name));
    return join(base, name);
  };
  const commit = (path: string, branch: string) => {
    git(path, "checkout", "-q", "-b", branch);
    git(path, "commit", "-q", "--allow-empty", "-m", branch);
  };

  const safe = { worktree: worktree("review-fix"), ovnfs: open(repo, "omp-land-queue-aaaaaa") };
  const cameBack = worktree("came-back");
  const lateEdit = open(repo, "omp-late-edit-bbbbbb");

  const leftover = [worktree("half-done"), worktree("only-notes")] as const;
  writeFileSync(join(leftover[0], "README.md"), "changed\n");
  writeFileSync(join(leftover[0], "new.txt"), "draft\n");
  for (const name of ["a.txt", "b.txt"]) writeFileSync(join(leftover[1], name), "notes\n");
  // Its file is on the remote's default branch, which only the comparison with the repo shows.
  const landed = worktree("landed-draft");
  writeFileSync(join(landed, "landed.txt"), "landed.txt\n");

  const unique = [open(repo, "omp-impl-516-cccccc"), open(repo, "omp-tame-alpaca-dddddd"), worktree("no-branch")] as const;
  for (const branch of ["feat/diagram-drawer", "feat/shared-state", "feat/zoom"]) commit(unique[0], branch);
  commit(unique[1], "fix/stream-retry");
  git(unique[2], "checkout", "-q", "--detach");
  git(unique[2], "commit", "-q", "--allow-empty", "-m", "only here");

  // An ovnfs checkout that is based on a worktree protects it, and its own name keeps it out of cleanup.
  const source = worktree("base-of-review");
  const named = open(source, "review-copy");

  const inUse = { task: join(base, "build-api"), shell: worktree("landing-page"), process: worktree("dev-server") };
  const users: Subprocess[] = [
    Bun.spawn(["sh", "-c", "read line"], { cwd: inUse.shell, stdin: "pipe", stdout: "ignore", stderr: "ignore" }),
    Bun.spawn(["sleep", "3600"], { cwd: inUse.process, stdin: "ignore", stdout: "ignore", stderr: "ignore" }),
  ];
  mkdirSync(inUse.task);
  writeFileSync(join(inUse.task, ".omp-isolation-owner.json"), JSON.stringify({ pid: users[1]!.pid, id: "BuildApi" }));
  git(dir, "clone", "-q", "--shared", repo, join(inUse.task, "m"));

  const ended = Bun.spawnSync(["true"]).pid;
  const records = [1, 2, 3].map(n => {
    const entry = join(base, `t0123abcd${n}`);
    mkdirSync(entry);
    writeFileSync(join(entry, ".omp-isolation-owner.json"), JSON.stringify({ pid: ended, id: `Gone${n}` }));
    writeFileSync(join(entry, ".omp-ovnfs-checkout.json"), JSON.stringify({ command: "ovnfs", checkout: `omp-gone-${n}11111` }));
    return entry;
  });

  const hold = join(bin, "hold-checkouts");
  writeExecutable(join(bin, "git"), "sh", `case " $* " in
*" symbolic-ref "*) while [ -e '${hold}' ]; do sleep 0.05; done;;
*" worktree remove "*) [ ! -d '${lateEdit}' ] || echo edit > '${lateEdit}/late.txt';;
esac
exec '${real}' "$@"`);
  writeExecutable(join(bin, "ovnfs"), "sh", `case " $* " in *" rm "*) mkdir -p '${cameBack}';; esac
${ovnfs} "$@"`);

  return {
    hold, repo, tools, origin, push, landed, safe, cameBack, lateEdit, leftover, unique, source, named, inUse, records,
    /** Every checkout that cleanup must leave alone. */
    protected: [...leftover, ...unique, source, named, ...Object.values(inUse), ...records].map(path => realpathSync(path)),
    /** One more leftover checkout with `files` new files. */
    addLeftover(name: string, { source = repo, files = 1 } = {}) {
      git(source, "worktree", "add", "-q", "-b", `feat/${name}`, join(base, name));
      for (let n = 1; n <= files; n++) writeFileSync(join(base, name, `draft-${n}.txt`), "draft\n");
      return join(base, name);
    },
    /** A task copy of the repo that an interrupted deletion left without its Git data, with `files` added. Returns its mount. */
    addPartlyDeleted(name: string, files: Record<string, string> = {}) {
      const entry = join(base, name), mount = join(entry, "m");
      mkdirSync(entry);
      writeFileSync(join(entry, ".omp-isolation-owner.json"), JSON.stringify({ pid: ended, id: name }));
      git(dir, "clone", "-q", "--shared", repo, mount);
      rmSync(join(mount, ".git"), { recursive: true });
      for (const [rel, text] of Object.entries(files)) {
        mkdirSync(dirname(join(mount, rel)), { recursive: true });
        writeFileSync(join(mount, rel), text);
      }
      return realpathSync(mount);
    },
    missing: (paths: string[]) => paths.filter(path => !existsSync(path)),
    async stop() {
      for (const user of users) user.kill();
      await Promise.all(users.map(user => user.exited));
    },
  };
}
