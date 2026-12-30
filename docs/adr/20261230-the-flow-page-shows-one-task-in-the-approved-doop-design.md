# The Flow page shows one task in the approved Doop design

The user approved version 21 of the drawing on 2026-12-30 and agreed to its captured files in the `flow-page-doop-draft-c5e436` grill, Stage 5 Q3 and Q4. This amends [ADR 20261202-the-flow-page-opens-on-one-question-at-a-time](20261202-the-flow-page-opens-on-one-question-at-a-time.md) and supersedes [ADR 20261202-the-local-flow-host-serves-an-all-tasks-page](20261202-the-local-flow-host-serves-an-all-tasks-page.md). These are accepted design decisions, not a claim that the implementation is complete.

The page covers the current Flow only. The All tasks page, its route, its capability, and the count of other Flows go away. The user wrote: "please only concentrate on the task in the current session". In Tern, the page already follows the selected session.

Every view starts with two lines, the Goal and a status line. The status line says what the user must do, or that nothing waits on him. The open question comes next, with its explanation, figures, and options in one block. Older answers are rows below it. The Path line, Next, the waiting time, the folds under a question, the Enlarge button, and table sorting and filters leave the page.

The design is this change's Design baseline: 63 `doop-html` files for 72 screens. The spec, [#753](https://github.com/daandden/vstack/issues/753), lists each file's SHA-256. Verify compares the shipped reader with those files.

## Considered options

- **Keep the All tasks page at its own address** (Q3, option B). No screen would link to it, and it would still need a design, a build, and checks.

## Consequences

- No page lists the Flows that wait on the user.
- A later change to the look needs new files and the user's agreement.
