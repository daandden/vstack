# Verdict records and required proof

The caller owns the required proof set. Before delegating, save `expected.json` in the attempt's Scratch entry and give the Verifier the required steps. Include every required build, Doctor, Launch, journey, negative probe, parent-versus-head comparison, and cleanup step selected from the ticket and Verify skill. Give each step a unique stable ID and describe its action and passing observation. Required native proof stays required when the native runtime is unavailable, and a local substitute cannot pass it. The author's full suite is not a Verifier step.

The expected record has full `head_sha` and `base_sha` strings, the caller's computed stable `patch_id`, and a nonempty `required_steps` array of unique nonempty string IDs. An empty diff has an empty string patch id. The required `human_needed_steps` array lists the unique IDs in `required_steps` that need a human answer. Use `[]` when none do. For example:

```json
{
	"head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
	"base_sha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
	"patch_id": "cccccccccccccccccccccccccccccccccccccccc",
	"required_steps": ["doctor", "branch-race-negative", "native-journey"],
	"human_needed_steps": [],
	"author_suite": {
		"receipt": "/absolute/scratch/suite.json",
		"tested_tree": "dddddddddddddddddddddddddddddddddddddddd"
	}
}
```

For delivery, `author_suite` contains the absolute path of the caller's [passing suite receipt](suite-receipt.md) and its full Git tree ID. Preserve it alongside the Verdict, not in the producer's record or the required-step set. It never satisfies a proof step. The tested tree can differ from the final head's tree because later review fixes have their own scoped checks. Direct non-delivery checks omit `author_suite` when no author gate applies.

Before starting a Verifier, resolve any nonempty `human_needed_steps` by changing the proof plan under the existing proof and waiver rules. A scripted answer can prove scripted transport and recording. It cannot prove required human consent or replace mandatory native proof.

Keep these expectations separate from the Verifier's report. A producer's own `required_steps` field cannot remove a requirement. A new required step invalidates reuse of a record that does not cover it, even when the patch id matches.

## Machine record

`vstack-verifier` owns the complete record fields and Verdict definitions. Every record also contains `proof_steps`, an array of objects with these fields:

- `id` is the step's unique nonempty string ID from the brief.
- `outcome` is `passed`, `failed`, or `unavailable`. A failed negative probe is `failed`; a required journey without its runtime is `unavailable`.
- `evidence` is a nonempty array of nonempty strings naming the action, observed result, and captured evidence paths. For unavailable proof, name the missing prerequisite and attempted route instead of inventing a log.

Record one outcome per ID per attempt. A later corrective run belongs in a separate attempt, except for the single infrastructure recovery below. Each new attempt runs the full required proof set. Preserve failed attempts and their evidence unchanged. Extra optional step outcomes cannot satisfy a differently named required step. Label optional observations in the brief. Keep each step's required or optional status after seeing its outcome.

A pre-check REFUSED record may have empty `proof_steps` and `evidence` arrays because no app checks ran. It still needs its identifier keys and reason notes under END-STATE step 6b, and it never passes. A passing legacy record without `proof_steps` is malformed, not a compatibility case.

A missing required runtime input, failed declared Restore, or unproven Python environment containment is a pre-check REFUSED. Preserve the refusal reason and any setup evidence. Do not record app checks that did not run.

After preparation, an unavailable required step gives an UNAVAILABLE Verdict, not FAIL or DRIFT. Include full matching identifiers and the evidence collected before the stop. Explain why the affected step could not supply proof.

### In-attempt infrastructure recovery

When the same Verifier reruns a required step under the own-run recovery rule, add one `recovery` object to that step. Its presence records that the Verifier spent the step's own-run recovery allowance, even if the rerun did not pass. The object has these fields:

- `earlier_runs` is an array containing exactly one object. Its `outcome` is `stopped`, its `stop_kind` is `tool_deadline`, `control_timeout`, or `host_failure`, and its `evidence` records the stop.
- `cause` and `repair` are nonempty strings. Record what stopped the earlier run and what run-owned repair allowed the rerun in the same head checkout.
- `run` is the recovery run. Record its observed `outcome` as `passed` if it passes, `failed` if it completes and shows wrong behavior, or `unavailable` if it yields no result. Its `evidence` records the rerun and what it showed. Use the same outcome for the step. Only `passed` satisfies required proof. A failed recovery of a required step gives a FAIL Verdict if no required step is unavailable.

Both runs' `evidence` fields follow the same nonempty array and string requirements as the step's `evidence`. A behavioral failure is not an infrastructure stop and cannot appear in `earlier_runs`. If a step stops and cannot be rerun, omit `recovery` and record the stop and reason in its unavailable proof. This exception adds no repair-and-retry cycle and does not carry passing steps into a later attempt.

## Caller checks

Decode the Verifier's actual completion text into its leading JSON record and separate omp-added isolation suffix as END-STATE step 6b requires. Save both unchanged. Check the actual suffix and every captured patch independently. A string inside JSON, a checker result, or a producer claim cannot prove isolation.

Run the shipped checker on the parent-owned expectations and decoded record:

```sh
bun <ship skill directory>/scripts/check-verdict.ts <expected.json> <record.json>
```

It exits 0 only for a structurally valid PASS or PASS+NOTES with matching identifiers, concrete evidence, every expected required step passed, and no cleanup error. It exits 2 for malformed inputs or nonpassing proof. Its JSON preserves a parsed record, lists problems, and returns `valid` separately so a valid REFUSED or UNAVAILABLE record keeps its Verdict.

The checker's `author_suite` comes from `expected.json`. Preserve it with the accepted record. The checker validates its shape. The caller checks the suite receipt and lineage before providing it.

`ok: true` is necessary, not sufficient for acceptance. `requires_review` is always true. The caller must still inspect evidence against each claimed passing observation, validate omp's isolation suffix and captured patches, read notes, and resolve `open_questions` through skill://implement/END-STATE.md step 6b's Settle-or-ask and proof rules. The checker validates string shapes, not evidence truth or human consent. It neither publishes nor mutates inputs.

For a recovered step, review both runs' evidence. Confirm the earlier run stopped for the declared infrastructure reason and did not report a behavioral failure. Verify that the same Verifier used the same usable head checkout and restore, made only a safe run-owned repair, and spent its allowance on one rerun. Inspect the rerun's evidence against the passing observation and retain the step's runtime deadlines. The checker validates the record's shape and consistent outcomes, not these facts.

Only after all END-STATE step 6b guards pass may implement or ship accept the Verdict. Preserve the expected set, unchanged record, checker output, actual isolation suffix, and evidence together. Missing, failed, or unavailable required proof blocks PASS and PASS+NOTES acceptance regardless of optional notes. A valid `cleanup_error` independently makes proof unavailable, even with complete passing steps.
