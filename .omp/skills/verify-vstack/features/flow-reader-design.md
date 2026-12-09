# Verify the shipped Flow reader against its Design baseline

Use this branch of [Flow page verification](flow-page.md) for #690 and #703. The [proof map](#proof-map) identifies the approved `.fig` frames. A comparison counts once per node, after you inspect every named fixture for that node. Keep the opposite theme as token evidence when the map does not approve a frame for it.

## Fetch and render

Start with Doctor. Run the commands from `CHECKOUT` with the locked dependencies and repository Playwright Chromium installed. The recipe uses PikPak CLI, OpenPencil CLI in file mode, Node.js, ImageMagick, and FFmpeg. Keep `FLOW_READER_ASSETS` and `FLOW_READER_SERVER` unset. Use the committed reader shipment. Set `S="$CHECKOUT/.omp/skills/verify-vstack/scripts"` and `E="$VERIFY_RUN_DIR/design"`. Create `E`, `E/exports`, and `E/captures` as new evidence directories. Pass your executing session and agent to the capture driver. It runs a separate Local Flow host and Playwright Chromium, never the user's tab or Tern window.

Step `design-baseline`: Read the [open-pencil Utility fetch contract](../../../../plugin/skills/open-pencil/references/fetch-design-baseline.md). Claim the exact remote use under the delivery ledger before the download. Fetch with `bash "$S/flow-reader-baseline.sh" "$E/agreed.fig"`. The default requires a privately supplied `PIKPAK_TOKEN` in the process environment. If the user has explicitly authorized the saved login for this file and this run, add `--approved-saved-login`. Stage 5 questions 23 and 24 of `flow-page-ui-rewrite-8e03a6` grant that narrow exception for the #690 implementation run. The flag is not consent and does not change the project's token rule. The helper checks the full digest. A missing token, login or download failure, or digest mismatch stops the branch. Retain the diagnostic. Use neither cached baseline bytes nor the live document as a substitute.

Step `flow-page-design-fetch-stops`: Exercise the missing-credential branch with `env -u PIKPAK_TOKEN bash "$S/flow-reader-baseline.sh" "$E/no-credential.fig"`. Exercise the wrong-byte branch with a local command-boundary stand-in for `pikpak` on a disposable `PATH`. Give that process a dummy `PIKPAK_TOKEN`, make the stand-in accept only `download VP7pXWuiLQ4stlvw3Gox2c0Wo2 -o <path>`, and have it write known wrong bytes. Neither negative case contacts a provider. Require exit 1, the step and file ID, both complete hashes for the mismatch, and no final `.fig` in either case. These checks do not replace the authorized positive download.

Step `flow-page-design-render`: Use OpenPencil in file mode. Point `FLOW_READER_FONT_DIR` at the three local face files named by `flow-reader-fonts.mjs`. Leave global font configuration alone. OpenPencil loads the faces in that process and runs with `--font-policy strict`. Use the renderer with exact IDs, for example:

```sh
bash "$S/flow-reader-render.sh" "$E/agreed.fig" "$E/exports/questions" \
	115860862:7022 115860862:9949 115860862:6853 115860862:10092 115860862:30268
```

Partition the map into ordinary render groups. Save the commands and logs, including any missing face or render failure. Inspect each PNG's original dimensions before using it. Do not rescale it. Each reference sheet also gets an export, but none gets a screen comparison credit.

## Capture and compare

Step `flow-page-design-capture`: Preview and claim ordinary journeys individually. Run `bun "$S/flow-reader-capture.ts" "$E/captures/<group>" "$SESSION" "$AGENT" <group>` for `questions`, `history`, `overview`, `menus`, `states`, and `tasks`. For `results`, set `FLOW_READER_CASE` to comma-separated names from the map and use a fresh `"$E/captures/results-<batch>"` per command. Keep each batch ordinary. The driver starts at the map viewport, reads the shipped reader at the fixture's live URL, uses the reader's controls, and captures each case in both themes. Retain the viewport WebP, full-page WebP, ARIA, action log, coordinates, and isolated host stop receipt. Name unresolved captures instead of counting them.

The driver uses the local HTTP adapter fixtures for observations. For loading and unreadable, it serves the unmodified shipped bootstrap and delays or refuses its read request. For host loss and Quiz failure, it aborts only the relevant loopback request. For a waiting update, it changes the generation in the loopback response while session storage is full. The stalled All tasks example uses the existing isolated stored-revision clock fixture, then opens the row with the keyboard. This proves the aged state, not an hour of wall-clock observation. Keep these controls separate from normal authoring. Do not change the page's DOM or application state to create a view.

Step `flow-page-design-compare`: Run `bun "$S/flow-reader-compare.ts" "$E/exports" "$E/captures" "$E/comparisons"`. The index binds the exact-node export, matching viewport capture, ARIA, coordinates, and diagnostic image difference. An index with no missing inputs is not a visual pass. Review and grade each screen row:

