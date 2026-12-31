# Cleanup window

The user types `/skill:vstack-clean [age]` in omp inside Tern. A pane titled `Clean up` opens as a split beside omp, shows the scan's progress, and lists expired old files unticked. The user ticks rows, confirms once, and sees the result of each row. The default age is `15d`. Only the user can start the skill, and it writes no Flow page.

## Sub-features

- `cleanup-window-open` the pane opens to the right of the omp pane that started it. The focus stays in omp, and a focus change never closes the pane.
- `cleanup-window-refuse` an invalid age, no Tern, or a plugin that is not ready gives a reason. No pane opens, nothing is scanned, and nothing is deleted.
- `cleanup-window-progress` a scan shows `Scanning`, the time since the start, and a progress row. A deletion shows `Deleting` and its own progress row.
- `cleanup-window-list` Old files shows what made each row, its project, age, and size, with the largest first and nothing ticked.
- `cleanup-window-keys` Up, Down, `j`, and `k` move. Space ticks. `a` ticks every row. Tab changes the list. `d` opens the confirm step, Enter confirms, Esc goes back, and `q` finishes. Each has a click: the row, its tick box, the key hints, the tabs, and the buttons.
- `cleanup-window-confirm` the confirm step lists every ticked row. Only its Delete starts a deletion. Enter does nothing in the list.
- `cleanup-window-result` Deleted shows deleted, skipped, partly deleted, failed, and unknown rows with reasons, and the head shows the space that was freed.
- `cleanup-window-kept` Kept groups kept and withheld rows by reason.
- `cleanup-window-status` the tab reads `working`, `waiting for you`, `finished`, or `failed`.
- `cleanup-window-failed-scan` a failed scan shows its error, with Finish as the only button.
- `cleanup-window-reopen` a start while a cleanup is open shows the same run with the same ticks, from any omp session, in one window beside the omp that asked. It names the age of the open list if the typed age differs.
- `cleanup-window-restart` a plugin reload and a restart of Tern's daemon bring the window back on the same run.
- `cleanup-window-killed-delete` a killed deletion process leaves `Unknown` on the row in progress. Rows that had not started stay ticked and need a new confirm.
- `cleanup-window-ended` the end of the omp session that started the run closes the list: a red tab dot, no tick boxes, and results that stay readable. A start from another session makes a new run. The list opens again if omp resumes the session under its id.

## How to get to it (user POV)

- Inside omp in Tern, type `/skill:vstack-clean`, or `/skill:vstack-clean 30d` for another age.
- `/vstack-clean` still opens the [Scratch cleanup popup](./vstack-clean.md). The two do not replace each other.

## Driving it with tern-verify

### Readiness

