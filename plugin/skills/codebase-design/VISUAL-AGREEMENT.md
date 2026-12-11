# Visual architecture agreement

Write the Flow question so the title and each label stand alone. Explain what changes for the user, not the mechanism. Use at most 60 words across `title`, `description` and `example`. Keep file names, paths, ADR numbers and skill names out of those fields and the labels. Give one concrete example for a new idea.

Give each option one gain and one cost. Mark exactly one `as_today: true` or explain `brief.no_as_today`. Give the recommendation in one line. Say how hard the choice is to undo. Use a deciding figure only to distinguish the options: one captured Pele flowchart, at most six nodes, with each option letter on an arrow of the same style. Settle what you can check yourself. In `round.now`, say what is settled; leave counts and next actor to the reader. A rewrite asks the same decision.

Use `bigger: true` for a choice that takes real work to reverse. Use `clears` for the open or resolved blocker its answer clears. Write what the blocker waits for and how to clear it. A Result figure about a decision shows what was chosen.


Use this reference for the two shapes in a `skill://grill-with-docs` Architecture assessment. Use the [module and interface vocabulary](SKILL.md#glossary). The grill owns screening, the design question, and the Architecture brief.

- Show who owns each piece of state, which modules interact, and the contracts callers rely on. Compare the shapes at the same level against the same constraints. Leave signatures, local types, private decomposition, and file layout to implementation.
- Draw the smallest useful view through `skill://vstack-figures`. Show responsibility and dependencies, or show interaction or placement when ordering, failure, recovery, or isolation distinguishes the shapes.
- State the gains, costs, and observable guarantees. If a constraint rules out a shape, show how it fails. Use it to explain the exclusion, not as an available option.
- Capture the visuals the question needs with the question and its Decision brief, using `skill://flow-page`'s reader needs and visual kinds. A visual only in a Result or Background does not satisfy a question's visual need.
