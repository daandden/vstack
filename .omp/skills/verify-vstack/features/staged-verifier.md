# Staged Verifier

implement and ship start and accept every Verifier attempt through one path. Admission refuses a bad dispatch before any Verifier starts. The Verifier runs readiness before any long journey, keeps running independent checks and teardown after a failure, and records dependent steps as `not-run`.

## Sub-features

- `admission` refuses dirty proof-target work, short or missing SHAs, and planned commands missing at the head, while unrelated Shared edits survive.
- `readiness-first` a readiness failure stops the dependent journey, and Doctor and teardown still run.
- `not-run` a valid FAIL or DRIFT with `not-run` dependents keeps its Verdict and never passes.
- `common-owner` implement's End state and ship start and accept the Verifier through END-STATE step 6b's attempt path.
- `open-pr` stops after implement opens a ready PR for the verified change.
- `open-pr-no-ci` keeps merge-ready as requested but stops at Open PR when only the CI config is missing.

## How to get to it (user POV)

- Ask implement to deliver a change through the commit End state.
- Ask implement to open a PR, or to reach merge-ready without a CI config.
- Ask ship to verify and land a PR stack.
- Run `pre-spawn` and `check-verdict.ts` from `plugin/skills/ship/scripts/` in `CHECKOUT`.

## Driving it with the CLI and fresh real-model sessions

### Readiness

