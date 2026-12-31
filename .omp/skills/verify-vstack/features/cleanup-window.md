# Cleanup window

The user types `/skill:vstack-clean [age]` in omp inside Tern. A pane titled `Clean up` opens as a split beside omp and shows the progress of the checkout scan and the old-file scan, which run side by side. When the checkout scan ends, the run deletes the proven safe checkouts and checks that they are gone. The window lists expired old files unticked, and it says why every other checkout stays. The user ticks old files, confirms once, and sees the result of each row. The default age is `15d`. Only the user can start the skill, and it writes no Flow page.

## Sub-features

- `cleanup-window-open` the pane opens to the right of the omp pane that started it. The focus stays in omp, and a focus change never closes the pane.
- `cleanup-window-refuse` an invalid age, no Tern, or a plugin that is not ready gives a reason. No pane opens, nothing is scanned, and nothing is deleted.
- `cleanup-window-progress` two running scans show `Scanning`, the time since the start, and a progress row each. A deletion shows `Deleting` and its own progress row. The safe checkouts have the row `Safe checkouts`.
- `cleanup-window-early` when the old-file listing is done first, its rows can be ticked and deleted while the checkout scan runs. Finish waits for both scans.
- `cleanup-window-safe` proven safe checkouts go without a tick after the checkout scan ended. One that changed in between is skipped with its reason. One whose removal the read-only pass cannot confirm is `Unknown`.
- `cleanup-window-checkouts` Checkouts lists leftover checkouts as `Not checked`, without a tick box.
- `cleanup-window-list` Old files shows what made each row, its project, age, and size, with the largest first and nothing ticked.
- `cleanup-window-keys` Up, Down, `j`, and `k` move. Space ticks. `a` ticks every row. Tab changes the list. `d` opens the confirm step, Enter confirms, Esc goes back, and `q` finishes. Each has a click: the row, its tick box, the key hints, the tabs, and the buttons.
- `cleanup-window-confirm` the confirm step lists every ticked row. Only its Delete starts a deletion. Enter does nothing in the list.
- `cleanup-window-result` Deleted shows deleted, skipped, partly deleted, failed, and unknown rows with reasons, and the head shows the space that was freed.
- `cleanup-window-kept` Kept has the groups `Commits found nowhere else` with branch names, `In use` with what uses the checkout, `Not safe to judge` with counts by reason, and `Old files`. Enter or a click opens and closes a group.
- `cleanup-window-status` the tab reads `working`, `waiting for you`, `finished`, or `failed`.
- `cleanup-window-failed-scan` a failed scan shows its error in its own list. The other list keeps working. With nothing to tick, Finish is the only button.
- `cleanup-window-reopen` a start while a cleanup is open shows the same run with the same ticks, from any omp session, in one window beside the omp that asked. It names the age of the open list if the typed age differs.
- `cleanup-window-restart` a plugin reload and a restart of Tern's daemon bring the window back on the same run.
- `cleanup-window-killed-delete` a killed deletion process leaves `Unknown` on the row in progress. Old file rows that had not started stay ticked and need a new confirm. Safe checkouts that had not started are `Skipped`.
- `cleanup-window-ended` the end of the omp session that started the run closes the list: a red tab dot, no tick boxes, and results that stay readable. A start from another session makes a new run. It also stops the deletion of safe checkouts. The list opens again if omp resumes the session under its id.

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
- `ovnfs` must be on PATH. The fixture starts its own ovnfs daemon under `$RUN/data/ov` and refuses one that is not empty. Its checkouts come from `tests/support/cleanup-checkouts.ts`, which names each case, and its JSON lists their paths under `checkouts`. `BASE="$TERN_VERIFY_HOME/.omp/wt"` holds the linked worktrees, and `REPO="$RUN/data/shop"` is their source.
- Two files in `$RUN/data/bin` stop a scan while they exist: `hold-checkouts` and `hold-old-files`.
- The fixture's lease holder is the witness for a start from the shell pane. In that pane run `PATH="$RUN/data/bin:$PATH" PI_SESSION_ID="$WITNESS" OVNFS_STATE="$RUN/data/ov/s" OVNFS_MOUNT="$RUN/data/ov/m" <absolute bun> "$CHECKOUT/plugin/skills/vstack-clean/scripts/cleanup-run.ts" --home "$TERN_VERIFY_HOME" start [--age <age>]`. This is the command of the skill with a fixture session. Step `cleanup-window-omp` proves the skill itself. Never start a run without the two `OVNFS` variables: they keep it away from the shared daemon.

