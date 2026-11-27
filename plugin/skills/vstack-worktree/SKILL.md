---
name: vstack-worktree
description: Open and remove detached vstack checkouts through ovnfs.
disable-model-invocation: true
---

# vstack-worktree

Open vstack-managed detached views through `scripts/worktree.ts`. The script uses omp's configured `ovnfs.path`, or PATH when unset. An unavailable executable or failed `ovnfs new` stops the caller with a diagnostic and `/skill:setup-vstack` as the remedy.

omp owns isolated subagent checkouts and PR checkouts created by its GitHub tool. For the user's own session, use `/wt`. To inventory leftovers, use `/skill:clean-wt`.

## Open a checkout

Choose a purpose slug and a new absolute record path in the caller's marked Scratch session folder, outside the checkout. A prototype that must survive sessions keeps the record with its artifacts instead. Run this from the source repo:

```sh
bun "$(realpath skill://vstack-worktree/scripts/worktree.ts)" open --repo <source-repo> --purpose <slug> --commit <commit> --record <record.json>
```

`--commit` opens an independent ovnfs checkout, then sets and validates its detached revision through Git. This works when the source is another ovnfs checkout. The new checkout carries ignored inputs from the source you pass. Names are lowercase and at most 64 characters, including a unique suffix. An existing record is refused.

For independent verification, add `--inputs <absolute inputs.json>`. The file contains a JSON array of required relative untracked runtime paths, or `[]` to carry none. Open removes all other carried untracked files, including ignored caches. It preserves the committed tree and the declared inputs without changing the source. Declare a directory or symlink itself, not a path beneath a symlink. Overlap with committed source, a missing input, or an undeclared nested repository refuses preparation. Omit `--inputs` to keep the carried files. The Verifier still runs ship's `prepare-verifier.ts clean-head` before any app check.

Each command prints one JSON record and saves it at `--record`. Use its `path`, not a computed path. The record includes:

- `repo`, `purpose`, `name`, and `path` identify the checkout and its source.
- `inputs` records the declaration when supplied.
- `removed` is false after open and true after successful removal.

A failed command exits 2 and prints one JSON object with `error`. If open fails after creation, it attempts to remove the checkout. Its `cleanup.checkout` object reports the checkout and the outcome. Keep and report any cleanup failure. Keep a successful open's record until removal succeeds.

## Remove a checkout

Run this on every completion and early stop, except a prototype deliberately retained until its verdict:

```sh
bun "$(realpath skill://vstack-worktree/scripts/worktree.ts)" remove --record <record.json>
```

The script uses `ovnfs rm`. If removal fails, keep the record and report the error. Opening a checkout starts no session-bound process, so its path and record remain usable across sessions until removal.

Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) to a recovery choice. Preserve explicit consent for any action that would lose work or change ownership, and reuse an applicable explicit pick.

If ovnfs refuses because the checkout has unsaved commits, keep the checkout and its record. Report the refusal and save the commits under the calling skill's rules. Before running `ovnfs rm --force`, `ovnfs land`, or `ovnfs apply`, require an explicit user pick for that exact action and checkout. If no such pick is recorded, present only applicable actions and their consequences. Use `ask` under skill://flow-page's "Every ask in a Flow" when enrolled, or plain `ask` in chat. A subagent returns the question to its caller.
