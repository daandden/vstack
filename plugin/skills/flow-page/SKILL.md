---
name: flow-page
description: Publish Flow questions and Results, use ordinary ask, and record observed responses.
disable-model-invocation: true
---

The skill that runs a Stage says when each page step happens. This skill says how to do it. The Flow page replaced the Grilling page, and this script is the only page writer.

You send meaning: questions, answers, decisions, notes, and Results. The script owns ids, Stage labels, round and Q numbers, option letters, timestamps, links, and storage. The Local Flow host serves the page as a built reader. You never write raw HTML, CSS, or scripts into contributions: the reader shows every string you send as text. Safe text figures stay text. Diagrams are captured Mermaid source that the reader draws with Pele. SVGs and images are captured attachments.

Result block is the canonical name for a Stage's output. Result is its authoring short form.

Run the script from inside the repo the work is about. The extension supplies your `--session` and `--agent` arguments before each turn. Use them on authoring commands, especially in subagents: bash sets `PI_SESSION_ID` but supplies no agent id.

```sh
bun "$(realpath skill://flow-page/scripts/flow-page.ts)" <command> ...
```

Commands print JSON on stdout, except `describe --compact`, which prints field lines. `validate` returns `{ "ok": true, "diagnostics": [] }` on success. A refused `validate` or `submit` returns `{ "ok": false, "diagnostics": [...] }`, prints a readable refusal on stderr, and exits 1 without committing Flow content. Other commands print their receipt on success and their refusal on stderr. Exit 2 is a usage error.

A successful submit receipt means the content is committed. Its `live` says whether the reader can show it: `serving` with the Flow `url`, `unavailable` with the `error` the host reported, or `off` when `VSTACK_FLOW_HOST=off`. The reader needs the Local Flow host. There is no static file to open instead. When the host is unavailable, never resubmit committed content: fix what `error` names, then run `bound` or `show` for the URL.

## Continue a historical Grilling page

Run `migrate <grilling-folder>` from the project the page belongs to. The folder must be under that project's Scratch dir and contain `page.jsonl`. The receipt names the new Flow and its `live` URL. The original folder, page, and other Scratch files stay untouched. A handwritten page with no structured state is refused and stays readable as it is.

The migration keeps record ids, Q numbers, round times, questions, answers, sources, Topic notes, figures, and old fragment anchors. Declared reader needs and visual kinds survive. Records that predate them stay unknown rather than receiving invented needs. Report blocks become Results with their entries and question links. Text and HTML figures keep their content. Historical HTML is safety-checked and its CSS is scoped, not accepted as a new authoring format. SVG files become captured attachments. A missing or unsafe SVG stays unavailable with its reason, never fabricated.

Old Other answers show the recorded words, with no invented pick or reading. Old unanswered reasons stay unanswered. Unresolved asks of finished Stages retire from current work. Missing historical timestamps stay missing. The old records, including superseded versions, remain in the migrated provenance.

A historically closed Flow stays closed. Its 15-day retention starts at migration time because the historical format has no Flow close timestamp. Migration never backdates that lifecycle event to a round or Stage.

Run `show --flow <id>` to find the in-progress Stage, then `bind --flow <id> --stage <id>` to continue it. For finished work in an open Flow, open a new Stage. Use `reopen` for a closed Flow. Migration binds no session. Use only the new authoring contract after the cutover. Repeating `migrate` on unchanged state returns the same Flow with `repeated: true`. Changed source state is refused instead of overwriting later work.

## Stage entry/exit line

Every result-producing skill checks enrollment once per run, before discovery or creation. Producers cite this section and specify only their own content. A run enters a Flow only when one of these holds:

- The caller supplies a Flow or Stage for this work.
- This session and agent already hold a binding for this work. The extension's per-turn context names their own binding when one exists.
- The user typed `/skill:<name>` for the running skill, or asked in words for a page or Flow. omp's native `User invoked the "<name>" skill` header is that expanded typed command, even when the slash token is absent.

`skill://wait-what` never enters a Flow, even when the user types its command or a Flow is bound, and its full answer goes in chat.

For every other skill, when any case matches, execute the numbered Stage entry/exit steps below. For a typed run without a binding, discover its Flow and use `open` to create the binding.

Selecting or reading research, explain, or another skill from its description is not enrollment. Reading a reference, using a helper, returning machine facts, or performing another test cycle within an existing run opens no empty Stage.

