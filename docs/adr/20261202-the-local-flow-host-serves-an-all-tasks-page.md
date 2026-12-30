# The Local Flow host serves an All tasks page across Flows

> Superseded by [ADR 20261230-the-flow-page-shows-one-task-in-the-approved-doop-design](20261230-the-flow-page-shows-one-task-in-the-approved-doop-design.md). The page and its route go away.

The user chose this in the `flow-page-ui-rewrite-8e03a6` grill on 2026-11-30, in Grill with docs Q5. These are accepted design decisions, not a claim that the implementation is complete.

Each Flow had its own page, and none listed them together. With several agents running, the user had no single place to see what waits on him. Now the Local Flow host serves the All tasks page, the first crumb of every Flow page's breadcrumb. It groups Flows into Needs you, Agents working, Stalled, and Quiet, one row per Flow. Needs you orders Flows by their oldest waiting question or blocker. Each row shows that item in full as a link, with a count when more wait in the same Flow; the others are one step away inside the Flow. The page only reads what each Flow records and what the host observes. It writes nothing. This adds a host route and a read capability that spans Flows, where every capability was scoped to one Flow.

## Considered Options

- **Not in this work** (Q5, option B). Each Flow keeps its own page with the new Catch-up, and the user still opens each Flow to find what waits.