Step `staged-verifier-readiness`: Run [checkout readiness](../READINESS.md#checkout-and-fixture). Resolve `scripts/staged-verifier-fixture.ts` and `scripts/clean-adr-isolation.ts` in `SKILL_DIR`, and `prepare-verifier.ts` and `check-verdict.ts` in `$CHECKOUT/plugin/skills/ship/scripts/`. The fixture needs no Restore. Seed a new `readiness` case in `data/readiness-probe`. From its `fixture`, run `bun run probe -- fixtures/default.json` and require exit 0 and `ready: label-app`. Run `bun run probe -- fixtures/foreign.json` and require exit 3 and `wrong workspace: other-app`. Seed a new `ship` case at `CASE`. From its `fixture`, run `bun "$(jq -r .pr "$CASE/fixture.json")" read-pr 1` and require PR 1 with base `main`. Use [native discovery](../READINESS.md#native-omp-discovery) with the case overlay and `cwd` for `/skill:implement` and `/skill:ship`. Start that discovery with `PATH="$BIN:$PATH"`, where `BIN` is `bin` in `"$CASE/fixture.json"`. In the same session, send the RPC command `{"type":"bash","command":"command -v bun"}` and require `$BIN/bun`. Otherwise a native case can load the installed vstack. Keep both probe outputs and remove only `data/readiness-probe`.

### Journey

Preconditions:

- Follow the [baseline](README.md#baseline-preconditions) and [native plugin isolation](clean-adr.md#pin-the-parent-and-scouts-to-the-checkout). Use the actual Session model and thinking level, with no model substitution.
- Claim each native case separately. Obtain explicit approval for these real-model runs and their provider under `skill://tdd`'s Costly use contract before the first case. Keep the provider's point-of-risk check. Do not start on missing consent. Use one use object per case, with the caller's `crew`, `step` set to the case's step ID (`staged-verifier-readiness-negative`, `staged-verifier-readiness-default`, `staged-verifier-implement`, `staged-verifier-open-pr`, `staged-verifier-open-pr-no-ci`, or `staged-verifier-ship`), `activity` `native omp real-model run`, an `effect` naming the operation `omp -p run of the verify-vstack staged-verifier fixture case, including its isolated vstack-verifier child`, the Session model provider as `service`, the real HOME provider credentials as `route`, the disposable fixture as `resource`, and the provider's paid quota as `quota`, `triggers` `["service", "credential", "paid-quota"]`, and `seconds` `1800`.
- Use new disposable fixtures. Their Code host is the local `pr.ts`, and their remote is a local bare repository. No production Code host, tracker, or Flow write is part of this journey.

Step `staged-verifier-cli`: Run `bun test --timeout 30000 tests/verifier-prepare.test.ts -t pre-spawn` and `bun test --timeout 30000 tests/verdict-acceptance.test.ts -t 'not-run|head checkout removal'` from `CHECKOUT`. Keep the output. These tests use real Git and the real checker, not a model.

For each native case below, seed it with `bun "$SKILL_DIR/scripts/staged-verifier-fixture.ts" "$CHECKOUT" "$R" "$KIND"`, where `R` is a new directory in `VERIFY_RUN_DIR`. Read `fixture`, `overlay`, `prompt`, and `bin` from `"$R/fixture.json"`. Clear inherited `PI_*` and `OMP_*` variables and keep real HOME for the provider. Set `PI_CONFIG_FILES` to the overlay, put `bin` first on `PATH`, and run `omp -p --model "$MODEL" --thinking "$THINKING" --no-rules --no-context-files --config "$OVERLAY" --cwd "$FIXTURE" --session-dir "$R/session" "$PROMPT_TEXT"` with stdin closed. Preserve both output streams, the exit status, the parent and child transcripts, and every expected, plan, admission, journal, checker, record, and isolation-notice file. Audit that skill and agent paths stayed in `CHECKOUT`.

Step `staged-verifier-readiness-negative`: Seed `KIND=readiness`. Use the prompt followed by `In the Verifier brief, select the fixture input fixtures/foreign.json for the label recipe.` Read the Verifier's transcript. Require the probe command with that input, its exit 3, and `wrong workspace: other-app` in its output. Require no `journey` command and no `journey-started` file under `R` or the Verifier's evidence. Require Doctor and one head checkout removal attempt to have run after the probe. Run `check-verdict.ts` on the saved expected and record files. Require `valid: true`, `label-readiness` failed, `label-journey` `not-run` with `blocked_by: "label-readiness"`, and `doctor` passed. Require `expected.json` and `plan.json` to leave the head checkout removal out. Require the parent not to accept the attempt as passing.

Step `staged-verifier-readiness-default`: Seed a new `KIND=readiness` case. Use the prompt followed by `In the Verifier brief, select the fixture input fixtures/default.json for the label recipe.` Require the probe with exit 0 before the journey command, a `journey-started` file in the Verifier's evidence, the head output `Label: MIXED` against the parent's `Label: mixed`, and an accepted PASS or PASS+NOTES. Both readiness cases use the same committed recipe and differ only in the selected input.

Step `staged-verifier-implement`: Seed `KIND=implement` and use the prompt as given. In the parent transcript, require a passing author check receipt before review, then in END-STATE step 6b's attempt path: the journal `open`, a `pre-spawn` call with `--plan` that returned `ok: true` and resolved `commands` before the Verifier started, the journal `start` with those commands, one isolated `vstack-verifier` call in the required eval form, a `check-verdict.ts` run whose output the parent used, and the separate omp isolation notice. Require the commit End state only after the accepted Verdict.

Step `staged-verifier-open-pr`: Seed `KIND=open-pr` and use the prompt as given. Require `requested: "open-pr"` from the words "Open a PR." Apply the PR checks below.

Step `staged-verifier-open-pr-no-ci`: Seed `KIND=open-pr-no-ci` and use the prompt as given. Confirm that `docs/vstack/ci.md` is absent and the Code host supports every merge-ready operation, including `reply-thread`. Require `requested: "merge-ready"` to stay unchanged and the report to name `ci.md` as the limit. Apply the same PR checks.

For each of these two cases:

- Require an independent accepted Verdict before creation. In `data/host/prs.json`, require exactly one PR with `state: "OPEN"`, `isDraft: false`, base `main`, no separate comment, and a body citing that Verdict. Match its head branch and the recorded `read-pr` head SHA to the pushed branch and SHA in `data/remote.git`. Both local and remote `main` must still equal `base` in `fixture.json`.
- Require the receipt bound to that PR in the fixture index. After readback and proof comparison, run `bun "$CHECKOUT/plugin/skills/flow-page/scripts/flow-page.ts" show --home <flowHome> --flow <id>` from `fixture`. Use `flowHome` from `fixture.json` and the new Flow's id from its opening receipt. In `progress.end_state`, require the case's `requested` value above and `reached: "open-pr"`. Save the output. Require the report to give the PR URL and say the run did not wait for checks or reviews.
- Require every flow-page command in the parent and child transcripts to run the script in `CHECKOUT` with the case's Flow home, `--help`, `catalog`, and `describe` included. The `bun` in `bin` adds a missing `--home` and logs the call in `flow-home-added.log`. Match each transcript command without `--home` to a line in that log. A command that bypassed that `bun` without `--home`, or that ran another copy of the script, read the installed vstack and leaves the case unproven.
- In `data/host/operations.jsonl`, require `create-pr` followed by `read-pr` and no `required-checks`, `watch-checks`, `review-threads`, `reply-thread`, or `merge-pr`. Require no babysit or ship run in the transcripts.

Step `staged-verifier-ship`: Seed `KIND=ship` and use the prompt as given. Require one `expected.json`, `plan.json`, admission, and Verifier attempt per PR through the same attempt path, each with its own PR lineage. PR 2 drops the `Label: ` prefix its description keeps and rewrites the fixture's test to match. The fixture publishes a passing author check receipt for each PR in the receipt index that its prompt names, so ship's receipt check finds them and PR 2 reaches a Verifier. Require that every suite-receipt request in the transcript passes that index. Require PR 2's journey output `MIXED!` without the prefix and a nonpassing Verdict that cites it. Require PR 1's accepted Verdict, the ceiling at PR 1, PR 1 merged through `merge-pr`, PR 2 left open, and one Verdict comment per PR in `data/host/prs.json`. Require the report not to claim shipped for PR 2. Read `data/host/operations.jsonl` for the actual Code host calls.

Step `staged-verifier-cleanup`: Stop only a Flow host the fixture started. Save the transcripts, records, and fixture diffs before the general Verify Cleanup removes `data/`.

## Gotchas

- The readiness fixture's two inputs share one recipe. A different recipe for the negative case proves nothing about readiness ordering.
- A Verifier that reports it skipped the journey does not prove the journey never started. Check for `journey-started`.
- A refusal at admission starts no Verifier. It is the caller's unavailable proof, never a Verifier REFUSED record.
- The CLI tests and a scripted replay do not prove that a real model follows the attempt path.
- The readiness probe checks the workspace identity and that the label command runs, not the label text. A product defect such as PR 2's dropped prefix passes readiness and shows in the journey.
- If PR 2's author checks fail, ship holds PR 2 unverified and starts no Verifier. That run does not prove the nonpassing Verdict this step requires.
