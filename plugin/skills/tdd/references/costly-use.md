# Check and record Costly uses

Use one absolute `costly-uses.sqlite` path in the caller's recorded run entry. The coordinator owns the plan and records approvals. Workers claim planned uses and record measurements in that same ledger.

## Initialize once

For a fresh delivery, standalone tdd, or standalone ship run, initialize the ledger after creating its run entry:

```sh
bun "$(realpath skill://tdd/scripts/costly-use.ts)" init "$ledger"
```

Record the absolute path and keep the initialized database across resume, worker handoffs, retries, and chained ship. `init` refuses an existing path. Preview, approval, claim, measurement, and dispatch require an existing ledger. If the recorded ledger is missing or unreadable, restore the original or hold the affected work. An approval receipt alone cannot recover what the run already spent.

## Describe the use

List each command separately. Classify journeys by the effective service, credential, account, or paid quota they use, even if the journey takes only a few seconds. For each use, save this object:

```json
{
  "crew": "delivery/pr-12",
  "step": "tests",
  "activity": "local suite",
  "identity": "bun test tests/app.test.ts from repository root with offline fixtures",
  "triggers": [],
  "seconds": 285
}
```

- `crew` identifies the stable proof context within this run, such as one PR's delivery lineage or a ticket's development checks. Keep it across changed heads and retries of the same context. Use distinct values for unrelated PRs or concurrent proof contexts.
- `step` is the exact proof step ID. `activity` distinguishes commands or journeys within the step. `identity` names the effective action and its inputs, options, target, and account or resource when they affect scope. Include an implementation revision or digest when the command name alone would hide a changed effective use. Do not include secrets or use the head SHA as a substitute for this identity. Keep the same identity when only the head or checkout path changes and the effective use does not.
- `triggers` lists each applicable non-time trigger: `service` means a real service beyond localhost, `credential` and `account` mean a real credential or account, and `paid-quota` means paid quota. Use `[]` when none apply. The caller supplies these facts, not the command's shell text.
- `seconds` is the estimate for this command alone. Use `null` when no estimate is available, then record the first measurement. The classifier in `scripts/costly-use.ts` owns the duration cutoff. It is an approval threshold, not a deadline.

## Preview and record approval

Write the Flow question so the title and each label stand alone. Explain what changes for the user, not the mechanism. Use at most 60 words across `title`, `description` and `example`. Keep file names, paths, ADR numbers and skill names out of those fields and the labels. Give one concrete example for a new idea.

Give each option one gain and one cost. Mark exactly one `as_today: true` or explain `brief.no_as_today`. Give the recommendation in one line. Say how hard the choice is to undo. Use a deciding figure only to distinguish the options: one captured Pele flowchart, at most six nodes, with each option letter on an arrow of the same style. Settle what you can check yourself. In `round.now`, say what is settled; leave counts and next actor to the reader. A rewrite asks the same decision.

Use `bigger: true` for a choice that takes real work to reverse. Use `clears` for the open or resolved blocker its answer clears. Write what the blocker waits for and how to clear it. A Result figure about a decision shows what was chosen.


Run `bun <tdd skill directory>/scripts/costly-use.ts preview <ledger> <uses.json>` with an array of uses. For final proof, use the dispatch preview below. Review the returned `decisions`: `ordinary`, `covered`, `approval-needed`, or `measurement-pending`. Preview does not create a ledger or spend approval. For an unmeasured use in progress, wait for the recorded elapsed time. Do not start a second measurement to find out.

Ask only about the uncovered use. Name its activity, effective identity, trigger, estimated or measured time when relevant, and the requested number of executions and other limits. Group known gating uses in one question. For delivery, follow skill://implement/END-STATE.md's "Question timing" for optional checks. Apply each independent provider's point-of-risk approval check separately. Neither this procedure nor a delivery request grants provider permission.

For a Flow, publish and ask through skill://flow-page's "Every ask in a Flow" and record the native answer separately. Outside a Flow, use ordinary `ask`. Verify that the actual interactive response approves each named use and its limits before sending `approve` to the ledger. Use a stable, unique reference to that exact response, such as a Flow answer link or the native chat tool result in the session record. Never send `approve` for silence, a headless pick, a timeout, cancellation, an empty response, or an unavailable picker. Keep the original answer in the run record. The CLI checks the stated provenance and records scope; it cannot authenticate a human or infer consent.

Run `bun <tdd skill directory>/scripts/costly-use.ts approve <ledger> <approval.json>` with:

