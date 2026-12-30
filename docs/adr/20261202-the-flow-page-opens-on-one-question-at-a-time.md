# The Flow page opens on one question at a time

> Amended by [ADR 20261230-the-flow-page-shows-one-task-in-the-approved-doop-design](20261230-the-flow-page-shows-one-task-in-the-approved-doop-design.md). Two lines replace the Catch-up of Goal, Now, and Next. The explanation is never folded, and the All tasks crumb goes.

> Amended by [ADR 20261229-vstack-retires-fig-design-baselines](20261229-vstack-retires-fig-design-baselines.md). The `.fig` file cited below is history. The reader's theme and components define its design until the user approves a Doop Design baseline.

The user chose this in the `flow-page-ui-rewrite-8e03a6` grill between 2026-11-30 and 2026-12-02, in Grill with docs Q2, Q7, and Q12, after four judges scored the drawn design over five rounds. It amends [ADR 20261123-the-flow-page-leads-with-the-open-decision](20261123-the-flow-page-leads-with-the-open-decision.md), [ADR 0071](0071-a-map-panel-on-m-shows-the-path-stages-and-wayfinder-map.md), [ADR 0063](0063-the-flow-page-shows-the-matt-flow-path-and-replies-name-no-next-skill.md), and [ADR 0057](0057-figure-captions-are-short-titles-with-source-behind-a-disclosure.md). These are accepted design decisions, not a claim that the implementation is complete.

The user reads the Flow page in a pane about 880 px wide beside a terminal and switches between several Flows. The page opened on the whole Focused Stage, so the open question sat among finished entries, and one real question put 141 words before its choices. Now the Overview, every Stage view, and an opened All tasks row start with the Catch-up: Goal, Now, Next, and on the Overview the Matt flow path. The page builds it from what the Flow records, and agents write no separate recap. Now says what is settled in words. Next says who acts next, and it is a link only when its target is out of view. A Stage view then shows one row for everything earlier in the Stage, one card for the open entry, and one row for everything later. The open entry is the question that waits on the user, or else the latest Result.

Every list uses one row, 28 px high: a chevron that unfolds in place, the title two characters in, and the state at the right edge as a dot and words from one palette. A row may add one line under its title. A link that leaves the view has no chevron and ends in an arrow. The bar holds the breadcrumb All tasks / Flow / view, a pill that counts what waits on the user in this Flow, or in other Flows when nothing waits here, and three menus: the Stages menu on `m`, the Contents menu on `g`, and the Reader menu for theme and keys.

The Overview lists Needs you, what changed since the last visit, Status as one Progress fold, the ticket map when one is recorded, and Decided. A blocker that waits on the user is a Needs you row, unless an open question already asks about it. A figure shows its caption in small text under the media, with Enlarge beside it. The enlarged figure holds the description and the `Source` disclosure.

The look is this change's Design baseline: PikPak file `VP7pXWuiLQ4stlvw3Gox2c0Wo2`, SHA-256 `d2f6746abd8ce1a4b312ac41033f0a0fc24183bd075370871098584a7c29d9a1`, 38 frames on pages 1, 2, 3, 5, and 6.

## Considered Options

- **Every open question in full on the Overview, with Stage pages as history** (Q2, option B). Each open question shows twice, and the Overview grows with every question that waits.
- **A Contents outline beside the text, or a left rail with the Stages.** Both need about 1200 px. The user's pane is 880 px.
- **Contents as ticks along the column edge.** Dropped when the user asked for a layout built around quick decisions.
- **Keep the Map panel's tabs.** The path fits on one Catch-up line, and the ticket map belongs on the Overview beside Progress.

## Consequences

- Stage views, first-publication order within a Stage, fragment links, and the `n`, `h`, `l`, `j`, `k`, `m`, and `g` keys stay.
- The Map panel and its tabs go. `m` opens the Stages menu, one list. The Jump row becomes the Contents menu.
- Consent provenance keeps distinct words for an explicit pick, an agent reading, and every non-consent state.
- Changing the look again goes through a new Design baseline.