1. Confirm the theme, viewport, real state, and counts. Use comparable content through supported authoring and reader controls. If the public contract cannot reproduce editorial content, identify the exact missing field or state and what remains comparable.
2. Compare each owned region at its original position. Record the observed bar, Catch-up, row, card, and control geometry. Use equal-size crops at their original coordinates if needed. Do not shift or resize either image. Never certify an editorial composite as one live screen. Compare each named public state separately and record where editorial labels or preceding examples account for an offset.
3. Record live Pele diagram size differences from the baseline's embedded bitmap separately. Check the graph semantics, placement, captions, and enlargement. Keep Pele's intrinsic drawing size. Record glyph rasterization separately. Neither difference excuses a real layout, focus, or interaction defect outside the rendered image.
4. Pass a screen comparison only after all named public states and the owned geometry and behavior agree within those limits. Record unresolved differences per node. A raw pixel match, a color sample, or a plausible screenshot is not the criterion.

For the Q26 selection, compare the three menu states on `115860862:15945` independently. Compare the narrow bar as a fourth region of that node, not a separate screen. The comparison crops the 400×36 region at (448, 308) in the exact-node export and at (0, 0) in the 400×988 browser capture. Check the back arrow, truncated Flow name, waiting count, and three menu icons in the crop. Confirm the back arrow leads to All tasks and the menus open from the narrow bar.

Step `flow-page-design-tokens`: Compare the Design system sheet with the rendered reader and All tasks in both themes. Check actual rendered IosevkaTerm faces, 18/24 title, 14/20 body, 12/16 meta, 32 px gutters at 880 px, the 4/8/12/16/32 spacing scale, 14 px indent, 36 px bar, 28 px row, 16 px card padding, 8 px radius, and 2 px focus ring without reflow. Check Base, Mantle, and the three text levels. Check peach waiting, blue working, green done, red unresolved, yellow pick, teal reading, mauve agent decision or recommendation, and grey inactive. State color belongs on the dot and state text uses secondary ink. Check the 14 px choice key, textual tags, and normal, off, and quiet buttons. Use computed browser evidence and inspect the captures. Apply the same checks to opposite-theme and other unapproved views without counting them as design matches.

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