1. Step `cleanup-window-start`: Create both hold files and start a run from the shell pane. Require the `Clean up` pane beside the shell in `"$V" tern "$RUN" ls --json`, the focus still in the shell, and the tab name `working` in `ctl a11y`. Wait until both progress rows show a count such as `2 of 17`, run `bun "$SKILL_DIR/scripts/cleanup-design.ts" "$RUN" 1-scanning`, and require exit 0. Require every safe checkout still on disk.
2. Step `cleanup-window-early-files`: Remove `hold-old-files`. Require the tab name `waiting for you`. Show Old files, tick two rows, run `cleanup-design.ts` with `4-old-files-while-scanning`, and require exit 0. Clear both ticks. Press `q` and require the pane to stay.
3. Step `cleanup-window-safe-checkouts`: Remove `hold-checkouts` and wait for the count of Kept. In Deleted, require both `checkouts.safe` rows as `Proven safe, went during the scan`, `late-edit` as skipped, and `came-back` as `Unknown`. On disk, require the two safe checkouts gone and every path of `checkouts.protected` present.
4. Step `cleanup-window-leftovers`: Show Checkouts. Require `half-done` and `only-notes` as `Not checked`, no button in their rows, and no change after Space.
5. Step `cleanup-window-design-kept`: Tick two rows in Old files, show Kept, run `cleanup-design.ts` with `7-kept`, and require exit 0. Press Enter and require the third checkout and all three branch names of `impl-516`. Press Enter again. Open and close a group with a click on `1 more`, on a heading, and on `Not safe to judge`. Clear both ticks.
6. Step `cleanup-window-drive-keys`: Show Old files with five rows and `0 ticked`. Drive each key that `cleanup-window-keys` names. Press Enter in the list and require no confirm step and no change on disk. Then repeat each action with a click. Require the same state.
7. Step `cleanup-window-design-list`: Tick two rows and run `cleanup-design.ts` with `4-old-files`. Press `d` and run it with `5-confirm`. Require exit 0 from both. Run `4-old-files` once over the open confirm step and require exit 1, which shows that the check can fail.
8. Step `cleanup-window-delete`: Go back and press `q`. Add two safe checkouts with `git -C "$REPO" worktree add -b feat/<name> "$BASE/<name>"`, start again without hold files, and wait for the count of Kept. Write a new file into the session folder of `ids.SKIPPED`. Tick that row and two others, press `d`, then Enter. Focus the shell at once, because Tern clears the `finished` name when the user looks at the pane. Require the skipped row with its reason and the two deleted rows with their sizes. Compare the result with a file listing. Run `cleanup-design.ts` with `6-result` and require exit 0. The tab name is `finished`.
9. Step `cleanup-window-focus`: Focus the shell and require the pane to stay. Focus it again.
10. Step `cleanup-window-partial`: Write `remove` to `$RUN/data/fault` and the path of a row's file to `$RUN/data/fault-path`, then run `"$V" tern "$RUN" plugin reload` so that the window's process reads the fault. Require the same list with the same ticks. Delete that row and require `Partly deleted` with `Injected removal failure`. Remove both files.
11. Step `cleanup-window-finish`: Press `q`. Require the pane to close. Remove the leftover checkouts: `git -C "$REPO" worktree remove --force` for both `checkouts.leftover` paths, and `ovnfs --state "$RUN/data/ov/s" --mount "$RUN/data/ov/m" rm --force omp-late-edit-bbbbbb`. Add three safe checkouts as before. Start again with `--age 400d`, run `cleanup-design.ts` with `10-nothing-to-decide`, and require exit 0, `3 proven safe checkouts were deleted.`, and the tab name `finished`. Click Finish.
12. Step `cleanup-window-close-during-delete`: Seed a `to-tickets` record with 20,000 old files. Start, tick only that row, confirm, and require `Deleting` and the tab name `working`. Close the pane with `"$V" tern "$RUN" close <pane>`. Require the folder to disappear afterwards. Start again, require the row in Deleted, and press `q`.
13. Step `cleanup-window-close-during-scan`: Add two safe checkouts, create `hold-checkouts`, and start. Close the pane while the checkout scan shows its count. Require both checkouts on disk. Remove the hold file and require both gone. Start again, require both in Deleted, and press `q`.
14. Step `cleanup-window-failed-scan`: Start with `VSTACK_CLEAN_WT_READER_WIDTH=0`. Require the checkout scan's error in Checkouts, the tab name `failed`, and a row in Old files that Space ticks. Press `q`. Move the fixture's Scratch aside and put a file at `$TERN_VERIFY_HOME/.vstack/tmp`. Start and require the error in Old files, the checkouts in Kept, and only the Finish button. Restore the folder.
15. Step `cleanup-window-refusals`: Unlink the plugin with `"$V" tern "$RUN" plugin unlink vstack-clean` and start. Require the reason that names `/skill:setup-vstack` and no new pane. Link the checkout's plugin again. Start with `--age soon` and require its refusal.
16. Step `cleanup-window-omp`: Save the replies `[{"tool":"bash","args":{"command":"bun \"$(realpath skill://vstack-clean/scripts/cleanup-run.ts)\" start","timeout":3600}},{"text":"done"}]`. Start `scripts/tern-omp.ts` on the shell pane in a supervised process. After the Message composer appears, type `/skill:vstack-clean` with `ctl type` and press Enter. Require the pane beside omp. In `omp-model-requests.jsonl`, require the tool result with the run's `message` and no delete proof. A proof starts with `WzEsWyJ`, as `snapshot` in a direct `clean.ts` listing shows, or with `v1:discovery:`. Require the four safe checkouts gone and every path of `checkouts.protected` present. Tick a row, delete it, and require it gone from disk. Require the same `sqlite3 .dump` of the fixture's `flow.db` before and after.
17. Step `cleanup-window-user-only`: In the first model request of the previous step, require no `vstack-clean` in the system prompt's skill list. Then type `/vstack-clean` in the same omp and require the popup, not a skill turn.
18. Step `cleanup-window-reopen`: In a fresh run of the fixture, wait for the count of Kept. In Old files, tick every row, untick one, and close the pane. Start again. Require the same run id in `$TERN_VERIFY_HOME/.vstack/clean/run.db`, the same rows, and the unticked row still unticked. Require that no checkout changed on disk after the first start. Start with `--age 30d`. Require the message that names `15d` and Finish, and one `Clean up` pane.
19. Step `cleanup-window-restart`: Run `"$V" tern "$RUN" plugin reload`, then `"$V" restart "$RUN"`. After each, require the same run, rows, ticks, and cursor.
20. Step `cleanup-window-crash-delete`: Seed two `to-tickets` records with 20,000 old files each. Tick only those rows and confirm. While the window shows `Deleting`, note the pid of `cleanup-run.ts … delete` and run `"$V" restart "$RUN" --crash`. Require the same pid afterwards, both folders gone, and both rows in Deleted.
21. Step `cleanup-window-killed-delete`: Finish and seed two such records again. Start, tick both rows, confirm, and send SIGKILL to the `cleanup-run.ts … delete` process while the first row is in progress. Require `Unknown` for that row, the other folder untouched, and its row still ticked. Confirm it again and require it gone.
22. Step `cleanup-window-ended`: Finish, add two safe checkouts as in step 8, start again, and wait for the count of Kept. Tick a row and open the confirm step. Send SIGTERM to `holder`, the pid that the fixture printed, and focus the shell. Within 10 seconds require the confirm step closed and the tab name `failed`. Show Checkouts, run `cleanup-design.ts` with `9-session-ended`, and require exit 0. Then run it with `4-old-files` and require exit 1. In Old files, press Space, `a`, `d`, and Enter and require no change in the record or on disk. Show Deleted and require the earlier results.
23. Step `cleanup-window-replace`: Hold a lease for a second id: write the pid of a live process to `$TERN_VERIFY_HOME/.omp/fake-leases/<id>`. Start with `PI_SESSION_ID=<id>`. Require a new run and one `Clean up` pane.
24. Step `cleanup-window-scan-session-end`: In a fresh run with `tern-omp.ts`, seed 6,000 old records in separate projects and type the skill. While the window shows `Scanning`, close the omp pane. An omp that quits ends the scan with it. Require `The checkout scan did not finish` in Checkouts, `The old file scan did not finish` in Old files, and the badge `omp session ended`. Repeat in another run with SIGKILL on the omp process. The scans then run to their end. Require its rows without tick boxes and the same badge.
25. Step `cleanup-window-ended-checkouts`: In a fresh run of the fixture, create `hold-checkouts` and start. While the checkout scan shows its count, send SIGTERM to `holder` and wait for the badge `omp session ended`. Remove the hold file and wait until no `cleanup-run.ts … scan` process is left. Require every path of `checkouts.safe` on disk.

