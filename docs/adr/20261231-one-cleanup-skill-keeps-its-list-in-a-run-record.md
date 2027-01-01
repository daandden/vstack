---
status: accepted
---

# One cleanup skill keeps its list in a run record that the agent and a Tern window share

The user chose this in the `one-cleanup-skill-tern-05ba68` grill on 2026-12-31. vstack had two cleanup tools. clean-wt removed unused checkouts through an agent and a Flow page. `/vstack-clean` deleted old Scratch and Flows from a Tern popup without a model.

One user-invoked skill, `vstack-clean`, now replaces both. A Cleanup run scans checkouts and old files, deletes the proven safe checkouts at once, and lets at most 5 investigators look at the leftover ones. The user ticks and deletes both kinds in the Cleanup window, a Tern pane that opens beside omp. A checkout starts ticked when its investigator says to remove it. Everything else starts unticked. Nothing ticked goes before the user confirms, and the confirm step says which rows the agents suggested.

One script module owns the run and its SQLite record. The skill, the investigators, and the window work only through that module. The checkout cleaner and the old-file cleaner stay separate behind it and keep every guard and the recheck right before each deletion. The run needs its omp session until the last deletion, because the lease checks use that session as their witness. When the session ends, the list closes.

This amends these decisions:

- [ADR 20261116-scratch-cleanup-moves-to-a-tern-popup](20261116-scratch-cleanup-moves-to-a-tern-popup.md): the Command goes, and the popup becomes a pane that stays open when focus leaves it. The 15-day default, the typed age, and the rejected palette command and age presets stay.
- [ADR 0004](0004-fan-out-always-uses-subagents.md): cleanup caps its investigators at 5 per run and gives one investigator several checkouts.
- [ADR 0008](0008-house-style-touches-adopt-items-only-through-required-rows.md): the cleanup exception to the asking rule goes, because cleanup no longer asks through `ask`.
- Issue [#534](https://github.com/daandden/vstack/issues/534), where the user kept the Flow page for checkouts, turned down a popup, and wanted nothing preselected.

## Considered options

- The agent keeps the list and deletes after the window sends the ticks. A confirmed delete would wait for a model turn, Tern drops a prompt sent to omp when another prompt is already pending, and the model would copy fingerprints between steps.
- The Tern window keeps the list. Investigators run in other processes and could not write to it, and a plugin reload would drop work in progress.
- One scanner for both kinds. Checkouts and Scratch share lease evidence but no proof rules, so a merge would put working guards at risk.
- Investigators only on request, or none. The user wants a recommendation on every leftover checkout.
- Keeping `/vstack-clean` as a quick start for old files. The user chose one way to start.
- The window in its own tab, or as a popup. The user wants to see omp and the list together.

## Consequences

- Deleting only old files now costs a model turn and a checkout scan, which took 2 minutes and 13 seconds for 226 checkouts on 2026-12-31.
- Checkout cleanup works only in Tern with the plugin linked.
- Cleanup writes no Flow page. The run record holds the last outcome until the next run replaces it.
- The record keeps the user's ticks, so a row that the user unticked stays unticked when the window opens again. Changed evidence makes a new row, so an old tick never covers it.
- A closed list opens again, with its ticks, when its omp session is resumed. The user decided this on 2027-01-01. A restart of Tern ends and resumes omp, and the list has to survive it.
- The run record sits outside `~/.vstack/tmp/`, so cleanup never offers its own record.
