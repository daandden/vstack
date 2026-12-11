---
status: accepted
---

# Scratch cleanup treats a settled Flow as closed

The maintainer chose this while triaging #728 on 2026-12-10. A Flow's retention started only at an explicit `flow-page close`, and only research closed the Flow it created. On 2026-12-10 the Flow databases held 84 open Flows whose Stages were all finished. The `/vstack-clean` popup never offered any of them.

Scratch cleanup now treats a Settled Flow as closed. An open Flow is settled when it has at least one Stage, every Stage is finished, no blocker is open, no task is pending or active, and its End state is none, reached, or unset. Its retention counts from its latest Stage finish under the closed-Flow rule. A Flow with a finished Stage that has no finish time stays protected. Cleanup never invents or backdates the time. Settled state comes from the Flow's current Stages and progress, so a new Stage makes the Flow unsettled until that Stage finishes. Explicit close and reopen are unchanged, and an explicitly closed Flow counts from its close time. Rows still start unticked, and each deletion still needs the user's confirmation.

This amends [ADR 0044](0044-structured-flow-data-drives-server-rendered-pages.md)'s protection of every open Flow and flow-page's rule that Scratch cleanup never deletes an open Flow. [ADR 20261210-cleanup-offers-open-flows-whose-project-is-gone](20261210-cleanup-offers-open-flows-whose-project-is-gone.md) amends the same protection for open Flows whose project repository is gone. A Settled Flow counts from its latest Stage finish whether or not its project exists, and the gone-project rule covers the open Flows that are not settled. #728 tracks the implementation.

## Considered options

- Each producer skill closes the Flow it finishes, extending research's rule from #322. Rejected: the 50 multi-Stage Flows ended on 22 different skills, so every producer would have to know whether it ran the last Stage. A grill cannot know whether to-spec follows weeks later. The rule would also not reach the Flows already open.
- Both rules together. Rejected: two owners would decide the same lifecycle, and the producer rule adds nothing once cleanup starts the clock at the same moment.

## Consequences

- A paused chain, such as a finished grill that waits weeks for to-spec, is offered 15 days after its last Stage finishes. Its page is lost if the user ticks it.
- The first cleanup after the change offers the settled Flows that are already older than 15 days. That was 48 on 2026-12-10.
