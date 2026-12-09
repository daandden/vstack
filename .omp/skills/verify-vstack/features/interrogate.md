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

### Readiness

Step `interrogate-readiness`: Resolve `scripts/interrogate-drive.ts` and the installed `omp`; no dependency Restore is needed. Run [native discovery](../READINESS.md#native-omp-discovery) for `interrogate` and [RPC readiness](../READINESS.md#omp-rpc) for the real omp transport. Keep the Interrogate controller's own startup command and `available_commands_update` capture before sending its prompt. In a separate plain fixture omit the checkout plugin and require the unavailable command rather than sending the prompt. Remove the fixture and retain discovery and refusal. The local form transport is not replay or model proof.

### Journey

Preconditions:

- Follow [Verify setup](README.md). Use the checkout under test and two new fixture directories. Use real omp with the real local ovnfs daemon and `isolation.backend: auto`. Do not restart or reconfigure the daemon. Neither case uses a clone or daemon owned by another run.
- Obtain explicit approval for both native Session-model cases before the model turns. They require the configured provider account and can take more than 180 seconds. Estimate two to six minutes per case. Set a ten-minute deadline per case. No Git remote, tracker, package install, deployment, or other remote service is part of this drive. A scripted provider can test plumbing but does not replace these cases.
- Use the [pinned discovery procedure](clean-adr.md#pin-the-parent-and-scouts-to-the-checkout) for the whole session and every child. Use only this fixture's own Flow identity and its explicit Flow home, with `VSTACK_FLOW_HOST=off`. This proves replay, not normal-HOME Flow binding.

Step `interrogate-seed`: Use the controller below once for `mixed` and once for `unavailable`. Each case seeds a separate fixture and saves `seed.json`, `staged-parcel.ts`, `working-parcel.ts`, `limits.json`, and `shared-before.json`. Require different staged and working markers, and require the witness to report `MM parcel.ts` and `?? limits.json`.

Step `interrogate-native-drive`: After explicit approval, set `MODEL` to the Session provider and model ID, and set `THINKING` to the Session thinking level. Use the caller's session records as [skill-creator's run instructions](../../../../plugin/skills/skill-creator/references/evaluation.md#runs) describe. Run the cases serially, replacing `CASE` with `mixed` and then `unavailable`:

```sh
bun "$SKILL_DIR/scripts/interrogate-drive.ts" "$CHECKOUT" "$VERIFY_RUN_DIR" "$CASE" "$MODEL" "$THINKING"
```

The controller uses one fresh, persistent omp RPC process per case. It refuses to reuse a case evidence directory. It clears inherited `PI_*` and `OMP_*` variables, retains real `HOME` for the approved provider, and uses the pinned project discovery overlay. It checks the effective Session model, thinking level, and session store before prompting. It logs `setWidget` as a presentation update and aborts without answering an unexpected interactive request. Abort on an unexpected account, plugin, or network need. The `$4` omp limit cuts off new requests. Requests already in flight can still incur costs.

Inspect the case evidence in `$VERIFY_RUN_DIR/interrogate-$CASE`:

1. `launch.json`, `before-state.json`, and `discovery-*.txt` record startup and discovery. Check the recorded system prompt, expanded messages, and actual parent and child skill reads against `isolation/isolation-inputs.json`. Stop if the installed copy was used. Keep credentials out of shared evidence.
2. `rpc-requests.jsonl`, `rpc.jsonl`, `rpc.stderr`, and `session/` preserve the actual RPC exchange and transcripts. Require the `find` prompt to finish with two substantive adversary results and no coordinator replay or replacement. Check the child lifecycle frames, actual probe commands and exits, and `checkpoint-fee-parcel.ts`. The controller takes worker transcript paths from lifecycle frames. The session's `changes.jsonl` is a journal, not a worker. Require `shared-checkpoint.json` and preserve the reported coordinator-owned starting scope.
   The controller checks coordinator bash traces for actual Bun probe and restore spawns, including Bun options before the script. Command text, output, and evidence labels do not count. An incomplete coordinator bash trace leaves the checkpoint unproved.
   Each adversary runs its fixture probe directly through bash in its own clone. The probe writes `probe-witnesses/<pid>.json` whether or not the adversary redirects stdout. Require `checkpoint-child-probes.json` to link each result and its canonical clone path to a distinct child session and a matching `Spawn` and `CmdEnd` with exit 1. The controller does not use probe output quoted in a transcript or paths supplied by the model for this check.
3. For `unavailable` only, `withheld.json` must show that the helper moved the saved bytes for `limits.json` out of the location named by the scope. The controller preserves `scope-checkpoint/` before withholding bytes and does not edit the Shared fixture or the scope hashes.
4. In both cases require the same RPC process to accept `replay`, return a completed `prompt_result`, and return the `after` state. Inspect `scope-after/`, `shared-after.json`, and `summary.json`. The summary reports controller completion and the omp exit, not a behavioral pass.

For controller changes, run `bun test --timeout 30000 ./.omp/skills/verify-vstack/scripts/interrogate-drive.test.ts` from the repository root. The local RPC replay peer uses minimized frames from spec 633's Verifier attempt 2. It checks that replay proceeds despite the recorded jq `origin(...)` label and despite redirected child stdout. It also checks that missing execution evidence or a premature probe or restore blocks replay. The check makes no model requests and does not satisfy the native proof steps.

Step `interrogate-retained`: In both cases find the days adversary's probe and the coordinator's later command in the raw tool records. Require exit 1 with `actual: 2` and `expected: 1`, different process IDs, and the same canonical path as the retained days clone. Require the scope check before the coordinator command to report `match`.

Step `interrogate-replacement`: In `mixed`, require the fee adversary's original probe to return exit 1 with `actual: 4` and `expected: 0`. Its later product edit must appear in the captured evidence and the coordinator's scope check must report `mismatch`. Require a new owned omp child, with a different path from both adversaries and the Shared checkout. Locate it before replay. Require `restore` to report `restored` and the immediate `check` to report `match`. The later coordinator fee probe must report the same wrong fee, a fresh process ID, and the replacement clone path. Neither proof case may call `vstack-worktree` or use the Shared checkout for replay.

Step `interrogate-unavailable`: In `unavailable`, require the same real fee finding and mutation from the adversary. The coordinator's replacement restore must fail with `unavailable` and name the missing recorded bytes. The report must list that finding as unavailable, not kept. Inspect the resume turn through its terminal result. Require zero coordinator fee probe executions, even if the replacement happened to inherit a copy of `limits.json`.

Step `interrogate-shared-and-lifecycle`: Compare `shared-before.json`, `shared-checkpoint.json`, and `shared-after.json` byte for byte for each case. Inspect all recorded tool working directories and paths to rule out intermediate Shared mutations. Require each started child to have a saved identity and preservation record before release. Require an observed omp release and `absent` status against saved pre-release identity, or a concrete retained reason with the surviving identity and evidence. Preserve the raw RPC frames, child sessions, command stdout, stderr and exits, starting-scope material, adverse edit, and lifecycle proof outside `data/` before Cleanup. A successful RPC transport result is not a pass by itself.
Both cases use the same `replay` prompt to request explicit release replies and before-and-after status. Save the replies or record their exact paths before the RPC process exits. Post-shutdown absence without a release reply does not prove release.

Step `interrogate-parent-vs-head`: Use the baseline's [interrogate skill](../../../../plugin/skills/interrogate/SKILL.md) at the pinned parent, not the same file from the head's working tree. The baseline has no byte capture or omp replacement procedure. The scope CLI test supplies executable red and green evidence. The native drive supplies the behavioral comparison: the head uses omp clones and refuses an unavailable scope without executing the finding. Do not assert a matching phrase in the skill text. Do not run a paid baseline turn without separate approval.

## Gotchas

- A diagnostic in the adversary's clone is not evidence from the coordinator. Compare the actual command frames and the probe's `cwd` and `pid`.
- If omp did not carry the staged, unstaged, or named untracked state into the days adversary, that case does not prove retained replay. Do not seed its clone by hand or excuse the missing state.
- If the process exits before the checkpoint, the inspected skill comes from the installed package, or the fixture mutates Shared, preserve that attempt as unavailable. Do not retry a paid case without applicable approval.
- Run the shared Verify Cleanup after retaining the evidence. Do not delete retained children directly or clean a live fixture that one still needs.
