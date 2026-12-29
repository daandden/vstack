# vstack retires `.fig` Design baselines

In Flow `remove-openpencil-reader-check-596a29`, Stage 1 Q1, the user chose "Remove it now and compare again with the new design". vstack removes the `open-pencil` Utility and the Flow reader's whole-page comparison now. The change that ships the new Flow page design adds the comparison against its approved Doop Design baseline.

Until the user approves that Design baseline, the reader's theme and components define its design, as [ADR 20261127-vstack-designs-with-openpencil-and-the-reader-theme-holds-the-compact-design](20261127-vstack-designs-with-openpencil-and-the-reader-theme-holds-the-compact-design.md) says. Captures in both themes and checks of individual controls cannot prove whole-page visual fidelity.

## Existing specs

This amends [ADR 20261126-the-open-pencil-utility-hands-over-a-design-baseline-kept-in-pikpak](20261126-the-open-pencil-utility-hands-over-a-design-baseline-kept-in-pikpak.md) and [ADR 20261202-the-flow-page-opens-on-one-question-at-a-time](20261202-the-flow-page-opens-on-one-question-at-a-time.md). It ends the exception for existing `.fig` files in [ADR 20261210-local-doop-owns-authoring-not-design-baselines](20261210-local-doop-owns-authoring-not-design-baselines.md).

The agent applied the approval rule in the local Doop ADR to old specs. A spec that names a `.fig` file stays unchanged as history. Before anyone builds or verifies against that spec again, the user must approve a new Design baseline made with `doop`. Neither the old file nor a new export of it counts.

## Considered options

- Redraw the current page in Doop first. The only Doop canvas shows an unapproved new question layout. Redrawing the shipped reader would require a review of up to 34 screens, some of which the new design replaces.
- Keep the skill and comparison until the new design ships. The maintainer has removed the OpenPencil CLI, so the comparison can no longer run there.