Step `cleanup-window-controls`: Run [Tern controls](../READINESS.md#tern-controls). Require the `vstack-clean` plugin to be `ready` with both a `popup` and a `window` block.

### Journey

Preconditions:

- Use the Tern baseline in `README.md` and the preconditions of the [popup recipe](./vstack-clean.md#journey): an isolated `TERN_VERIFY_HOME="$RUN/data/home"`, a short `RUN` path, the fixture `scripts/tern-clean-fixture.ts` in a supervised process, and `"$V" clear "$RUN"` before every key, click, or typed line.
- Export `VSTACK_DESIGN_BASELINES` as the directory that holds the approved files, or copy them to the checkout's ignored `.design-baseline/`. Their hashes are in `scripts/cleanup-design.ts`.
- `W='[data-surface="plugin.vstack-clean.window"]'` scopes every `ctl tree` read to this window.
- The fixture's lease holder is the witness for a start from the shell pane. In that pane run `PATH="$RUN/data/bin:$PATH" PI_SESSION_ID="$WITNESS" <absolute bun> "$CHECKOUT/plugin/skills/vstack-clean/scripts/cleanup-run.ts" --home "$TERN_VERIFY_HOME" start [--age <age>]`. This is the command of the skill with a fixture session. Step `cleanup-window-omp` proves the skill itself.

1. Step `cleanup-window-start`: Start a run from the shell pane. Require the `Clean up` pane beside the shell in `"$V" tern "$RUN" ls --json`, the focus still in the shell, five rows, `0 ticked`, and the tab name `waiting for you` in `ctl a11y`.
2. Step `cleanup-window-drive-keys`: Focus the pane. Drive each key that `cleanup-window-keys` names. Press Enter in the list and require no confirm step and no change on disk. Then repeat each action with a click. Require the same state.
3. Step `cleanup-window-design-list`: Tick two rows and run `bun "$SKILL_DIR/scripts/cleanup-design.ts" "$RUN" 4-old-files`. Press `d` and run it with `5-confirm`. Require exit 0 from both. Run `4-old-files` once over the open confirm step and require exit 1, which shows that the check can fail.
4. Step `cleanup-window-delete`: Go back. Write a new file into the session folder of `ids.SKIPPED`. Tick that row and two others, press `d`, then Enter. Focus the shell at once, because Tern clears the `finished` name when the user looks at the pane. Require the skipped row with its reason and the two deleted rows with their sizes. Compare the result with a file listing. Run `cleanup-design.ts` with `6-result` and require exit 0. The tab name is `finished`.
5. Step `cleanup-window-focus`: Focus the shell and require the pane to stay. Focus it again.
6. Step `cleanup-window-partial`: Write `remove` to `$RUN/data/fault` and the path of a row's file to `$RUN/data/fault-path`, then run `"$V" tern "$RUN" plugin reload` so that the window's process reads the fault. Require the same list with the same ticks. Delete that row and require `Partly deleted` with `Injected removal failure`. Remove both files.
7. Step `cleanup-window-finish`: Press `q`. Require the pane to close. Start again with `--age 400d`, run `cleanup-design.ts` with `10-nothing-to-decide`, and require exit 0 and the tab name `finished`. Click Finish.
8. Step `cleanup-window-close-during-delete`: Seed a `to-tickets` record with 20,000 old files. Start, tick only that row, confirm, and require `Deleting` and the tab name `working`. Close the pane with `"$V" tern "$RUN" close <pane>`. Require the folder to disappear afterwards.
9. Step `cleanup-window-scanning`: Seed enough old records that the scan takes more than a second. Start and require `Scanning`, `Started`, a progress label such as `12 of 300`, and the tab name `working` before the list appears.
10. Step `cleanup-window-failed-scan`: Move the fixture's Scratch aside and put a file at `$TERN_VERIFY_HOME/.vstack/tmp`. Start and require the scan's error, only the Finish button, and the tab name `failed`. Restore the folder.
11. Step `cleanup-window-refusals`: Unlink the plugin with `"$V" tern "$RUN" plugin unlink vstack-clean` and start. Require the reason that names `/skill:setup-vstack` and no new pane. Link the checkout's plugin again. Start with `--age soon` and require its refusal.
12. Step `cleanup-window-omp`: Save the replies `[{"tool":"bash","args":{"command":"bun \"$(realpath skill://vstack-clean/scripts/cleanup-run.ts)\" start","timeout":3600}},{"text":"done"}]`. Start `scripts/tern-omp.ts` on the shell pane in a supervised process. After the Message composer appears, type `/skill:vstack-clean` with `ctl type` and press Enter. Require the pane beside omp. In `omp-model-requests.jsonl`, require the tool result with the run's `message` and no delete proof. A proof starts with `WzEsWyJ`, as `snapshot` in a direct `clean.ts` listing shows. Tick a row, delete it, and require it gone from disk. Require the same `sqlite3 .dump` of the fixture's `flow.db` before and after.
13. Step `cleanup-window-user-only`: In the first model request of the previous step, require no `vstack-clean` in the system prompt's skill list. Then type `/vstack-clean` in the same omp and require the popup, not a skill turn.
14. Step `cleanup-window-reopen`: In a fresh run of the fixture, tick every row, untick one, and close the pane. Start again. Require the same run id in `$TERN_VERIFY_HOME/.vstack/clean/run.db`, the same rows, and the unticked row still unticked. Start with `--age 30d`. Require the message that names `15d` and Finish, and one `Clean up` pane.
15. Step `cleanup-window-restart`: Run `"$V" tern "$RUN" plugin reload`, then `"$V" restart "$RUN"`. After each, require the same run, rows, ticks, and cursor.
16. Step `cleanup-window-crash-delete`: Seed two `to-tickets` records with 20,000 old files each. Tick only those rows and confirm. While the window shows `Deleting`, note the pid of `cleanup-run.ts … delete` and run `"$V" restart "$RUN" --crash`. Require the same pid afterwards, both folders gone, and both rows in Deleted.
17. Step `cleanup-window-killed-delete`: Finish and seed two such records again. Start, tick both rows, confirm, and send SIGKILL to the `cleanup-run.ts … delete` process while the first row is in progress. Require `Unknown` for that row, the other folder untouched, and its row still ticked. Confirm it again and require it gone.
18. Step `cleanup-window-ended`: Tick a row and open the confirm step. Send SIGTERM to `holder`, the pid that the fixture printed, and focus the shell. Within 10 seconds require the confirm step closed and the tab name `failed`. Run `cleanup-design.ts` with `9-session-ended` and require exit 0, then with `4-old-files` and require exit 1. Press Space, `a`, `d`, and Enter and require no change in the record or on disk. Press Tab and require the earlier results.
19. Step `cleanup-window-replace`: Hold a lease for a second id: write the pid of a live process to `$TERN_VERIFY_HOME/.omp/fake-leases/<id>`. Start with `PI_SESSION_ID=<id>`. Require a new run and one `Clean up` pane.
20. Step `cleanup-window-scan-session-end`: In a fresh run with `tern-omp.ts`, seed 6,000 old records in separate projects and type the skill. While the window shows `Scanning`, close the omp pane. An omp that quits ends the scan with it. Require `The old file scan did not finish` and the badge `omp session ended`. Repeat in another run with SIGKILL on the omp process. The scan then runs to its end. Require its rows without tick boxes and the same badge.

## Proof

Step `cleanup-window-proof`: Keep the output of each `cleanup-design.ts` run, the `ctl a11y` tab names, the pane lists, `omp-model-requests.jsonl`, the file listings, and a `"$V" shot` per state. Put them outside `data/`. The comparison covers wording, order, and row shape. Look at the shots next to the approved files for spacing and color, which Tern's theme decides.

## Cleanup

Step `cleanup-window-cleanup`: Stop `tern-omp.ts` and the fixture process, then run `"$V" stop "$RUN"`. Require no process whose arguments name `RUN`.

## Gotchas

- `ctl tree` cuts a node's text after about 240 characters. Read rows and headings one by one.
- Omp asks the model for a composer prediction after a turn, and that request takes a scripted reply. Put a spare text reply after each turn that another turn follows.
- Tern runs the omp of a pane again after a daemon restart, with the real `HOME`. `tern-verify restart` refuses such a run, so prove a restart with the fixture's sessions.
- The real omp does not see the fixture's fake leases, so in step 12 the fixture's witness session is listed as old files too.
- The window's `follow` process reads the fault files when it starts. A fault written later needs a plugin reload.
- Tern draws a keycap in its own form, such as `Q` for `q`. The comparison ignores the case of keycaps.
- `cleanup-design.ts` replaces numbers with a placeholder but not singular words. Use counts of two or more.
