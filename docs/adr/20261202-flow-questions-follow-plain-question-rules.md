# Flow questions follow plain-question rules, and validate refuses the countable ones

> Amended by [ADR 20261230-flow-questions-carry-their-full-explanation](20261230-flow-questions-carry-their-full-explanation.md). Rule 3 allows 130 words, rule 4 allows a slash command that the question is about, and rule 6 allows one to three gains and one to three costs.

The user chose this in the `flow-page-ui-rewrite-8e03a6` grill on 2026-11-30, in Grill with docs Q4. It amends [ADR 20261123-flow-questions-require-a-decision-brief](20261123-flow-questions-require-a-decision-brief.md). These are accepted design decisions, not a claim that the implementation is complete.

The page can only show what agents write. Of 83 real questions in the user's Flows, 36 titles made no sense alone, and the median question put 209 words before its choices. The user answered one of them with "what does this even means?". Now every new question follows ten rules:

1. The title and the option labels make sense alone, because the terminal picker shows nothing else.
2. It says what changes for the user and what it costs, not how it works inside.
3. At most 60 words come before the choices.
4. The title, labels, and lead name no file, ADR number, or skill.
5. A new idea gets one concrete example.
6. Each option says what the user gets and its main cost, in the same shape. The option that leaves things as they are is marked as today, or the question records that none does. The reason for the recommendation is one line.
7. It says how hard the choice is to undo.
8. It has a figure only when the figure shows how the options differ: drawn by Pele, at most six boxes, the options as arrows labelled with their letters and drawn alike.
9. It does not ask what the agent can check or settle itself.
10. Now says what is settled, in words. The page adds the counts and who acts next.

`validate` and `submit` refuse a question that breaks a countable rule (3, 4, 6, 7, and 8) and commit nothing. A rewrite must ask the same decision. Questions stored earlier stay as they were written.

## Considered Options

- **Change the page only** (Q4, option B). The page would fold and reorder questions still written for another agent. ADR 0042 recorded that guidance alone was skipped and only a refusal held.

## Consequences

- The Decision brief stays. Its fields fold under the card instead of leading it.
- Every skill that asks in a Flow follows the rules, and their references change in the same cutover.
