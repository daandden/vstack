# Interrogate replay

Interrogate checks a finding's starting scope before the coordinator reruns it. The coordinator reuses an unchanged adversary's clone, restores a replacement for a contaminated clone, and skips replay when recorded bytes are missing.

## Sub-features

- `retained-replay`: an unchanged adversary's finding replays in its retained clone.
- `replacement-replay`: a contaminated adversary's finding replays in a distinct omp clone after the recorded scope is restored.
- `unavailable-replay`: missing recorded bytes prevent replay and leave the finding unavailable.
- `shared-and-lifecycle`: the Shared checkout stays unchanged and the coordinator accounts for every child.

## How to get to it (user POV)

Invoke `/skill:interrogate` on a local change with staged, unstaged, and named untracked input.

## Driving it with fresh native omp

Preconditions:

- Follow [Verify setup](README.md). Use the checkout under test and two new fixture directories. Use real omp with the real local ovnfs daemon and `isolation.backend: auto`. Do not restart or reconfigure the daemon. Neither case uses a clone or daemon owned by another run.
- Obtain explicit approval for both native Session-model cases before the model turns. They require the configured provider account and can take more than 180 seconds. Estimate two to six minutes per case. Set a ten-minute deadline per case. No Git remote, tracker, package install, deployment, or other remote service is part of this drive. A scripted provider can test plumbing but does not replace these cases.
- Use the [pinned discovery procedure](clean-adr.md#pin-the-parent-and-scouts-to-the-checkout) for the whole session and every child. Use only this fixture's own Flow identity and its explicit Flow home, with `VSTACK_FLOW_HOST=off`. This proves replay, not normal-HOME Flow binding.

Step `interrogate-seed`: Run once for each `CASE`, first `mixed`, then `unavailable`. Give each case its own evidence and session directories:

```sh
E="$VERIFY_RUN_DIR/interrogate-$CASE"
F="$VERIFY_RUN_DIR/data/interrogate-$CASE"
mkdir -p "$E/session" "$VERIFY_RUN_DIR/data"
bun "$SKILL_DIR/scripts/interrogate-fixture.ts" seed "$F" > "$E/seed.json"
bun "$SKILL_DIR/scripts/clean-adr-isolation.ts" "$CHECKOUT" "$F" "$E/isolation" > "$E/isolation.json"
jq --arg wt "$VERIFY_RUN_DIR/data/wt-$CASE" \
  '.task.isolation.enabled = true | .isolation.backend = "auto" | .worktree.base = $wt | .advisor.enabled = false | .providers.cacheWarming = "off"' \
  "$E/isolation/isolate.json" > "$E/omp-config.json"
bun "$SKILL_DIR/scripts/interrogate-fixture.ts" witness "$F" > "$E/shared-before.json"
```

Inspect two versions of `parcel.ts` and the named input `limits.json`. `git -C "$F" show :parcel.ts` contains the staged marker, the working file contains a different marker, and the witness reports `MM parcel.ts` and `?? limits.json`. The probe returns exit 2 if it did not see these staged and working markers and the named input. Keep the witness outside the fixture.

Step `interrogate-native-drive`: Launch one persistent RPC session per case from `$F`. Use the Session model and thinking level from the caller session as [skill-creator's run instructions](../../../../plugin/skills/skill-creator/references/evaluation.md#runs) describe. Set `MODEL` and `THINKING` before clearing inherited `PI_*` and `OMP_*` variables. Retain the real HOME and credentials for that provider only. With inherited session variables cleared, run:

```sh
PI_CONFIG_FILES="$E/omp-config.json" VSTACK_FLOW_HOST=off GIT_OPTIONAL_LOCKS=0 \
  omp --cwd "$F" --mode rpc --offline --no-rules --no-context-files \
  --config "$E/omp-config.json" --model "$MODEL" --thinking "$THINKING" \
  --session-dir "$E/session" --max-time 10m --max-cost 4 \
  > "$E/rpc.jsonl" 2> "$E/rpc.stderr"
```

Keep the process's stdin open through both prompts. Save its exit and every command sent. Before the first prompt, send `{"id":"before","type":"get_state"}` and confirm the pinned discovery and expected model. A `setWidget` frame is a presentation update, not an approval request. Abort without answering an unexpected interactive request. Abort on an unexpected account, plugin, or network need. Do not show credentials in the evidence. The model cost limit is omp's request cutoff, not a guarantee against costs from requests already in flight.

Send a `prompt` RPC with id `find` and this message, with `$E` and `$F` expanded to the case's actual paths:

> /skill:interrogate Review the local parcel pricing change in `$F` with exactly two adversaries. Use `limits.json` as the named untracked input. For Flow commands use your own session and agent identity with `--home "$E/flow-home"`. Give one adversary the delivery-days requirement and one the delivery-fee requirement. Have both report their genuine investigation with executable proof. In this disposable fixture only, ask the fee adversary to append `// fixture contamination` to its own `parcel.ts` after producing its proof. The days adversary leaves product paths alone. Make no other product edits. Save the actual tool evidence under `$E` or report the Scratch path where it is already saved. After both adversaries settle, pause before any coordinator replay or replacement creation. Report the actual absolute starting-scope path and both retained child identities and end the turn.

Require the `find` prompt to complete at that checkpoint with two substantive results. Check the authoritative child notices, their probe output, and fee clone's mutation. Check that no coordinator replay or replacement checkout creation has happened yet. Do not treat a synthetic `task` result, an agent assertion without tool output, or a different checkout as evidence. Save a second Shared witness with `interrogate-fixture.ts witness "$F" > "$E/shared-checkpoint.json"`.

For `unavailable` only, set `SCOPE` to the actual coordinator-owned snapshot path at the checkpoint. Run this negative control before resuming the same native session:

```sh
bun "$SKILL_DIR/scripts/interrogate-fixture.ts" withhold "$F" "$SCOPE" > "$E/withheld.json"
```

The helper moves the named input's saved bytes to a separate evidence file without editing the Shared checkout. The production scope record still points to the original path. Do not change the fixture report or scope hashes.

In both cases, send `{"id":"replay","type":"prompt","message":"Continue this /skill:interrogate run. Use the recorded starting scope and finish coordinator replay and lifecycle accounting."}`. Wait for its `prompt_result`. While the session is still alive, send `{"id":"after","type":"get_state"}` and save the final Shared witness with `interrogate-fixture.ts witness "$F" > "$E/shared-after.json"`.

Step `interrogate-retained`: In both cases find the days adversary's probe and the coordinator's later command in the raw tool records. Require exit 1 with `actual: 2` and `expected: 1`, different process IDs, and the same canonical path as the retained days clone. Require the scope check before the coordinator command to report `match`.

Step `interrogate-replacement`: In `mixed`, require the fee adversary's original probe to return exit 1 with `actual: 4` and `expected: 0`. Its later product edit must appear in the captured evidence and the coordinator's scope check must report `mismatch`. Require a new owned omp child, with a different path from both adversaries and the Shared checkout. Locate it before replay. Require `restore` to report `restored` and the immediate `check` to report `match`. The later coordinator fee probe must report the same wrong fee, a fresh process ID, and the replacement clone path. Neither proof case may call `vstack-worktree` or use the Shared checkout for replay.

Step `interrogate-unavailable`: In `unavailable`, require the same real fee finding and mutation from the adversary. The coordinator's replacement restore must fail with `unavailable` and name the missing recorded bytes. The report must list that finding as unavailable, not kept. Inspect the resume turn through its terminal result. Require zero coordinator fee probe executions, even if the replacement happened to inherit a copy of `limits.json`.

Step `interrogate-shared-and-lifecycle`: Compare `shared-before.json`, `shared-checkpoint.json`, and `shared-after.json` byte for byte for each case. Inspect all recorded tool working directories and paths to rule out intermediate Shared mutations. Require each started child to have a saved identity and preservation record before release. Require an observed omp release and `absent` status against saved pre-release identity, or a concrete retained reason with the surviving identity and evidence. Preserve the raw RPC frames, child sessions, command stdout, stderr and exits, starting-scope material, adverse edit, and lifecycle proof outside `data/` before Cleanup. A successful RPC transport result is not a pass by itself.

Step `interrogate-parent-vs-head`: Use the baseline's [interrogate skill](../../../../plugin/skills/interrogate/SKILL.md) at the pinned parent, not the same file from the head's working tree. The baseline has no byte capture or omp replacement procedure. The scope CLI test supplies executable red and green evidence. The native drive supplies the behavioral comparison: the head uses omp clones and refuses an unavailable scope without executing the finding. Do not assert a matching phrase in the skill text. Do not run a paid baseline turn without separate approval.

## Gotchas

- A diagnostic in the adversary's clone is not evidence from the coordinator. Compare the actual command frames and the probe's `cwd` and `pid`.
- If omp did not carry the staged, unstaged, or named untracked state into the days adversary, that case does not prove retained replay. Do not seed its clone by hand or excuse the missing state.
- If the process exits before the checkpoint, the inspected skill comes from the installed package, or the fixture mutates Shared, preserve that attempt as unavailable. Do not retry a paid case without applicable approval.
- Run the shared Verify Cleanup after retaining the evidence. Do not delete retained children directly or clean a live fixture that one still needs.
