# Result fields, version 1

Read this reference before publishing or revising a Result block. Result is its authoring short form.

Use `catalog` to choose a Result shape and `describe <shape> --compact` for its current fields, types, required flags, and enum values. Both read the validator's metadata. This reference covers meaning, revisions, and rules beyond field shapes.

- `result`: optional `ref`, `shape`, `title`, and an optional `summary` line. A Result shows a Stage's output, such as review findings, candidates, a ticket breakdown, run results, or a report. Submit it before a question when the reader needs it to decide. The reader preserves publication order rather than moving Results ahead of questions.

  - Any shape takes optional `attachments`, the attachments it shows, and `canonical`, the canonical record it was made from: `{ file }` (a path in the project), `{ commit }` (a hash), or `{ tracker, revision }` (such as `daandden/vstack#267` and the issue's updated time).
  - `revises` publishes a new revision of an earlier Result of the bound Stage, named by its id. Send the whole Result again with a [`change`](#say-what-changed). The block keeps its original reading position and earlier revisions remain readable. `show` gives the committing revision as the Result's and each entry's `changed`. A `{ file }` canonical link carries over with the file's current revision. A `{ commit }` or `{ tracker }` link must be given again with its new revision.

- `revise`: changes one Result of the bound Stage without resending it. `result` names the Result, or one entry as `<result>/<entry>`. The block keeps its reading position and retains the previous revision in history. A Document, Comparison, Metrics Result, Quiz, script, or demo has no entries. Publish its next revision with `revises`.
  - Every `revise` needs a [`change`](#say-what-changed).
  - `set` replaces only the fields it names: an entry's fields, or a Result's `title` and `summary`. It needs `base`, the revision that `show` printed as that entry's or Result's `changed`. When someone changed it after `base`, the edit is refused as a conflict: run `show` and decide again.
  - `add` appends new entries or rows to a Result, in its shape. It needs no `base`.

## Say what changed

Every new revision needs `change`, which tells the reader what is different and why. `validate` and `submit` refuse a revision without it, and `change` is refused on a Result that revises nothing.

- `why` is always required. Name what caused the revision, such as a review finding or a failed check.
- Give exactly one of `what` or `added`. Use `what` when text changed and `added` when the revision only adds something. The page writes "What changed:" or "It added:" before it, so start with the fact itself.
- A `revise` that sets only a finding's `repair` needs only `why`. The page names the new repair state itself.
- `title` is an optional heading for the change.
- `location` and `diff` are optional and go together. Give the file and section, then the changed lines as a unified diff.

For example, a full revision of a spec carries:

```json
{
	"what": "Story 12 names the three states a removed checkout can have.",
	"why": "The review found that the old story promised a restore the command cannot do."
}
```

The page lists the earlier versions under the current one, each marked as replaced.

`flow-page show` lists [saved Reader comments](reading.md#saved-reader-comments) from earlier releases separately from authored Results and answers.

Before a `prototype` or `quiz`, read [Interactive Result fields](interactive-results.md). Before a `comparison` or `metrics`, read [Comparison and Metrics fields](comparison-metrics.md). Before capturing attachments or canonical file revisions, read [Captured attachments](attachments.md). The remaining shapes are defined below.

## Static Result shapes

When this Result or attachment supports a Flow question:

Before writing or revising a Flow question, follow the ten plain-question rules and round checklist in `skill://flow-page/references/reader-needs.md`.


  - `script` shows commands the reader can run. Give the exact `commands` as one string with line breaks. Say what the script `leaves` behind, including cleanup, and how to tell it `worked`. Add `before` for prerequisites. The page displays the commands without running them.
  - `cards` has `entries`, each with optional `ref`, `title`, `label` (such as `issue`), `blocking` (`true` or `false`), `impact`, `action`, and `evidence`. In a review finding, `impact` opens with what a user or caller sees, and `evidence` gives the file and line.
  - `review` has `axes` and `entries`. State each of `standards`, `spec`, and `blast-radius` exactly once as `{ axis, status, reason? }`. `status` is `findings`, `clean`, `skipped`, `unavailable`, or `blocked`. Every status except `findings` needs a `reason`. `findings` needs at least one entry. `blocked` may have entries established before the blocker, while clean, skipped, and unavailable axes have none. `entries` may be empty when the review has no findings. Keep findings in reviewer order within their axis. Publish a second review in a new Stage. The page links back to the first.
    - Each entry has the `cards` fields plus required `axis` and `location`, the source file and line or named interface. Put the damage in `impact`, the fix in `action`, and any changed lines in `diff`, a unified diff for that location. Give `evidence` as a sentence or a link.
    - A blocking finding requires `repair`. A suggestion may omit it. Use `not-started`, `being-fixed`, `fixed`, `skipped`, or `not-tested` for a suggested test nobody ran. To update one finding, use `{"kind":"revise","result":"result-1/e1","base":4,"set":{"repair":"fixed"},"change":{"why":"The missing check now runs before the write."}}` with its actual id and `changed` revision from `show`.
    - Optional `proofs` has a `title`, an optional `summary`, and nonempty `entries`. Each entry names what you `tested`, its `outcome` of `passed`, `failed`, or `skipped`, and what a `failure` would mean. Add `detail` or an `evidence` link when useful. A passing test does not change a finding's repair state. Use `revise.set` on the Result to update `proofs` or `axes`.
  - `ledger` has a nonempty `entries` array. The [ledger entry contract](#ledger-entry-contract) defines its fields and a checked contribution example.
  - `table` has `columns` and `rows`, each row with optional `ref` and `cells`, one string per column. Each column is a string label or `{ label, type? }`. Its type is `text`, `number`, or `status`. String labels and objects without a type are text columns. For example, `columns: ["Target", { "label": "Latency", "type": "number" }, { "label": "Status", "type": "status" }]` takes rows such as `{ "ref": "reader", "cells": ["Reader", "9", "Passed"] }`.
    - Give the table a short `label` if useful. The reader keeps rows in the order you submit. Use the row's `ref` to link to it. On a narrow page, each row shows its column labels beside the values.
    - For a ticket list, use the columns `No.`, `Ticket`, `What you get`, `Starts after`, and `Size`. Write `nothing` when a ticket has no dependency.
    - When a short label goes with a long explanation, use a list with a bold lead instead of a table.
  - `document` is long-form content, such as an explanation, research findings, or an investigation report. It has `sections`, in reading order, each with a `heading` and `blocks`. A block is one of `{ prose }`, `{ list, ordered }` (`ordered` is optional), `{ table }`, `{ steps }`, `{ code, language, source }` (`language` and `source` are optional; `source` is the file and line), or `{ figure }`, naming an attachment. Optional `citations` are `{ ref, source }`. Cite one in prose, a list item, or a step as `[@<ref>]`, and the script numbers it and links both ways. Optional `limitations` lists what the Document does not show, and optional `sources` lists what it was built from.
    - Give the Document a short `label` that names its kind, such as `spec`. The page then says "Read the whole spec". Without it, the page says "document".
    - A `table` block is `{ "table": { "columns": ["Option", "Cost"], "rows": [{ "cells": ["Keep both", "Two parsers"] }] } }`. Each row has one string per column.
    - A list of more than 10 items shows the first four and folds the rest. Put the most important items first.
    - For a published issue, write `canonical.tracker` as a link, such as `[#616 on GitHub](https://github.com/daandden/vstack/issues/616)`. The page shows it at the top of the Document.
    - A `steps` block is a nonempty array of `{ title, text }` objects. Both fields are required nonempty strings and use the ordinary plain-text formatting, including inline code, links, and citations. For example, ``{ "steps": [{ "title": "Check the worker", "text": "Run `service status` and read [the runbook](https://example.com/runbook)." }, { "title": "Restore service", "text": "Restart the worker, then confirm that requests succeed." }] }``. The reader numbers the steps in array order and joins them visually. Step text also accepts the same paragraphs and bullet lists as prose. A block contains only one form, so prose before or after steps belongs in a separate block.
    - A `code` block with `language: "mermaid"` draws as a figure with an accessible name from its section heading and block position. It has no caption or focus. A closed `Source` disclosure holds the exact block text and optional `source`. It uses the same drawing function as Mermaid attachments, including their role, edge, and theme behavior. Authored paint `classDef`, `style`, and `linkStyle` lines remain visible. Only Mocha colors in the reader's existing paint table follow the theme. Every other color stays as written. Submit checks these blocks with Pele's parser only, without role or paint checks. A parse error refuses the entire contribution with Pele's error and commits nothing. Other languages remain code.
  - `code` shows code excerpts or unified diffs. It has `entries`, each with optional `ref`, required `file` naming the source path, and exactly one of `code` or `diff`. Optional `language` names the language, `revision` names the source revision, and `note` explains the excerpt. A code excerpt takes optional `line`, the positive whole-number source line it starts at. Leave `line` out when it is unknown. Use `mark` to call out one source line in `code`, counting from 1 when `line` is unknown. Explain why that line matters in `note`. A diff has one file's unified `@@` hunks, optionally with its file headers. Each hunk's counts must match its lines. Known lines have anchors ending in `-L<n>` for old or excerpt lines and `-R<n>` for new lines.
    - Give the Result an optional `label` such as `Cause` or `Cleanup` when you know why these lines matter. Put the outcome in `title` and the explanation in `summary`. Separate paragraphs with a blank line.
  - `timeline` has `entries` in the order the events happened. Code preserves that order, even when a clock went backward. Each event has optional `ref`, required `title` and `outcome`, and optional `time`, `detail`, `evidence`, and `attachments`. `outcome` is `succeeded`, `failed`, `blocked`, `skipped`, `unknown`, or `noted`. `time` is an ISO 8601 date, such as `2026-10-28`, or a date-time with its offset, such as `2026-10-28T10:05:00+07:00`. Leave it out when it is unknown. `attachments` names the evidence shown with that event. A later `revise` with `add` and a `change` appends events, and `set` updates a recorded outcome against its `base`.
    - Give the timeline a short `label` such as "Build steps". For a more precise `outcome`, use `{ "state": "succeeded", "text": "failed, then repaired" }`. Name the outcome in `text`. Use the final state from the list above, or `picked` when the user's recorded choice settled it. Put supporting detail in `detail` and a link to the proof in `evidence`.

## Ledger entry contract

Each ledger entry is an object with these fields. All five fields are mandatory. The authoring command refuses missing fields, unknown fields, invalid statuses, and text that is empty or contains only whitespace.

| Field | Type | Meaning |
| --- | --- | --- |
| `claim` | Nonempty string | The claim or concern being tracked. |
| `status` | String, exactly `confirmed`, `cleared`, or `unproven` | The claim's current status. |
| `evidence` | Nonempty string | The available evidence and its limits. When no evidence exists, state that absence explicitly. |
| `missing_proof` | Nonempty string | The proof still needed. When none is missing, state that and the scope it applies to. |
| `consequence` | Nonempty string | What the claim's current status means for the work or decision. |

An entry also accepts an optional `ref`, the contribution-local reference used to link to it. These requirements apply to initial entries, appended entries, and entries updated through `revise.set`. An update resends only the fields it changes, while the complete resulting entry must remain valid.

### Checked contribution example

This is illustrative authoring input, not a test receipt or a claim that a browser run passed. It records an unproven claim without inventing evidence. The command-level regression test reads the JSON below, submits it through the Flow-authoring command, and checks the persisted ledger fields. It does not pin this reference's prose.

```json
{
	"version": 1,
	"items": [
		{
			"kind": "result",
			"ref": "reader-proof",
			"shape": "ledger",
			"title": "Illustrative browser proof gap",
			"entries": [
				{
					"ref": "seventh-reader",
					"claim": "Illustrative, unestablished claim: a seventh reader renders while six readers remain open.",
					"status": "unproven",
					"evidence": "No browser run, screenshot, or runtime receipt is attached to this example.",
					"missing_proof": "An owned-host browser run that keeps six readers open and inspects the seventh rendered document.",
					"consequence": "Keep the claim unproven and do not report responsive navigation as verified."
				}
			]
		}
	]
}
```
