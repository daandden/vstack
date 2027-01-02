---
name: vstack-worktree
description: Open and remove detached vstack checkouts through ovnfs.
disable-model-invocation: true
---

# vstack-worktree

Open vstack-managed detached views through `scripts/worktree.ts`. Open uses omp's configured `ovnfs.path`, or PATH when unset. An unavailable executable or failed `ovnfs new` stops the caller with a diagnostic and `/skill:setup-vstack` as the remedy.

omp owns isolated subagent checkouts and PR checkouts created by its GitHub tool. For the user's own session, use `/wt`. Only the user can start `/skill:vstack-clean` in Tern. It deletes proven safe checkouts at once and offers the rest for review when eligible.

## Open a checkout

Choose a purpose slug and a new absolute record path in the caller's marked Scratch session folder, outside the checkout. A prototype that must survive sessions keeps the record with its artifacts instead. Run this from the source repo:

```sh
bun "$(realpath skill://vstack-worktree/scripts/worktree.ts)" open --repo <source-repo> --purpose <slug> --commit <commit> --record <record.json>
```

`--commit` opens an independent ovnfs checkout, then sets and validates its detached revision through Git. This works when the source is another ovnfs checkout. The new checkout carries ignored inputs from the source you pass. Names are lowercase and at most 64 characters, including a unique suffix. An existing record is refused.

For independent verification, add `--inputs <absolute inputs.json>`. The file contains a JSON array of required relative untracked runtime paths, or `[]` to carry none. Open removes all other carried untracked files, including ignored caches. It preserves the committed tree and the declared inputs without changing the source. Declare a directory or symlink itself, not a path beneath a symlink. Overlap with committed source, a missing input, or an undeclared nested repository refuses preparation. Omit `--inputs` to keep the carried files. The Verifier still runs ship's `prepare-verifier.ts clean-head` before any app check.

Each command prints one JSON record and saves it at `--record`. Use its `path`, not a computed path. The record includes:

- `name`, `path`, and `created` identify the checkout. `repo` names its source and `purpose` describes its use.
- `ovnfsExecutable` is the absolute path of the ovnfs executable used at open.
- `inputs` records the declaration when supplied.
- `removed` is false after open and true after successful removal.

A failed command exits 2 and prints one JSON object with `error`. If open fails after creation, it removes the checkout only after the same identity check as `remove`. Its `cleanup.checkout` object reports the checkout and the outcome. Keep any cleanup failure with the record. Keep a successful open's record until removal succeeds.

## Remove a checkout

Run this on every completion and early stop, except a prototype deliberately retained until its verdict:

```sh
bun "$(realpath skill://vstack-worktree/scripts/worktree.ts)" remove --record <record.json>
```

Remove uses the saved `ovnfsExecutable` to list checkouts and requires the recorded `name`, `path`, and `created` to match before it runs `ovnfs rm`. Remove does not start omp or look on PATH. After a successful `rm`, it lists again through the saved executable. It marks the record removed only if both the saved name and path are absent. If identity or absence cannot be confirmed, keep the record and save the error beside it. Do not repeat removal.

Legacy records without `created` can still be used to resume a checkout. If pre-cutover evidence proves the record's `name`, `path`, and `created`, add that captured `created` and the absolute path of the ovnfs executable that manages the view as `ovnfsExecutable`. Keep the evidence with the record. A current listing cannot supply the missing creation time. Keep an unverifiable checkout and its record, and save the refusal beside it.

Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) to a recovery choice. Preserve explicit consent for any action that would lose work or change ownership, and reuse an applicable explicit pick.

If ovnfs refuses because the checkout has unsaved commits, keep the checkout and its record, and save the refusal beside it. If the commits are the run's own work that has not landed, save them under the calling skill's rules and say where that work is. A Verifier's head checkout holds no such work, so its refusal stays in the Verifier's record only. Before running `ovnfs rm --force`, `ovnfs land`, or `ovnfs apply`, require an explicit user pick for that exact action and checkout. If no such pick is recorded, present only applicable actions and their consequences. Use `ask` under skill://flow-page's "Every ask in a Flow" when enrolled, or plain `ask` in chat. A subagent returns the question to its caller.