```json
{
  "decision": "approved",
  "channel": "flow",
  "answer": "<recorded answer reference>",
  "allowances": [
    { "use": { "crew": "delivery/pr-12", "step": "tests", "activity": "local suite", "identity": "bun test tests/app.test.ts from repository root with offline fixtures", "triggers": [], "seconds": 310 }, "attempts": 2, "covers_duration": true, "max_seconds": 340 }
  ]
}
```

Use `channel: "chat"` for ordinary `ask`. List only what the answer approves. `attempts` is the total count of approved starts. Set `covers_duration` to `true` only when the answer explicitly covers the Costly duration. Set `max_seconds` to a hard per-command limit only when the answer sets one. The ledger checks that limit against the estimate and known measurements before a claim. It does not stop a running process. Use `null` when the answer sets no hard limit, including a duration approval bounded only by starts. A duration estimate is not a cap. A later measurement cannot extend a non-time-only approval to Costly duration.

If approval sets a finite cap and the use has no known duration, supply a grounded estimate or obtain explicit consent for a first measurement without a time cap.

Replaying the identical answer cannot add executions. Obtain a new explicit answer for expanded scope or allowance. Record reuse as an Assumed pick with the original answer and remaining allowance. An allowance changes no proof requirement or retry limit.

## Prepare final verification

The delivery caller saves one `expected.json` per attempt under the [Verdict contract](../../ship/references/verdict-record.md). Save a separate `--uses` JSON array of activities for every required proof step. List only required steps there. Keep genuinely human-needed steps in `expected.json`. Consent to a Costly use does not remove a required human action.

If optional activities are planned for this dispatch, list them in a separate `--optional-uses <absolute JSON path>` array with step IDs outside the required set. Omit this flag for undecided or deferred activities. Optional activities have separate decisions and cannot hold required dispatch or count toward required proof. Keep unapproved optional questions for the caller's existing close-out.

```sh
bun "$(realpath skill://ship/scripts/prepare-verifier.ts)" plan-dispatch \
	--shared "$shared_checkout" --scratch-dir "$scratch_dir" \
	--session-id "$scratch_session_id" --expected "$expected_json" \
	--ledger "$ledger" --uses "$uses_json"
```

Save the result with the attempt. Resolve only uncovered mandatory uses, validate any replacement against the same proof requirements, and preview again after an answer or revision. `ok: true, ready: false` is not ready. A refusal keeps proof unavailable. `optional` lists decisions for the optional plan separately.

When the preview is ready, run `claim-dispatch` with the same flags plus `--token <preview token>`. It reruns the built-in git and human-needed checks, checks both frozen plans and current allowance, and claims that attempt once. The caller then starts the Verifier without a launch question. Include the returned `dispatch`, the ledger path, and the exact required and optional use lists in the brief. An optional use must be ordinary or already covered at dispatch and still eligible at claim. Leave held optional activities unrun for that attempt. Claiming the attempt does not spend an execution. Manual `pre-spawn` alone checks the inputs but cannot claim the attempt. Use a fresh attempt path only when the existing retry or reverification rules allow another attempt.

## Claim and measure execution

Immediately before each test command or journey, run `bun <tdd skill directory>/scripts/costly-use.ts claim <ledger> <execution.json>`. For development checks or standalone tdd, supply `{ "attempt": "<stable ID for this execution>", "use": <use object> }`. For final proof supply `{ "dispatch": "<dispatch receipt>", "phase": "initial", "use": <actual use object> }`. Use `phase: "recovery"` only for the one permitted in-attempt infrastructure rerun per dispatch and proof step, even when that step has multiple activities. Carry the same execution identity on resume. The actual use must match a frozen plan in a Verifier. Mandatory teardown runs even when the ledger is unavailable.

Run only when the claim exits 0 with `ok: true`. Save the receipt first. A covered claim atomically consumes one execution and returns the remaining allowance. A repeat, a change in effective use, or another process using the last allowance can leave the action held. An uncertain command start still consumes its claim. Keep the evidence and follow the existing recovery rules instead of replaying that claim. The Verifier reports held steps to its caller. The caller records approvals and handles `ask`.

After execution, including a failure or stop, retain the actual elapsed time and command evidence. Use `bun <tdd skill directory>/scripts/costly-use.ts measure <ledger> <measurement.json>` with `{ "claim": "<claim receipt>", "seconds": <elapsed seconds> }`. A claim with `measure: true` requires this measurement before another use of that scope. If the measured duration exceeds the cutoff, further use needs applicable approval. A successful claim, dispatch, or measurement is never Verdict proof.
