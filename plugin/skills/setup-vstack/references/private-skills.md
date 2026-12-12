# Share Private project skills

Use this procedure only in Private mode, beside the Private MCP procedure. It lets omp discover every skill under `<common_dir>/vstack/skills/` in the main checkout, every existing worktree, and future worktrees, so a skill added there later needs no new link. Standard mode stays unchanged.

Run the helper from the repository checkout:

```sh
bun "$(realpath skill://setup-vstack/scripts/private-skills.ts)" plan
bun "$(realpath skill://setup-vstack/scripts/private-skills.ts)" apply
```

## Configure the checkouts

1. Run `plan` and show its `checkouts`, `user_settings`, `hook`, and `name_conflicts` in chat. The plan writes nothing. Its JSON holds paths and statuses, not setting values. A plan's `create` means apply would create the checkout's `.omp/config.yml`, and `add` means apply would append the `skills` block to it.
2. Run `apply`. It writes only what the plan's statuses allow, then prints the same report. Exit 0 means `complete`. Exit 1 prints an incomplete report. Exit 2 prints a refusal, such as repository metadata that is a link: `info`, `info/exclude`, `vstack`, or `vstack/skills` under the git common dir. A refusal writes nothing.
3. Report each checkout's status. `created` and `added` are this run's writes for `create` and `add`. `configured` was already in place. `unavailable` is a missing worktree directory that `git worktree list` still names. Each `conflict` carries a `detail` that names the file and the remedy. Setup left that file unchanged.
4. Report each `name_conflicts` entry: a local skill in `.omp/skills/`, `.claude/skills/`, or `.agents/skills/` that omp lists under a shared skill's name but that resolves elsewhere. omp takes a skill's name from its `SKILL.md` frontmatter `name`, else from its folder, so a local folder named `other` whose frontmatter says `name: late` collides with shared `late`. omp lists the shared copy as `late` and the local one as `native/late`. A Verify link to the shared copy is the same skill, not a conflict. The user renames one of them. Setup changes neither.
5. Run `project.ts state` again. Continue only when `private_skills.pending` is false. Report a conflict, an unknown or conflicting `user_settings`, an unsupported Git, or a hook `conflict` as incomplete setup.

## What apply changes

- In each checkout from `git worktree list`, the untracked `.omp/config.yml` gets `skills.customDirectories` with the absolute shared skill directory. A missing file is created. A YAML mapping without a `skills` key gets the `skills` block appended, and the helper checks that the result parses to the old settings plus that block. A file that already names the directory stays as it is.
- Repository-local `info/exclude` gets the single line `/.omp/config.yml`, appended without rewriting the lines already there. Unrelated exclusions, tracked ignore files, and global Git settings stay unchanged. The helper checks each checkout's effective exclusion before writing there.
- Git configuration gets the owned `hook.vstack-private-skills` post-checkout hook when the creator's Git supports configuration hooks, Git 2.54 or later. The Git check is the one Private MCP setup uses. Existing hooks, `core.hooksPath`, and `hook.vstack-private-mcp` stay unchanged.

The helper never writes to a tracked `.omp/config.yml`, a checkout that also has `.omp/config.yaml`, invalid YAML, a file whose `skills` settings lack the directory, or a checkout whose branch ignore rules re-include the file. It reports each one as a conflict. It also reports a conflict when the file or its `.omp` folder changes between inspection and write, and then leaves both as they are.

omp replaces a user-level `skills.customDirectories` list with the project list. If `omp config path` names a user configuration with another directory in that list, the helper writes nothing and reports `user_settings` as a conflict. It also writes nothing when `omp config path` fails.

## Future worktrees and later skills

The hook runs only in a new linked worktree of this repository. It configures that worktree's `.omp/config.yml` the same way. A conflict fails the hook visibly and leaves the new worktree and its file in place. The hook prints name conflicts as warnings. omp worktree commands that copy the main checkout's excluded files carry an already configured file. The hook accepts it only when the new branch's ignore rules still exclude it, and otherwise fails and leaves the file unchanged.

A skill added later under `<common_dir>/vstack/skills/` appears in the next omp session of every configured checkout. Edits to it reach every checkout through the one shared copy. Running sessions need a new session. A checkout created without the hook, or whose file was removed, needs this procedure again. Verify skills keep their per-checkout links, and omp lists a linked Verify skill once.

Git treats an ignored file as expendable. Checking out a branch that tracks `.omp/config.yml` replaces a checkout's local file without a warning, and the next `plan` reports that checkout as a tracked conflict.

## Moved helper or Bun

The hook registration names the absolute Bun and helper paths of the run that installed it. After vstack or Bun moves, `hook` reports a `conflict` whose detail names the registered command, and setup keeps that registration. Run `git config --show-scope --get-regexp '^hook\.vstack-private-skills\.'` and confirm that the registered command names this helper's earlier location or an earlier Bun that this repository no longer uses. Remove only that confirmed obsolete registration with `git config --local --remove-section hook.vstack-private-skills`, then run `apply` again. Leave any other definition under that name to the user who owns it.