## Proof

Step `cleanup-window-proof`: Keep the output of each `cleanup-design.ts` run, the `ctl a11y` tab names, the pane lists, `omp-model-requests.jsonl`, the file listings, and a `"$V" shot` per state. Put them outside `data/`. The comparison covers wording, order, and row shape. Look at the shots next to the approved files for spacing and color, which Tern's theme decides.

## Cleanup

Step `cleanup-window-cleanup`: Wait until no `cleanup-run.ts` process names `RUN`, because a cleanup that still works starts the ovnfs daemon again. Stop `tern-omp.ts` and the fixture process, then run `"$V" stop "$RUN"`. The fixture stops its ovnfs daemon. Require no process whose arguments name `RUN`.

## Gotchas

- `ctl tree` cuts a node's text after about 240 characters. Read rows and headings one by one.
- Omp asks the model for a composer prediction after a turn, and that request takes a scripted reply. Put a spare text reply after each turn that another turn follows.
- Tern runs the omp of a pane again after a daemon restart, with the real `HOME`. `tern-verify restart` refuses such a run, so prove a restart with the fixture's sessions.
- The real omp does not see the fixture's fake leases, so in step 16 the fixture's witness session is listed as old files too.
- The window's `follow` process reads the fault files when it starts. A fault written later needs a plugin reload.
- The real omp uses the real `git` and `ovnfs` in step 16, so `late-edit` and `came-back` go too. It finds the fixture's `lsof` through `$RUN/data/omp-bin`. Without that, the open session files of other omp processes on the machine would make every checkout unsafe to judge.
- Tern's notification cards lie over the right end of the tabs for some seconds. Change lists with Tab, or wait before a click there.
- Tern draws a keycap in its own form, such as `Q` for `q`. The comparison ignores the case of keycaps.
- `cleanup-design.ts` replaces numbers with a placeholder but not singular words. Use counts of two or more.
