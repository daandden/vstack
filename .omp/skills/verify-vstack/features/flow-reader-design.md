# Compare the shipped Flow reader with the Design baseline

Use this branch of [Flow page verification](flow-page.md#shipped-reader-design) for the [72 approved screens](https://github.com/daandden/vstack/issues/753). The [screen list](../scripts/flow-reader-screens.json) gives each screen's number, viewport, theme and SHA-256.

## Compare numbered screens

Start with Doctor. Run from `CHECKOUT` with the locked dependencies and Playwright Chromium installed. Unset `FLOW_READER_ASSETS` and `FLOW_READER_SERVER`. Set `S="$CHECKOUT/.omp/skills/verify-vstack/scripts"` and `E="$VERIFY_RUN_DIR/design"`. Create `E` outside the checkout. Pass your executing session and agent as `SESSION` and `AGENT`.

Follow [Use a Design baseline](../../../../plugin/skills/doop/references/use-design-baseline.md). Before Verify, copy the selected files to `.design-baseline/` and declare `.design-baseline` as a worktree input. The Verifier must unset `VSTACK_DESIGN_BASELINES` and use only the checkout copy. For author checks you can set `VSTACK_DESIGN_BASELINES` to the Standard store instead.

Step `flow-reader-design-compare`: Preview and claim the journey. Give the driver a new evidence directory and the screen numbers to prove. For example:

```sh
bun "$S/flow-reader-capture.ts" "$E/code" "$SESSION" "$AGENT" compare 60
```

Replace `60` with space-separated numbers, `72 --part "Just opened"` for one named state, or `all` for the whole design. The driver checks each selected file before use. A missing or changed file blocks proof. Never use another export or the live canvas. Chromium renders the approved HTML offline and opens the shipped page on an isolated Local Flow host.

Read `comparison.json` and the paired lossless WebPs, ARIA snapshots, measurements and `*-findings.json` files. Check the full screen and the first 880 by 1000 px of each wide screen. Screen 72 compares each state inside its own frame. Keep `commands.jsonl` with the host stop receipt. Report findings by screen and state. Only `passed` counts. A missing fixture or a failed state check is `not proved` with a reason. Either findings or gaps give a nonzero exit.

Check text, reading order, colour meanings, text sizes and block positions. Ignore font smoothing and moves of at most 2 CSS px. For diagrams check the frame, caption, words, sizes and paints, not box positions. Inspect the pictures for details that browser measurements miss, such as clipped text, swapped arrow colours, or another icon or arrowhead. Prove behaviour separately.

Screen 06 uses captured images for the three proposals. The driver compares each image's position and size. Check the words, system font, icons, and colours inside each image by eye against the agreed screen.

To add a fixture, follow [screen 60](../scripts/flow-reader-fixtures.ts). Register a `ScreenFixture` under its number in `fixtures`, or its exact screen 72 label in `pageStates`. Create the Flow with the CLI helpers. Return its `url`, user actions in `act` and a `check` that waits for the visible state. For diagrams give `diagram.agreed` and `diagram.reader` frame selectors without captions. Wrap a command in `at` to record it on a past day. For a record that today's commands refuse, wrap it in `inEarlierRelease`, which runs the pinned earlier release from Git history. Then continue with today's commands. You may interrupt the connection in `beforeOpen`. Never edit the store, the DOM or browser state.

## Capture for separate behaviour checks

These earlier cases support the token, removal and publishing checks below. They do not replace the comparison. Create `E/captures` as a new directory. The `results/attachments` fixture needs FFmpeg with `libx264`. Preview and claim each ordinary journey separately. For each of `questions`, `history`, `overview`, `menus`, and `states`, set `group` to its name and run:

```sh
bun "$S/flow-reader-capture.ts" "$E/captures/$group" "$SESSION" "$AGENT" "$group"
```

For `results`, split the [proof map](#proof-map) into ordinary batches. Set `FLOW_READER_CASE` to the comma-separated fixture names without the group prefix. Give each batch a new output directory. For example:

```sh
FLOW_READER_CASE=background,topic,summary bun "$S/flow-reader-capture.ts" "$E/captures/results-1" "$SESSION" "$AGENT" results
```

The driver sets each viewport, opens the fixture's live URL, and uses the reader's controls in both themes. It checks the visible view and the folds, menus, dialogs, rows, and text the case requires. A failed state check stops that capture.

For every fixture and theme in the map:

1. Read the viewport and full-page WebPs alongside the ARIA snapshot. Confirm the actual state and counts against the fixture. `commands.jsonl` records the CLI inputs. The driver's [Stage cases](../scripts/flow-reader-stage-cases.ts) and [Result and state cases](../scripts/flow-reader-cases.ts) define the browser actions. `actions.jsonl` records the state checks that passed. Require `verified before capture` for that case.
2. Check the theme, viewport, and coordinates in the capture JSON. Inspect the bar, Catch-up, rows, cards, controls, and any figures for clipping or overlap. Check figure content, placement, and captions. Report missing captures, browser errors, overflow, and unresolved states by fixture and theme.
3. For `menus/narrow`, check the Flow name, waiting count of 2, and the three menu icons. The driver opens and closes Stages, Contents, and Reader before capture.

Retain both WebPs, ARIA, capture JSON, logs, and the isolated host stop receipt for each run.

The driver uses local HTTP adapter fixtures for observations. For loading and unreadable states, it serves the unmodified shipped bootstrap and delays or refuses its read request. For host loss, it aborts only the relevant loopback request. For a waiting update, it changes the generation in the loopback response while session storage is full. Keep these controls separate from normal authoring. Do not change the page's DOM or application state to create a view.

## Check the reader and publishing rules

Step `flow-page-design-tokens`: Inspect the captures and computed browser evidence for the Flow page in both themes. Check actual rendered IosevkaTerm faces, 18/24 title, 14/20 body, 12/16 meta, 24 px gutters at 880 px and 12 px at 400 px, the 4/8/12/16/32 spacing scale, 14 px indent, 36 px bar, 28 px row, 14 px top and 16 px side and bottom card padding at 880 px, 8 px radius, and 2 px focus ring without reflow. Check Base, Mantle, and the three text levels. Check peach waiting, blue working, green done, red unresolved, yellow pick, teal reading, mauve agent decision or recommendation, and grey inactive. State color belongs on the dot and state text uses secondary ink. Check the 20 by 18 px choice key, textual tags, and normal, off, and quiet buttons.

Step `flow-page-design-removals`: Check each removal against its replacement in the table below. Use the browser and ARIA, not a search of the source or a screenshot alone. Select text on a Result and verify it offers no comment action. Old comment rows remain history in `show`, never reader UI.

| Remove | Read instead |
|---|---|
| All tasks page and the count of other Flows | The current Flow only. An old link answers "not found" |
| Path line, Next and the waiting time | Goal, status line and Where it stands |
| Table sorting, search, filters and reset | Tables in their recorded order |
| Quiz answer controls | The picker, and saved grades on the page |
| Enlarge button | Click the figure |
| Why line, picker footer and As-today tag | Recommendation and its reason in the option |
| Details, Why and Sources under a question | Full explanation with Today facts, Term notes and links |
| Separate list of option effects | Figures before the choices and previews inside their options |
| All earlier entries open | Earlier in this Stage, closed by default |
| Masthead and large Stage heading | Recorded goal and one status line |
| Question and Stage chips | Needs-you pill and Stages |
| Overview All Stages and duplicate Topics lists | Stages and one Topics view |
| Map and its tab strip | Ticket map or rows in Where it stands |
| Separate Progress and observation folds | One Progress disclosure with separate provenance, opened from Contents or a link |
| Folded question references | Links at the end of the explanation |
| Jump dialog | Contents on `g` |
| Key legend and theme footer | Reader menu |
| Second revision header | One revision meta line |
| Reader comments, selection comments, and Copy feedback | Answers in the picker only |
| Source beside inline figure | Source in the enlarged figure |
| Needs you list on the Overview | Status line link and the Needs you pill, counted once |
| Multiple row styles and hairlines | One row style with a second line when needed |

Step `flow-page-design-publishing`: For `questions/reask`, `questions/complex`, and `questions/explanation`, compare each submitted question with the assembled question and picker labels. Verify that they present the same decision. Check the ten [plain-question rules](../../../../plugin/skills/flow-page/references/reader-needs.md#ten-rules-for-a-plain-question), including the uncounted writing checks. Run `bun test --timeout 30000 tests/flow-page-plain-questions.test.ts tests/flow-page-validation.test.ts`. Keep the CLI evidence for accepted input and atomic refusal. Those tests prove the countable rules and no write on refusal, not editorial quality.

## Proof map

The driver sets the viewport in CSS pixels. Check each fixture separately in both themes, Mocha for Dark and Latte for Light. When a row lists several fixtures, the first name gives the group for the whole row.

| Group and fixture | Viewport | Themes | What to check |
|---|---|---|---|
| `questions/reask` | 880×1100 | Both | One open re-ask with Earlier and Later closed |
| `questions/complex` | 880×1100 | Both | Bigger decision, deciding figure, and Today facts |
| `questions/three-choices` | 880×1100 | Both | Three choices, no figure, and Later count |
| `questions/old-open` | 880×1100 | Both | Old Flow Q5 reconstructed as an open question |
| `questions/answered` | 880×1100 | Both | Old Flow Q7 open with its answer retained in the card |
| `questions/explanation` | 880×1221 | Both | Visible facts, terms, links and earlier answers |
| `questions/earlier-later` | 880×1540 | Both | Earlier and Later open, including Assumed picks |
| `questions/enlarged` | 880×720 | Both | Enlarged figure, description, click to zoom and back, and Source |
| `questions/no-recommendation` | 880×1072 | Both | Reason for no recommendation |
| `history/finished` | 880×1100 | Both | Finished Stage with historical rounds and Summary |
| `history/pick`, `reading`, `ambiguous`, `words`, `cancelled`, `timed-out`, `empty`, `headless`, `asked-again`, `retired`, `reading-corrected`, `reopened` | 880×1132 | Both | One opened row per answer state |
| `history/corrected`, `replacement` | 880×384 | Both | Correction notices on the corrected and replacement Results |
| `history/focus`, `current`, `long-title-history`, `long-title` | 880×1072 | Both | Keyboard focus, current row, and long old title in the row and full question |
| `overview/return` | 880×1100 | Both | Return visit with a revised Result and a new Topic note, and no Progress |
| `overview/old` | 880×1100 | Both | Old shipped Flow with one Decided row per Stage and the first one open |
| `overview/expanded` | 880×1320 | Both | Waiting question in the status line, ticket rows, four changes, agent decisions, and Progress open |
| `overview/progress-not-seen`, `progress-not-set-up`, `progress-unreadable` | 880×1320 | Both | Progress distinguishes unseen, unconfigured, and unreadable observations |
| `overview/progress-task-active`, `progress-task-skipped`, `progress-task-inapplicable` | 880×1320 | Both | Progress shows each recorded task state |
| `menus/contents` | 880×1100 | Both | Current row, open round, and answers |
| `menus/stages` | 880×1100 | Both | All Stages from oldest to newest with results and states |
| `menus/editorial-stages`, `editorial-contents`, `reader` | 880×988 | Both | Stages, Contents, and Reader open separately |
| `menus/narrow` | 400×988 | Both | Narrow bar and menus |
| `results/background`, `topic`, `summary` | 880×916 | Both | Background, Topic note, and Summary each open |
| `results/document` | 880×1020 | Both | The whole Document with its sections, citations, and Sources |
| `results/table` | 880×812 | Both | Four rows in recorded order with stable links and no table controls |
| `results/comparison`, `comparison-tie`, `comparison-inconclusive` | 880×812 | Both | Chosen, tied, and inconclusive Comparison outcomes |
| `results/metrics`, `metrics-better`, `metrics-no-difference`, `metrics-inconclusive` | 880×1136 | Both | Worse, better, no measurable difference, and inconclusive Metrics outcomes |
| `results/quiz`, `quiz-wrong`, `quiz-empty` | 880×1136 | Both | Saved correct and wrong answers and an unanswered optional quiz. Compare screens 69 and 70 for the changed grade and the open picker. |
| `results/demo`, `demo-open` | 880×1136 | Both | Demo folded and open |
| `results/code`, `timeline`, `timeline-noted`, `timeline-unknown`, `ledger` | 880×1024 | Both | Code, Timeline statuses, and Ledger |
| `results/review`, `review-blocked`, `review-unavailable`, `cards` | 880×1320 | Both | Review outcomes and Cards |
| `results/prototype`, `prototype-offline`, `attachments` | 880×1320 | Both | Online and unavailable Prototype, captured and missing media |
| `states/loading`, `unreadable`, `host-stopped`, `update-waiting` | 880×2124 | Both | Loading, unreadable Flow, stopped host, and waiting update |
| `states/answer`, `answer-pill`, `answer-n` | 880×2124 | Both | Arriving answer and next question via the pill and `n` |
| `states/blocker`, `closed`, `empty-stage`, `topics`, `retained` | 880×2124 | Both | Blocker, closed Flow, empty Stage, Topic notes, and retained Stage order |
