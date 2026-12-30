# Flow questions carry their full explanation

The user approved this through version 21 of the drawing in the `flow-page-doop-draft-c5e436` Flow, on 2026-12-30. On 2026-12-12 he wrote about the earlier draft: "pros and cons should have few lines, please dont limite it to one line only". This amends rules 3, 4, and 6 of [ADR 20261202-flow-questions-follow-plain-question-rules](20261202-flow-questions-follow-plain-question-rules.md). These are accepted design decisions, not a claim that the implementation is complete.

The 60-word limit and the single gain and cost made questions short but not clear. The user still asked what a question meant and what each option gave up. A question now has at most 130 words across its title, description, example, Today facts, and Term notes. Each option has one to three gains and one to three costs. `validate` and `submit` refuse a question outside those limits. The page always shows the whole explanation under the title.

Rule 4 changes in one point. A question about a slash command that the user types, such as `/btw`, may name it. Approved screens 06 and 19 do.

On a re-ask, the page adds the user's earlier pick or words and what came of them, and those lines do not count toward the limit. `asked_again_because` must therefore say what came of the earlier answer.

The Decision brief stays required and recorded. The page no longer shows its evidence, undo, and unblocks lines. A question whose choice is hard to undo says so in its explanation.

## Considered options

- **Keep the limits and move the rest behind Details.** The user rejected folds under a question.
- **No limit.** Agents wrote 209 words before the choices in the median question before the rules existed. The longest approved question has 125.