Without enrollment, run the producer as chat. Skip Flow discovery, authoring, Stage, and receipt steps, and put the full useful output in chat rather than a page-only summary. Use plain `ask` for questions, with their context in chat. Still write canonical research notes and every other file the producer requires. The steps below and producers' Flow publication instructions apply only in a Flow.

For a long run without enrollment, only the main agent posts interim progress through `out://`; omp refuses subagents. Use the `write` tool to `out://` or a short bash `> out://` command in the foreground. Never post from inside a long or backgrounded command: omp refuses writes once a job moves to the background, including automatic backgrounding after 60 seconds.

`out://` is available by default in the interactive TUI, or in any session with `out.enabled` set. Print, RPC, and ACP sessions refuse writes by default. If a write is refused or unavailable, continue the run, stop posting through `out://` for that run, and put its progress in the final reply. An enrolled run keeps progress on the Flow page only.

1. Discover the Flow through [Find a Flow](#find-a-flow). Use the extension's `--session` and `--agent` on every command. Save the caller's binding and Stage before a nested run. A binding belongs to one project, session, and agent, never the globally last active Stage.
2. Open one Stage before the run's first contribution or ask. On every `open` and `reopen`, pass `--status <sentence>` to say what the agent is doing or has done. Add `--verdict <text>` for a short verdict such as "Do not merge yet." Use `open --skill <name> --flow <flow> --status <sentence>` on an open Flow, adding `--parent <caller-stage>` for a nested run or continuation of finished work and `--ticket <id>` for ticket work. A closed Flow requires explicit `reopen --for <purpose> --skill <name> --flow <flow> --status <sentence>` with those same context flags. Only after discovery proves no matching modern or supported historical Flow exists, start one with `open --skill <name> --title <title> --goal <goal> --status <sentence>`. Write the goal in plain words, separate from the short title. Its optional `--slug` has 3 to 5 words.
3. Publish the run's Results and every real ask through [Submit a contribution](#submit-a-contribution), [The receipt](#the-receipt), and [Every ask in a Flow](#every-ask-in-a-flow). A nested result-producing run owns its own Stage even when its caller has an active Stage. A helper that only supplies evidence returns it to the owning producer without creating a separate run. Pass explicit Flow and Stage ids to parallel workers. Workers return structured results and open questions to their coordinator unless the brief explicitly assigns publication. A run-only verifier returns its machine record without authoring.
4. On every return, publish the actual outcome. A recoverable blocker leaves the owning Stage in progress; record the blocker and resume that Stage when it clears. Follow [Close the Stage](#close-the-stage) only when the skill's work completes or is deliberately abandoned. Restore the saved caller binding with `bind --flow <flow> --stage <caller-stage>` when that Stage is still in progress. A finished caller cannot accept a new binding or more content. Leave the Flow open unless [Close or reopen the Flow](#close-or-reopen-the-flow) applies.

`open` binds only this session's agent to the new Stage. Later commands use that binding. `bind --flow <flow> --stage <id>` resumes an existing in-progress run, not a new nested result-producing run. Loading this skill, reading a page, `show`, and `bind` open no Stage. An unbound write without an explicit target is refused.

Parallel callers and callers outside an omp session name `--flow <flow> --stage <id>` on every write. Contributions from different Stages commit whole against the latest state. Reading content takes its immutable position at the first successful commit, in submitted item order and declared question order. Answers and Result revisions update their original blocks with history, not duplicate publications. Refusal allocates no positions; replay preserves the committed positions. Content whose publication order was not recorded stays behind an explicit retained-order historical boundary.

`show [--flow <flow>]` prints the Flow's structure: the recorded goal, Stages with their status sentences, labels, states, and open-question counts, rounds, Q numbers, answer states, Results with each entry and the revision that last `changed` it, every link and backlink, its aliases, and its `live` status. Its `reading` separates retained historical references from durable publications with immutable `position` and committing `publication` revision. Its `next` lists actionable questions in navigation order, newest in-progress Stage first, independently of reading order.

When the Flow has a Matt flow path, `show` also prints its path and current position, derived from the recorded Stages.

`bound` returns this session and agent's binding with its `live` status. When none exists, it returns `{"binding":null}` without starting a host or creating a Flow. Bindings persist across session continuation. A different session or agent gets only its own binding, never the last active Stage.

`target --session <id>` returns that session's main-agent page target for Tern. [Session targets and Picker presence](references/host-observations.md#session-targets-and-picker-presence) defines its runtime query and extension-owned presence commands.

Present Flow links only at question handoffs under "Every ask in a Flow", including Ratchet's native approval exception. Result-only replies and completion summaries have no Flow link or path reminder. The extension supplies hidden authoring context without a post-reply message, and `/skill:vstack-clean` and the `vstack-clean` Command write nothing to a Flow. Never open a browser automatically.

## Find a Flow

`<flow>` is the immutable id from a receipt or a qualified alias: `spec:<n>`, `ticket:<n>`, `branch:<name>`, `run:<id>`, `folder:<key>`, or `slug:<slug>`. Every worktree of the project sees the same Flows. Other projects cannot find or write them.

1. Use a supplied Flow id or historical source path first. Otherwise run `find` for the work's known alias, including a ticket's parent spec, then use this session and agent's `bound` Flow when no work-specific identity is supplied.
2. `find <kind>:<value>` searches modern Flows and supported structured historical sources before reporting no match. A modern match returns the Flow. A historical match returns `migration_required: true` and `historical` candidates with `source`, `title`, `aliases`, and `open`. Run explicit `migrate <source>` and continue the returned Flow. Discovery itself migrates nothing. Multiple modern or historical matches are ambiguous. Resolve the named ids or source paths instead of guessing or starting a duplicate Flow.
3. Start a new Flow only after discovery reports no match. Failed migration is not a missing Flow. An expired identity stays expired even when its retained historical source still exists.

`alias [--flow <flow>] <kind>:<value>...` adds aliases, such as `spec:267` after publication. A Stage's ticket, the slug, and every folder the Flow has had are aliases already. Adding one again changes nothing.

`move [--flow <flow>] --to <key>` changes the folder key. Bindings, ids, anchors, the Flow URL, and the old folder alias keep working. A key in use is refused. A failed move leaves the Flow where it was.

## Close or reopen the Flow

A Flow is open until it is closed. The skill that runs its last Stage says when the Flow's work is done.

- `close [--flow <flow>]` closes the Flow. Every Stage has to be finished first. A closed Flow takes no new Stage and no content, and its page stays readable. The receipt's `closed` is the close time.
- `stop [--flow <flow>] --why <reason> --kept <what is kept>` closes a Flow because the user stopped the task. Run it only when the user says to stop. Give the user's reason and what is kept, each as a full sentence in plain words. The page shows both after "You stopped this on ...". Unfinished Stages stay unfinished and nothing in the Flow waits on the user. The receipt's `stopped` is the close time. The command refuses a stop that lacks either sentence.
- `reopen --for <purpose> --skill <name> --status <sentence> [--verdict <text>] [--flow <flow>] [--parent <stage>] [--ticket <id>]` continues a closed Flow. Write the purpose so that it follows "for", such as "a repair". The Overview shows it and says that earlier decisions still count. The command records the reopen and opens the new Stage in one step, and binds this session's agent to that Stage, as `open` does. The finished Stages stay as they were. After a stop, also `bind` each unfinished Stage and continue or finish it. `open --flow` refuses a closed Flow.

`show` prints `open` and the `lifecycle` records, oldest first. The status line says when the Flow was closed, stopped, or opened again.

When omp closes your session while your bound Stage is in progress, the extension records the end on that Stage, with the claimed and resolved tickets of its `wayfinder` graph. Without a graph it uses the Stage's active and done tasks whose titles name a ticket, such as `#618 UI SDK skill`. Keep those records current, because the page names the saved tickets. A crash records nothing. The next turn of that session, a `bind`, or a `submit` to the Stage clears the stop. `show` lists each one under the Stage's `stops`.

Scratch cleanup offers a Flow for deletion 15 days after its retention starts. A closed Flow's retention starts at its close. An open Flow's starts at its latest Stage finish once the Flow is settled: every Stage is finished with a recorded finish time, no blocker is open, no task is pending or active, and its End state is `none`, reached, or never requested. A new Stage unsettles the Flow until it finishes. Cleanup keeps any other open Flow while the Flow's project repository exists. Commands find a Flow through the repository they run in, so no command can close a Flow whose repository was deleted or moved. Cleanup offers such an open Flow once its newest activity is 15 days old (ADR 20261210-cleanup-offers-open-flows-whose-project-is-gone). The project counts as gone only when its git common dir, which every authoring write records, no longer exists. A removed worktree alone does not count. The user confirms every deletion. Reading the page, `show`, and `find` never move those dates. The Flow's data and captured files go together. Its id is never used again, so a later command that names it is refused with the report that its content is gone.

## Submit a contribution

`submit [<file> | -]` reads a version 1 contribution with an `items` array from a file or stdin. Use it for question rounds, Results, answers, Stage state, and progress. A question contribution includes exactly one complete `round`, with its related Results, Assumed picks, and new attachments when needed. Publication and ordinary `ask` are separate operations.

The script applies all items to the bound Stage, or refuses all of them. Give a new question, Topic note, Result, or Result entry a `ref` (lowercase letters, digits, and hyphens) when another item names it. An item can name a ref from the same contribution, or an id from an earlier receipt. Name a Result entry as `<result ref or id>/<entry ref or id>`.

To correct a finished Stage's Result or entry, publish ordinary replacement content and a `corrects` item together in a later Stage. Read [Correction fields](references/contributions.md) before writing the relation. The original stays in place with a warning and link. A closed Flow must be reopened first.

Submitting the Stage's latest contribution again applies nothing and returns its receipt with `repeated: true`. A later contribution, including failure evidence, ends that replay window. Deduplication does not call `ask`. For lost delivery, follow [Recover an unanswered round](#recover-an-unanswered-round).

## Validate without publishing

If an older Flow has no goal, submit `{ "kind": "goal", "text": "Find tickets by title." }` with the actual goal. To update the Stage, submit `{ "kind": "status", "sentence": "Two checks failed.", "verdict": "Do not merge yet." }`. The verdict is optional. When no question stays open in that Stage, a Result or revision needs a status sentence already on record or in the same contribution. For an open question, put the sentence in `round.now`.

`validate [<file> | -]` checks the same contribution that `submit` accepts, from a file or stdin. Both commands use the bound Stage, or an explicit `--flow <flow> --stage <id>`. Validation checks against the current Flow, including references, captured files, and revision conflicts. A later concurrent write can change that context before submission.

Validation starts no Stage or host, publishes no assets or content, and leaves the Flow revision and the contribution file unchanged. It reads committed state without importing JSON or applying schema migrations. It refuses a missing database, pending schema migrations, or unimported JSON needed for its target Flow or session binding, and tells you to run any other flow-page command first. Failed imports unrelated to that target and bindings whose Flow is missing do not block validation. It never starts or stops a host. It returns all independent diagnostics with stable `code`, JSON `path`, `message`, and `allowed` values or an expected type where applicable. Dependent checks wait until their containing field has a valid shape.

For example, an invalid option's gains can produce:

```json
{ "ok": false, "diagnostics": [{ "code": "invalid_type", "path": "$.items[0].questions[0].options[0].gains", "message": "must be array of non-empty strings", "allowed": "array of non-empty strings" }] }
```

The codes are `required_field`, `unknown_field`, `invalid_type`, `invalid_enum`, `invalid_union`, `too_few_items`, `too_many_items`, `too_many_words`, `invalid_length`, `out_of_range`, `invalid_value`, `invalid_reference`, and `invalid_json`. Correct every reported field, validate again, then submit the unchanged contribution. `submit` uses the same validator and returns the same diagnostics if the Flow and files have not changed.

## Discover contribution fields

Run `catalog` to list every Result shape with its one-line purpose and every contribution kind. Run `describe <shape>` or `describe <kind>` for its JSON field contract. Add `--compact` for one line per field. For example, `describe round` includes questions and options, and `describe answer` includes responses and readings. These commands need no Flow binding, start no host, and write no Flow content. Without `--home`, `describe` and `catalog` run the installed runtime, so an older install lacks newer kinds until the plugin is updated.

Discovery reads the same field metadata as `validate` and `submit`. JSON includes nested `fields`, `required`, enum `values`, array bounds, and `variants`. Conditional contracts include `selection`, which says when each variant applies. Progress kinds with separate creation and update fields expose both variants. String items marked `expected: "non-empty string"` reject empty or whitespace-only values. `oneOf` requires exactly one of the named fields. Recursive contracts use `$ref` paths within `contract`.

Compact lines show the field path, type, `required=true` or `required=false`, enum values, and applicable bounds. `[]` means an array item, `[*]` a record value, and `<name>` a union variant. A variant's required fields apply when that variant is selected. A field marked `oneOf` belongs to an exclusive required group even if its individual required flag is false.

Use discovery for field shapes. Read the references below for semantics, references between records, and rules beyond field metadata.


Read the semantic rules for the kind you are about to publish:

- Before a Background, Topic note, round, answer, Assumed pick, close, Stage state, or progress item, read the relevant section of [Contribution fields, version 1](references/contributions.md).
- Before publishing or revising a Result, read [Result fields, version 1](references/results.md). It includes cards, review, ledger, table, Document, Code/diff, and Timeline.
- Before a wayfinder ticket graph, read the `wayfinder` item in [Contribution fields, version 1](references/contributions.md).
- Before Comparison or Metrics, also read [Comparison and Metrics fields](references/comparison-metrics.md).
- Before a prototype demo, runnable-artifact Result, or Quiz, also read [Interactive Result fields](references/interactive-results.md).
- Before capturing attachments, canonical file revisions, question/Background figures, option previews, or real HTML/app/terminal artifacts, read [Captured attachments](references/attachments.md). Capture actual redacted evidence and preserve canonical deliverables.
- Before every new or re-asked question, apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) and read [Reader needs and Visual kinds](references/reader-needs.md). Write the reason and evidence checked in its Decision brief. Declare and satisfy its reader needs, and publish the complete round atomically with its visuals.


## The receipt

A submit receipt holds the Flow and Stage ids, the committed `revision`, `live`, and `refs` (each ref you gave, mapped to its assigned id). It also holds `ask` for a new round or the questions left blank in a partial send.

`ask.html` is the short form for the picker. Each question has its numbered title, and each option has its lettered label as the control's value. The controls use Flow question ids as names. They are radio buttons unless `multi` calls for checkboxes. A recommended option is checked. When there is no recommendation, nothing is selected. The Decision brief, descriptions, Today facts, figures, and the Flow URL stay off the form.

For dirty checkout approvals, the form also shows the full checkout path, source repository, and investigation verdict beside each checkbox. The submitted value is still the plain lettered label. No checkout is preselected.

`ask.questions` keeps the same ids, titles, labels, `multi` flags, and recommendation indices for checks and answer recording. Both fields follow declared round order, even when a re-ask keeps an earlier Q number. A repeated submit returns the same form, including when the stored receipt predates `ask.html`.

## Every ask in a Flow

Before writing or revising a Flow question, follow the ten plain-question rules and round checklist in `skill://flow-page/references/reader-needs.md`.

This contract applies only to enrolled runs. Outside a Flow, use plain `ask` as the Stage entry rule says. For optional practice in a Flow, use the [Quiz picker](references/interactive-results.md#quiz-picker) instead of a decision round. Every decision follows this sequence:

1. Prepare the complete round under [Reader needs and Visual kinds](references/reader-needs.md), including the Decision brief and any required visuals. Publish it once with CLI `submit`.
2. If `live.state` is `serving`, fetch the receipt URL's read-scoped `content` endpoint. Verify its Flow id, committed revision, question ids from `ask.questions`, and authored context. A generic successful Nuxt shell response is not proof. A mismatch needs correction before asking. Publication failure still leaves the question unanswered. Host unavailability or `off` does not block a committed question or authorize an answer.
3. Pass the receipt's `ask.html` unchanged as the `html` argument to ordinary `ask`.
4. Classify the native result. Record actual answers and non-consent responses separately through CLI `submit`. Record interruptions as evidence, not answers. For lost delivery without a recorded response, follow [Recover an unanswered round](#recover-an-unanswered-round) before committing failure evidence.
5. If the user answered part of the form, submit the answers together and omit the blank questions. Use the answer receipt's `ask.html` unchanged for the remaining questions. Repeat steps 2 to 5 in the same round. Never publish those blanks as a new round. When the next round is ready too, ask the remaining questions first and publish it in a later contribution.

The extension shows a Flow panel above the composer for a checked `ask` in a bound, interactive main-agent TUI. The panel shows only the clickable live Flow URL, ending in the first asked question's fragment in form order. Ratchet uses the bound Stage's fragment. Several questions in one call share one panel. A retry gets a fresh panel. The link stays out of session entries, model context, compaction, and branch summaries. Write no pre-ask chat link and put no URL in the form.

Only the earliest unsettled owner shows the panel and writes Picker presence. An ordinary `ask` owns both while the tool runs, whether stock omp or the omp-tools Ask card draws the picker. The panel can precede a queued native form or remain during answer processing after submit. Eval's `tool.ask` emits no ordinary execution events. For Eval only, the checked picker owns the panel when it opens and releases it on settlement. Stock forms use a dialog wrapper. The Ask card reports its own open and settlement through the optional Flow callback. A veto before opening never owns the panel.

Before a bound main-agent `ask` opens in an interactive TUI, the extension checks the form against the bound Stage through the Flow CLI. Each control must name a published question in that Stage. The question must be the latest ask of its Q number, with no retirement or recorded answer. The extension checks names, not titles or option values. It rejects empty forms, hidden controls, and duplicate fields even if the Stage read fails. If the extension refuses the form, publish the round and use the receipt's `ask.html`. Publish with `again` if an answer of any status, including a timeout, is already recorded. A refusal opens neither the picker nor the Flow panel.

The check does not start or wait for the Local Flow host. If the CLI cannot read the Flow, a form that passes the local checks can still open and the Flow panel shows the read error. Ratchet's native approval dialog does not use this check.

When the bound host is unavailable or off, the panel shows its actual error or state beside the picker. Apply the own-run recovery rule to host failures, without resubmitting a committed question just to repair its host. A shared-host restart needs the maintainer; host unavailability alone still does not block asking a committed question. Unbound sessions, subagents, print, RPC, and ACP get no panel. A subagent never asks; it returns open questions to its coordinator for publication and ordinary `ask`.

For Ratchet's native approval gate, publish the complete question with its Decision brief and review material first and apply the same current-content check when serving. Pass the receipt's numbered title and page pointer to `r.approve()` as `skill://tune-llm-flow` says. The extension wraps `ui.askDialog` on the shared ui object that its own ui view inherits from, composes with other `ui.askDialog` integrations, and shows the same panel while the dialog is open. When omp offers no `ui.askDialog` to wrap, the extension shows one warning per session. Ratchet supplies no Flow question ids, so its panel link ends in the bound Stage's fragment. Reused current approval opens neither dialog nor panel. Ratchet's `ui.select` fallback when `askDialog` is absent is not covered. The native gate, not a second ordinary picker, collects approval. Preserve reused approval, revision feedback, abort, cancellation, and unanswered states separately.

### Record the raw answer and separate reading

Classify the native `ask` result before using any values. Only an explicit submission reaches the matcher below. In omp 19.1.1, a successful interactive result headed `User answers:` reports submitted form data. A timeout flag or header, interruption, cancellation, error, headless fallback, or missing result is not a submission. An explicit submit without a value for a question gives that question no answer.

Use the submitted JSON, not the rendered answer summary. Match each control name to its own question id in `ask.questions`. Compare each scalar or array value to the whole receipt option label, such as `"A. Keep"`. Record each matched letter in `response.picks` at most once. With no input-origin marker, clicking an option and typing its exact value in Other count alike. A prefix or another question's label does not match.

If the result explicitly marks a value as Other, exclude that occurrence from matching even when its words equal a listed option. Copy the marked and unmatched words as returned into `response.text`, alongside any picks for that question. Keep words-only replies separate from the reading below.

For each selected-option Note, append `{ option, text, reading, images? }` to the answer's `notes`. Map the returned option label to its letter. Copy the returned text exactly. Say what you understood in `reading`. The note never changes the pick. In marker order, put the ids or refs of [image attachments](references/attachments.md) in `images`. Capture bytes from the returned image blocks. If they are missing, record why the image is unavailable instead of substituting the input file.

When the user writes "D2: ask me", find `assumed-2` in `show`. Publish a question with `reopens: "assumed-2"` and its source. For a picker note, record the answer first and set `reopened_by_answer` to that answer's question id. For a chat message, set `reopened_by_message` to the user's exact words and record no answer. Explain what the earlier choice was. Ask it through the picker.

`/tree` re-answer changes omp session history. It does not replace an earlier Flow answer, Note, or attachment. For a new decision on the Flow, use a linked round with `again`.

- `answered`: the user explicitly submitted a pick or their own words for the question. A pick takes no `reading`.
- `empty`: the user submitted the whole form blank. Record `empty` for each question in that form. An empty value by itself does not prove submission.
- `cancelled`: the tool reports that the user cancelled the ask. A native Cancel can produce `Ask tool was cancelled by the user` without per-question results. Record cancellation for the unanswered questions in that call. A turn abort or an unrelated error does not prove native Cancel.
- `timed-out`: the tool flags `timedOut` or reports a timeout. `No answer before the timeout; submitted the form's current values:` introduces automatically returned values. Keep observed listed values in `picks` as non-consent evidence, and preserve other returned data separately. `The ask timed out before the user answered its required fields; no answer was given.` has no values to record.
- `headless`: no user was asked. Keep any observed recommendation as an assumption, not consent. Stop actions that require user confirmation.

If a plain composer message closes the form, keep the question open. Record the interruption and any returned draft as separate evidence, with no `answer` contribution for it. Apply the same separation to missing results and tool failures: record what happened without inventing an empty response or cancellation. Leave any earlier answers unchanged.

Words with no pick need a `reading`, your interpretation, kept apart from the words:

- `{ "outcome": "resolved", "decision", "basis", "maps_to"? }` when the words plainly settle the decision. `decision` is what is now true, `basis` is why the words settle it, and `maps_to` is the letter of the option they match. The page shows the user's words, your reading, and its basis, and records no pick.
- `{ "outcome": "question" | "concern" | "ambiguous", "unresolved" }` when they ask for information, raise a concern, or leave the choice open. `unresolved` is the part still to decide. Record the raw response and its reading separately, then reply on the page and apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) before any new round. Record what the evidence settles without another picker. Use `again` only for a question the evidence leaves open and the test still permits.

Only an explicit submitted pick or a resolved reading of submitted words is the user's answer. Everything else keeps the question open until it is asked again or its Stage retires it.

### Recover an unanswered round

- If delivery failed and no response was recorded, apply the own-run recovery rule. Before committing failure evidence, recover the receipt by resubmitting the unchanged latest contribution. Require `repeated: true` and check the repeated receipt against live content when serving. If failure evidence is already committed, use the retained receipt instead of submitting the round again. The live revision can be newer in that case. When serving, verify that the same Flow still contains the receipt's unanswered question ids and authored context. Call `ask` once more with the unchanged `ask.html`. Preserve the actual failure and recovery outcome after the retry. Keep the original round, Q number, and Stage. Do not restore a retired Picker draft.
- If a non-consent response is already recorded, follow the calling skill's re-ask policy. To ask again, publish a new round linked with `again`. Keep the earlier attempt, and keep the Q number when you re-ask in the same Stage.
- If the user sends a different message, respond to that message. Do not treat it as a retry request. Record a recoverable blocker and leave the Stage in progress when the unanswered decision still blocks work.

## Close the Stage

Submit a `close`. Write each decision as what is now true, in one or two plain sentences, not as the option label. Add `extra` bullets only when they apply: "Unchanged from earlier: ...", "Glossary: ...", and "Headless, not user-confirmed" for a close in a headless run.

When the skill finishes, submit a [stage item](references/contributions.md) with `state: "finished"` and a short `result`. If the Stage recorded decisions, include `meaning`, a list of what they mean for the user now. Give a `retire` reason for each question still open. If a retired question still matters later, ask it in the current Stage with `again`.

Finishing a Stage authorizes nothing. Follow the calling skill's action policy. A required explicit user pick still gates its action, while tracker and config writes that the calling skill authorizes proceed without a next-prompt confirmation.

## Record progress

Before recording tasks, blockers, End state, PRs, or checks, read [Record progress](references/contributions.md#record-progress). Authored records and host observations stay separate. Neither a finished Stage nor a green observation authorizes delivery or closes the Flow.

## Configure or present the local host

Before configuring adapters, recovering checkout context, diagnosing host startup or an unavailable reader, choosing an isolated `--home` namespace, or presenting the Flow URL, read [Local host and read-only observations](references/host-observations.md). It defines the GitHub built-ins, the separate provider-neutral HTTP JSON override, GitLab limits, freshness states, port ownership, credentials, and lifecycle settings.

For keyboard navigation or reader help, read [Read the Flow page](references/reading.md).
