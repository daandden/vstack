# The Flow page drops Reader comments

> Amended by [ADR 20261230-the-flow-page-arranges-recorded-facts-in-one-page-model](20261230-the-flow-page-arranges-recorded-facts-in-one-page-model.md). A quiz is answered in the picker, so the page writes nothing.

The user chose this in a note on Grill with docs Q7 of the `flow-page-ui-rewrite-8e03a6` grill on 2026-12-01: "remove comment, dont need comment on flow page, as i always comment in the picker note". This supersedes [ADR 0073](0073-reader-comments-are-saved-to-the-flow-and-never-answer.md). These are accepted design decisions, not a claim that the implementation is complete.

The reader shows no comment area on Results, no commenting on selected text, and no Copy feedback. The comment endpoint goes. Comments already saved stay in the Flow database untouched and are not shown. Quiz progress stays the page's only write.

## Considered Options

- **Keep comments in a fold.** The user would have two places for feedback, and he uses only the picker note.
- **Delete the saved comments.** It loses data and gains nothing.