Step `flow-page-design-publishing`: Compare the Before and after and Rules sheets with 7022, 9949, 6853, 10092, and 13313. Verify that the rewrite keeps the same decision. Check the ten [plain-question rules](../../../../plugin/skills/flow-page/references/reader-needs.md#ten-rules-for-a-plain-question), including the uncounted writing checks, against the assembled questions and picker labels. Run `bun test --timeout 30000 tests/flow-page-plain-questions.test.ts tests/flow-page-validation.test.ts`. Keep the CLI evidence for accepted input and atomic refusal. Those tests prove the countable rules and no write on refusal, not editorial quality. These two sheets have no screen comparison credit.

## Proof map

The node column uses exact OpenPencil IDs. `Mocha` means Dark and `Latte` means Light. A sheet with multiple editorial states uses each listed capture independently. The largest dimension is the frame's own height, not a directive to scroll or change the content to fit.

| Node | Frame and check | Group and fixture | Viewport | Theme |
|---|---|---|---|---|
| `115860862:7022` | A question needs you: one open re-ask, earlier and later closed | `questions/reask` | 880×1100 | Mocha |
| `115860862:5194` | Flow overview: return visit, Needs you, Decided and closed Progress | `overview/return` | 880×1100 | Mocha |
| `115860862:5315` | All tasks: groups, oldest item, counts and quiet fold | `tasks/list` | 880×1100 | Mocha |
| `115860862:5385` | Nothing needs you: latest Result and other-tasks pill | `tasks/draft` | 880×1100 | Mocha |
| `115860862:7165` | Contents: current and waiting rows | `menus/contents` | 880×1100 | Mocha |
| `115860862:7333` | Stages: waiting, working and finished | `menus/stages` | 880×1100 | Mocha |
| `115860862:9949` | A question needs you: one open re-ask, earlier and later closed | `questions/reask` | 880×1100 | Latte |
| `115860862:6853` | A complex question: bigger decision, deciding figure and source count | `questions/complex` | 880×1100 | Mocha |
| `115860862:10092` | A complex question: bigger decision, deciding figure and source count | `questions/complex` | 880×1100 | Latte |
| `115860862:30268` | A question with three choices: no figure, later count | `questions/three-choices` | 880×1100 | Mocha |
| `115860862:41967` | Flow overview: return visit, Needs you, Decided and closed Progress | `overview/return` | 880×1100 | Latte |
| `115860862:42124` | All tasks: groups, oldest item, counts and quiet fold | `tasks/list` | 880×1100 | Latte |
| `115860862:53395` | Contents: current and waiting rows | `menus/contents` | 880×1100 | Latte |
| `115860862:59232` | Stages: waiting, working and finished | `menus/stages` | 880×1100 | Latte |
| `115860862:6466` | Design system: check tokens and type | Both themes of all screen groups and keyboard focus | 1200×1684 sheet | Mocha sheet, both browser themes |
| `115860862:7525` | Before and after: screen and publishing proof | `questions/reask`, publishing checks | 1760×1022 sheet | Mocha |
| `115860862:7635` | Rules agents follow: ten authoring rules and CLI refusals | `questions/reask`, `complex`, `folds` and publishing checks | 1240×852 sheet | Mocha |
| `115860862:5745` | What leaves: inspect each absence and replacement | Removals table using all screen groups | 1000×620 sheet | Mocha sheet, both browser themes |
| `115860862:8217` | Old Flow Overview: grouped Decided and first group open | `overview/old` | 880×1100 | Mocha |
| `115860862:8378` | Old Flow finished Stage: historical rounds and Summary | `history/finished` | 880×1100 | Mocha |
| `115860862:8566` | Old Flow Q5 as it would read when open: modern public reconstruction | `questions/old-open` | 880×1100 | Mocha |
| `115860862:8724` | Old Flow Q7 answered and opened: retained answer in the card | `questions/answered` | 880×1100 | Mocha |
| `115860862:13313` | A question with every fold open: Details, Why and Sources | `questions/folds` | 880×1221 | Mocha |
| `115860862:13451` | Every answer state: one opened row per example | `history/pick`, `reading`, `ambiguous`, `words`, `cancelled`, `timed-out`, `empty`, `headless`, `asked-again`, `retired`, `reading-corrected`, `reopened` | 880×1132 | Mocha |
| `115860862:13653` | Stage with earlier and later open, including Assumed picks | `questions/earlier-later` | 880×1540 | Mocha |
| `115860862:13878` | Background, Topic note and Summary, each opened | `results/background`, `topic`, `summary` | 880×916 | Mocha |
| `115860862:14650` | Overview later: opened blocker question, capped changes and remainder, merged Progress, ticket map, questions and Assumed picks | `overview/expanded`, `open-wait`, `more-changes`, `more-decisions` | 880×1320 | Mocha |
| `115860862:14924` | All tasks opened: waiting detail with Catch-up, stalled detail, quiet remainder and empty example | `tasks/open-wait`, `stalled`, `more`, `empty` | 880×860 | Mocha |
| `115860862:15059` | Document sections, revisions, citations and Sources open | `results/document` | 880×1020 | Mocha |
| `115860862:15187` | Table filter and empty filter, Comparison chosen, tied and inconclusive | `results/table`, `table-empty`, `comparison`, `comparison-tie`, `comparison-inconclusive` | 880×812 | Mocha |
| `115860862:15322` | Metrics outcomes, Quiz answer and unavailable storage/sync, Demo closed and open | `results/metrics`, `metrics-better`, `metrics-no-difference`, `metrics-inconclusive`, `quiz`, `quiz-wrong`, `quiz-empty`, `quiz-pending`, `quiz-host-offline`, `quiz-no-storage`, `demo`, `demo-open` | 880×1136 | Mocha |
| `115860862:15484` | Code, Timeline statuses, Ledger | `results/code`, `timeline`, `timeline-noted`, `timeline-unknown`, `ledger` | 880×1024 | Mocha |
| `115860862:15627` | Review outcomes, Cards, Prototype online and unavailable, captured and missing media | `results/review`, `review-blocked`, `review-unavailable`, `cards`, `prototype`, `prototype-offline`, `attachments` | 880×1320 | Mocha |
| `115860862:15814` | Corrections: corrected and replacement Results | `history/corrected`, `replacement` | 880×384 | Mocha |
| `115860862:15945` | Menus: independently open Stages, Contents, Reader; compare the narrow bar region at 400 px | `menus/editorial-stages`, `editorial-contents`, `reader`, `narrow` | 880×988 | Mocha |
| `115860862:16210` | Whole-page states: loading, unreadable, stopped host, update waiting, arriving answer, blocker, closed, empty Stage, Topics and retained order | `states/loading`, `unreadable`, `host-stopped`, `update-waiting`, `answer`, `blocker`, `closed`, `empty-stage`, `topics`, `retained` | 880×2124 | Mocha |
| `115860862:16382` | Enlarged figure: description, Fit, zoom steps and Source | `questions/enlarged` | 880×720 | Mocha |
| `115860862:16457` | Focus, current row, long old title and no recommendation | `history/focus`, `current`, `long-title`; `questions/no-recommendation` | 880×1072 | Mocha |
