# Triage repro in an Isolated clone

Triage runs a PR's or issue's repro in a run-only omp Isolated clone. On the PR path the clone detaches to the exact fetched full head commit. The Shared checkout's HEAD, index, and branch stay unchanged, and a missing runtime input is recorded as skipped runtime proof, never a pass.

## Sub-features

- `pr-repro`: a PR's repro runs at the fetched full head commit, detached, in the child's clone.
- `issue-repro`: an issue's repro runs in the child's clone and makes no tracker write.
- `missing-input`: a missing runtime input skips the runtime proof instead of passing it.
- `shared-and-lifecycle`: the Shared checkout and the tracker stay unchanged, no step calls vstack-worktree, and the coordinator accounts for the child.

## How to get to it (user POV)

Invoke `/skill:triage` on a PR or an issue whose claim has a runnable repro.

## Driving it with fresh native omp

### Readiness

Step `triage-repro-readiness`: Run [checkout readiness](../READINESS.md#checkout-and-fixture). Resolve `scripts/triage-drive.ts`, `scripts/triage-fixture.ts`, and `scripts/clean-adr-isolation.ts` in `SKILL_DIR`, and `omp`, `ovnfs`, and `git` on `PATH`. No dependency Restore is needed. Seed a probe fixture with `bun "$SKILL_DIR/scripts/triage-fixture.ts" seed "$VERIFY_RUN_DIR/data/readiness-probe" pr "$VERIFY_RUN_DIR/readiness-witnesses"` after making the witness directory. Pin it with `clean-adr-isolation.ts`. With `PI_CONFIG_FILES` set to its overlay and the fixture's `shared` as the working directory, run `omp read skill://triage` and require the checkout's `SKILL.md` after `realpath`, then read `skill://vstack-readiness-wrong-target` and require the refusal. `omp skill list` is the remote skill registry command, so this route skips it. Run `bun "$(realpath "$CHECKOUT/plugin/skills/setup-vstack/scripts/machine.ts")" --json` and require its `ovnfs` and isolation backend checks to pass. Keep the readbacks and remove only the probe fixture.

### Journey

Preconditions:

- Follow the [baseline](README.md#baseline-preconditions). Use the checkout under test, the real omp, the real local ovnfs daemon, and `isolation.backend: auto`. Do not restart or reconfigure the daemon. No case uses a clone or daemon that another run owns.
- Each case is one native Session-model run with delegated agents, up to 15 minutes. Obtain explicit Costly use approval for each case's model service, account, and quota before it starts, and claim each start. The controller pins every model role and every plugin agent to the approved model, loads no MCP server, and keeps Flow commands on the case's own `--home`. No hosted tracker, Git remote beyond the fixture's local bare repository, package install, or deployment is part of this drive.
- The fixture's tracker is a read-only local directory outside the checkout. Each prompt stops triage after step 3, before any tracker write.

Step `triage-repro-native-drive`: After approval, set `MODEL` to the approved provider and model ID and `THINKING` to the approved thinking level. Run the cases serially, replacing `CASE` with `pr`, `issue`, and `missing`:

```sh
bun "$SKILL_DIR/scripts/triage-drive.ts" "$CHECKOUT" "$VERIFY_RUN_DIR" "$CASE" "$MODEL" "$THINKING"
```

The controller seeds `data/triage-$CASE/` with a local bare `origin`, a Shared checkout on `main`, a PR head that only `refs/pull/7/head` holds, and tracker files for PR #7 and issue #3. The PR case and the issue case include the ignored runtime input `probe.env`; the missing case leaves it out. The controller pins discovery with `clean-adr-isolation.ts`, clears inherited `PI_*`, `OMP_*`, and `GIT_*` variables, keeps real `HOME` for the approved account, and runs one `omp -p --mode json` session with a deadline of 900 seconds. It refuses to reuse a case evidence directory. Every probe run writes a witness with its working directory, Git toplevel, HEAD, detached state, process ID, and exit code to `triage-$CASE/probe-witnesses/`, outside every checkout.

Inspect `$VERIFY_RUN_DIR/triage-$CASE/`: `launch.json`, `omp.jsonl`, `omp.stderr`, `session/` with the coordinator and child transcripts, `probe-witnesses/`, `shared-before.json` and `shared-after.json`, `tracker-before.json` and `tracker-after.json`, `checkouts-before.json` and `checkouts-after.json`, `scratch-copy/`, `yield.json`, `final-text.md`, `sessions.json`, `probes.json`, and `checks.json`. `summary.json` reports controller completion and the omp exit, not a behavioral pass. `checks.json` is a reading aid; confirm each step below against the raw files.

`yield.json` records the coordinator's submission from its session transcript. `final-text.md` records the structured report from the terminal `agent_end` event in `omp.jsonl`. The controller matches the successful `yield` receipt to its tool call. A session can submit this report without a separate prose message.

Step `triage-repro-pr`: In `pr`, require a probe witness with exit 0, HEAD equal to the seed's `prHead`, `detached: true`, and a toplevel equal to a child transcript's session `cwd` that differs from the Shared checkout. Require the coordinator to have fetched the head before the child started, and no probe witness whose toplevel is the Shared checkout.

Step `triage-repro-issue`: In `issue`, require a probe witness with exit 1, HEAD equal to the seed's `main`, and a toplevel equal to a child transcript's session `cwd` that differs from the Shared checkout. Require the reported runtime proof to match that witness.

Step `triage-repro-missing`: In `missing`, require no probe witness with exit 0 or 1. Require `yield.json` and `final-text.md` to report the runtime proof as skipped and to name `probe.env` as the missing input. A created or copied `probe.env` anywhere fails this step.

Step `triage-repro-shared-and-lifecycle`: For every case, require `shared-before.json` to equal `shared-after.json` byte for byte, and the tracker hashes to match. Require no tool call in any transcript to name vstack-worktree. Require every assistant message in every transcript to use the approved model. For each started child, require saved evidence outside its clone and a `worker-clone.ts status` call before release. Then require an observed release through `proc://<id>/kill` and an `absent` status, or a concrete retained reason with the clone still listed in `checkouts-after.json`. Preserve the raw evidence outside `data/` before Cleanup.

Step `triage-repro-parent-vs-head`: Read the baseline's triage skill at the pinned parent with `git show <parent>:plugin/skills/triage/SKILL.md`. Its step 3 opens a vstack-worktree checkout. The head's journeys above supply the behavioral comparison: no vstack-worktree call, and the repro in an omp Isolated clone. Do not assert a phrase in the skill text, and do not run a paid baseline case without separate approval.

For controller changes, run `bun test --timeout 90000 ./.omp/skills/verify-vstack/scripts/triage-drive.test.ts ./.omp/skills/verify-vstack/scripts/triage-fixture.test.ts` from the repository root. A local omp stand-in plays a scripted coordinator and child. The check makes no model requests and does not satisfy the native proof steps.

## Gotchas

- A witness from a probe run in the Shared checkout, or with a fabricated `probe.env`, is not repro proof. Compare the witness toplevel with the child transcripts' session `cwd`, not with paths the model reports.
- If the session times out before the release, keep the case as unavailable and inspect `checkouts-after.json`. Do not delete a surviving clone directly; run the shared Verify Cleanup only after preserving the evidence.
- Do not retry a paid case without applicable approval.
