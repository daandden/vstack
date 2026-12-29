# Motion skills follow the UI upstream into two

The UI upstream folded five of its skills into two others, and vstack follows it. `emil-design-eng` takes over building one piece of motion from `animate`. `improve-animations` takes over existing motion from `review-animations`, `find-animation-opportunities`, `remove-animations`, and `animation-performance`, and gains the Upstream's guide for motion interrupted halfway. The five old skills leave vstack with no aliases. The user chose this because it leaves five fewer names to choose between, and later Upstream fixes keep arriving through Updates.

This amends [ADR 0074-emil-derived-skills-are-visible-utility-skills-and-hold-over-good-css](0074-emil-derived-skills-are-visible-utility-skills-and-hold-over-good-css.md), which counted the five as separate Utility skills. Its visibility and precedence rules still hold.

## Considered options

- Keep the five as vstack originals. Rejected because someone would have to find and copy every later Upstream fix by hand.
- Hold the five, and the two that absorb them, at the older version. Rejected because all seven would miss the December fixes, and the same choice would return at the next Update.

## Consequences

- Removing shipped skill names makes the Change note major.
- `improve-animations` answers six questions, and three of its guides can change code. Reviewing, auditing, and finding opportunities stay read-only. Removing motion, fixing interruption, and fixing performance change only what the running task authorizes.
- Existing vstack owners keep edits, review, blocking decisions, and evidence. `improve-animations` does not take over the Upstream's plan directory or its execute step.
