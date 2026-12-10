---
status: accepted
---

# Scratch cleanup offers open Flows whose project is gone

The user chose this while triaging [#729](https://github.com/daandden/vstack/issues/729) on 2026-12-10. Flow commands find their store through the repo key of the directory they run in. When a Flow's project repository is deleted or moved, no command can close the Flow, so cleanup kept it as an "Open Flow" forever. On the maintainer's machine, 17 open Flows were in that state, most of them from Verifier fixture repos. Cleanup now lists such a Flow with the reason "Project repository not found". It offers the Flow for deletion once its newest revision is older than the cleanup age, which is at least 15 days. The user's tick and the existing Delete confirmation remove it. The cleanup script rechecks the snapshot first, as it does for every row.

A project counts as gone when none of the Flow's recorded authoring checkouts still exists and resolves to the Flow's repo key. Each Flow write also records the project's git common dir, so later checks are exact. `_global` Flows are never offered this way, because any command run outside a repo can close them. A Flow with no recorded checkout is withheld with its own reason.

This amends [ADR 0044](0044-structured-flow-data-drives-server-rendered-pages.md), which protects every open Flow from cleanup. That protection keeps unfinished work available to resume, but no command can resume a Flow whose project is gone.

## Considered options

- Close first, delete later: a Close action in the popup, then the normal 15-day closed-Flow retention. This adds a second confirmation flow, which [ADR 20261116-scratch-cleanup-moves-to-a-tern-popup](20261116-scratch-cleanup-moves-to-a-tern-popup.md) rejected for the same delete. Cleanup would also have to retire Stages without the skill that owns them.
- Report only: a separate kept reason with no way to retire the Flow. The kept count would still grow with every orphan.

## Consequences

- If a repo is moved or sits on an unmounted drive, its open Flows are offered after 15 idle days. The user's tick is the only guard.
- Deleting removes an open Flow without a close record.
