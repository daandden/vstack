# Check the shipped Flow reader in both themes

Use this branch of [Flow page verification](flow-page.md#shipped-reader-design) for #690 and #703. Nothing compares the whole page with an approved picture today. A passing run is not proof of visual fidelity. The change that ships the new Flow page design adds the comparison against its approved Doop Design baseline. See [ADR 20261229-vstack-retires-fig-design-baselines](../../../../docs/adr/20261229-vstack-retires-fig-design-baselines.md).

## Capture the shipped reader

Start with Doctor. Run the commands from `CHECKOUT` with the locked dependencies and repository Playwright Chromium installed. The `results/attachments` fixture also needs FFmpeg with `libx264`. Keep `FLOW_READER_ASSETS` and `FLOW_READER_SERVER` unset to use the committed reader. Set `S="$CHECKOUT/.omp/skills/verify-vstack/scripts"` and `E="$VERIFY_RUN_DIR/design"`. Create `E` and `E/captures` as new evidence directories outside the checkout. Pass your executing session and agent as `SESSION` and `AGENT`. The driver runs a separate Local Flow host and headless Chromium, never the user's tab or Tern window.

Step `flow-page-design-capture`: Preview and claim each ordinary journey separately. For each of `questions`, `history`, `overview`, `menus`, `states`, and `tasks`, set `group` to its name and run:

```sh
bun "$S/flow-reader-capture.ts" "$E/captures/$group" "$SESSION" "$AGENT" "$group"
```

For `results`, split the [proof map](#proof-map) into ordinary batches. Set `FLOW_READER_CASE` to the comma-separated fixture names without the group prefix. Give each batch a new output directory. For example:

```sh
FLOW_READER_CASE=background,topic,summary bun "$S/flow-reader-capture.ts" "$E/captures/results-1" "$SESSION" "$AGENT" results
```

The driver sets each viewport, opens the fixture's live URL, and uses the reader's controls in both themes. It checks the visible view and the folds, menus, dialogs, rows, and text the case requires. A failed state check stops that capture.

For every fixture and theme in the map:

1. Read the viewport and full-page WebPs alongside the ARIA snapshot. Confirm the actual state and counts against the fixture. `commands.jsonl` records the CLI inputs. The driver's [Stage cases](../scripts/flow-reader-stage-cases.ts) and [Result and state cases](../scripts/flow-reader-cases.ts) define the browser actions and stored-time edits. `actions.jsonl` records the state checks that passed. Require `verified before capture` for that case.
2. Check the theme, viewport, and coordinates in the capture JSON. Inspect the bar, Catch-up, rows, cards, controls, and any figures for clipping or overlap. Check figure content, placement, and captions. Report missing captures, browser errors, overflow, and unresolved states by fixture and theme.
3. For `menus/narrow`, check the back arrow, truncated Flow name, waiting count of 2, and the three menu icons. The driver opens and closes Stages, Contents, and Reader before capture. Require `verified after capture` in the action log. It confirms that the back arrow opened All tasks and showed its heading.

Retain both WebPs, ARIA, capture JSON, logs, and the isolated host stop receipt for each run.

The driver uses local HTTP adapter fixtures for observations. For loading and unreadable states, it serves the unmodified shipped bootstrap and delays or refuses its read request. For host loss and Quiz failure, it aborts only the relevant loopback request. For a waiting update, it changes the generation in the loopback response while session storage is full. The stalled All tasks fixture sets the isolated stored-revision clock and opens the row with a pointer. This proves the aged state, not elapsed wall time. Keep these controls separate from normal authoring. Do not change the page's DOM or application state to create a view.

## Check the reader and publishing rules

Step `flow-page-design-tokens`: Inspect the captures and computed browser evidence for the Flow page and All tasks in both themes. Check actual rendered IosevkaTerm faces, 18/24 title, 14/20 body, 12/16 meta, 32 px gutters at 880 px, the 4/8/12/16/32 spacing scale, 14 px indent, 36 px bar, 28 px row, 16 px card padding, 8 px radius, and 2 px focus ring without reflow. Check Base, Mantle, and the three text levels. Check peach waiting, blue working, green done, red unresolved, yellow pick, teal reading, mauve agent decision or recommendation, and grey inactive. State color belongs on the dot and state text uses secondary ink. Check the 14 px choice key, textual tags, and normal, off, and quiet buttons.

Step `flow-page-design-removals`: Check each removal against its replacement in the table below. Use the browser and ARIA, not a search of the source or a screenshot alone. Select text on a Result and verify it offers no comment action. Old comment rows remain history in `show`, never reader UI.

| Remove | Read instead |
|---|---|
| Now, Recommendation, and After you answer labels on the question | The lead, Why line, and footer |
| Description paragraph in the question body | Details for the comparison's supporting text |
| Side figure and option previews by choices | One deciding Pele figure before choices. Extra figures in Details |
| All earlier entries open | Earlier in this Stage, closed by default |
| Masthead and large Stage heading | Goal, Now, Next |
| Question and Stage chips | Needs-you pill and Stages |
| Overview All Stages and duplicate Topics lists | Stages and one Topics view |
| Map and its tab strip | Path on Overview and the ticket map next to Progress |
| Separate Progress and observation folds | One Progress disclosure with separate provenance |
| Context and related notes | Sources on the entry |
| Jump dialog | Contents on `g` |
| Key legend and theme footer | Reader menu |
| Second revision header | One revision meta line |
| Reader comments, selection comments, and Copy feedback | Answer in the omp picker |
| Source beside inline figure | Source in the enlarged figure |
| Blocker hidden in Progress | Needs you or its linked waiting question, counted once |
| Multiple row styles and hairlines | One row style with a second line when needed |

Step `flow-page-design-publishing`: For `questions/reask`, `questions/complex`, and `questions/folds`, compare each submitted question with the assembled question and picker labels. Verify that they present the same decision. Check the ten [plain-question rules](../../../../plugin/skills/flow-page/references/reader-needs.md#ten-rules-for-a-plain-question), including the uncounted writing checks. Run `bun test --timeout 30000 tests/flow-page-plain-questions.test.ts tests/flow-page-validation.test.ts`. Keep the CLI evidence for accepted input and atomic refusal. Those tests prove the countable rules and no write on refusal, not editorial quality.

## Proof map

The driver sets the viewport in CSS pixels. Check each fixture separately in both themes, Mocha for Dark and Latte for Light. When a row lists several fixtures, the first name gives the group for the whole row.

| Group and fixture | Viewport | Themes | What to check |
|---|---|---|---|
| `questions/reask` | 880×1100 | Both | One open re-ask with Earlier and Later closed |
| `questions/complex` | 880×1100 | Both | Bigger decision, deciding figure, and source count |
| `questions/three-choices` | 880×1100 | Both | Three choices, no figure, and Later count |
| `questions/old-open` | 880×1100 | Both | Old Flow Q5 reconstructed as an open question |
| `questions/answered` | 880×1100 | Both | Old Flow Q7 open with its answer retained in the card |
| `questions/folds` | 880×1221 | Both | Details, Why I am asking you, and Sources open |
| `questions/earlier-later` | 880×1540 | Both | Earlier and Later open, including Assumed picks |
| `questions/enlarged` | 880×720 | Both | Enlarged figure, description, Fit, zoom steps, and Source |
| `questions/no-recommendation` | 880×1072 | Both | Reason for no recommendation |
| `history/finished` | 880×1100 | Both | Finished Stage with historical rounds and Summary |
| `history/pick`, `reading`, `ambiguous`, `words`, `cancelled`, `timed-out`, `empty`, `headless`, `asked-again`, `retired`, `reading-corrected`, `reopened` | 880×1132 | Both | One opened row per answer state |
| `history/corrected`, `replacement` | 880×384 | Both | Correction notices on the corrected and replacement Results |
| `history/focus`, `current`, `long-title-history`, `long-title` | 880×1072 | Both | Keyboard focus, current row, and long old title in the row and full question |
| `overview/return` | 880×1100 | Both | Return visit, Needs you, Decided, and closed Progress |
| `overview/old` | 880×1100 | Both | Old Flow with Decided grouped and the first group open |
| `overview/expanded`, `open-wait`, `more-changes`, `more-decisions` | 880×1320 | Both | Open blocker question, capped changes and remainder, merged Progress, ticket map, questions, and Assumed picks |
| `overview/progress-not-seen`, `progress-not-set-up`, `progress-unreadable` | 880×1320 | Both | Progress distinguishes unseen, unconfigured, and unreadable observations |
| `overview/progress-task-active`, `progress-task-skipped`, `progress-task-inapplicable` | 880×1320 | Both | Progress shows each recorded task state |
| `menus/contents` | 880×1100 | Both | Current and waiting rows |
| `menus/stages` | 880×1100 | Both | Waiting, working, and finished Stages |
| `menus/editorial-stages`, `editorial-contents`, `reader` | 880×988 | Both | Stages, Contents, and Reader open separately |
| `menus/narrow` | 400×988 | Both | Narrow bar and return to All tasks |
| `results/background`, `topic`, `summary` | 880×916 | Both | Background, Topic note, and Summary each open |
| `results/document` | 880×1020 | Both | Document sections, revisions, citations, and Sources open |
| `results/table`, `table-empty` | 880×812 | Both | Active filter, 3 of 4 rows, then 0 of 4 rows |
| `results/comparison`, `comparison-tie`, `comparison-inconclusive` | 880×812 | Both | Chosen, tied, and inconclusive Comparison outcomes |
| `results/metrics`, `metrics-better`, `metrics-no-difference`, `metrics-inconclusive` | 880×1136 | Both | Worse, better, no measurable difference, and inconclusive Metrics outcomes |
| `results/quiz`, `quiz-wrong`, `quiz-empty`, `quiz-pending`, `quiz-host-offline`, `quiz-no-storage` | 880×1136 | Both | Correct, wrong, and empty Quiz answers, pending sync, unavailable host, and unavailable storage |
| `results/demo`, `demo-open` | 880×1136 | Both | Demo folded and open |
| `results/code`, `timeline`, `timeline-noted`, `timeline-unknown`, `ledger` | 880×1024 | Both | Code, Timeline statuses, and Ledger |
| `results/review`, `review-blocked`, `review-unavailable`, `cards` | 880×1320 | Both | Review outcomes and Cards |
| `results/prototype`, `prototype-offline`, `attachments` | 880×1320 | Both | Online and unavailable Prototype, captured and missing media |
| `states/loading`, `unreadable`, `host-stopped`, `update-waiting` | 880×2124 | Both | Loading, unreadable Flow, stopped host, and waiting update |
| `states/answer`, `answer-next`, `answer-pill`, `answer-n` | 880×2124 | Both | Arriving answer and next question via Next, the pill, and `n` |
| `states/blocker`, `closed`, `empty-stage`, `topics`, `retained` | 880×2124 | Both | Blocker, closed Flow, empty Stage, Topic notes, and retained Stage order |
| `tasks/list` | 880×1100 | Both | All tasks groups, oldest item, counts, and quiet fold |
| `tasks/draft` | 880×1100 | Both | Nothing needs you, latest Result, and other-tasks pill |
| `tasks/open-wait`, `stalled`, `more`, `empty` | 880×860 | Both | Waiting detail with Catch-up, stalled detail, quiet remainder, and empty list |
