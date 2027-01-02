# Verdict records and required proof

The caller owns the required proof set. Before delegating, save `expected.json` in the attempt's Scratch entry and give the Verifier the required steps. Include every required readiness, build, Doctor, Launch, journey, negative probe, parent-versus-head comparison, and app teardown step selected from the ticket and Verify skill. Give each step a unique stable ID and describe its action and passing observation. Required native proof stays required when the native runtime is unavailable, and a local substitute cannot pass it. The author's checks are not Verifier steps. Neither is the Verifier's removal of its own head checkout, so leave that removal out of `required_steps` and `plan.json`.

The expected record has full `head_sha` and `base_sha` strings, the caller's computed stable `patch_id`, and a nonempty `required_steps` array of unique nonempty string IDs. An empty diff has an empty string patch id. The required `human_needed_steps` array lists the unique IDs in `required_steps` that need a human answer. Use `[]` when none do. For example:

```json
{
	"head_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
	"base_sha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
	"patch_id": "cccccccccccccccccccccccccccccccccccccccc",
	"required_steps": ["label-readiness", "native-journey", "app-teardown"],
	"human_needed_steps": [],
	"author_suite": {
		"receipt": "/absolute/scratch/suite.json",
		"tested_tree": "dddddddddddddddddddddddddddddddddddddddd",
		"scope": "scoped"
	}
}
```

For delivery, `author_suite` is the object that the [author check receipt](suite-receipt.md)'s `check` returns: the receipt's absolute path, its full tested tree ID, and its `scope`. A version 1 receipt has no `scope`; leave it out rather than adding one. Preserve `author_suite` alongside the Verdict, not in the producer's record or the required-step set. It never satisfies a proof step. The tested tree can differ from the final head's tree because later review fixes have their own recorded checks. Direct non-delivery checks omit `author_suite` when no author gate applies.

Before starting a Verifier, resolve any nonempty `human_needed_steps` by changing the proof plan under the existing proof and waiver rules. A scripted answer can prove scripted transport and recording. It cannot prove required human consent or replace mandatory native proof.

Keep these expectations separate from the Verifier's report. A producer's own `required_steps` field cannot remove a requirement. A new required step invalidates reuse of a record that does not cover it, even when the patch id matches.

## Proof plan and admission

Before each attempt, save a `plan.json` beside `expected.json`. It lists every project command the required steps use, including readiness, build, Restore, Doctor, journey setup, and app teardown. Name each required step at least once. Plan no step outside `required_steps`. Give each command one of these kinds:

- `script`: a script in a committed JSON manifest, with `manifest` as the checkout-relative path and `name` as the key in its `scripts` object.
- `path`: a committed file, with `path` checkout-relative.
- `executable`: a bare program `name` found on the caller's PATH outside the Shared checkout's working tree, such as `bun` or `git`.
- `helper`: an absolute `path` to a Verify skill or vstack helper outside the Shared checkout's working tree, such as a Private-mode Verify skill or a ship script.

`target.paths` lists the checkout-relative paths of the work under proof that this run owns in the Shared checkout. Take them from the run record, not from a listing of committed files: list every path the run changed, committed or not, so admission catches work the run left uncommitted. implement lists every path it changed for the head. ship lists every path of its own authorized repair, or `[]` when it owns no work in the Shared checkout.

```json
{
	"target": { "paths": ["src/label.ts"] },
	"commands": [
		{ "step": "label-readiness", "kind": "script", "manifest": "package.json", "name": "doctor" },
		{ "step": "native-journey", "kind": "path", "path": ".omp/skills/verify-app/scripts/drive.ts" },
		{ "step": "native-journey", "kind": "executable", "name": "bun" },
		{ "step": "app-teardown", "kind": "helper", "path": "/absolute/vstack/skills/verify-app/scripts/stop.ts" }
	]
}
```

Run the caller-side admission immediately before starting the attempt:

```sh
bun <ship skill directory>/scripts/prepare-verifier.ts pre-spawn \
	--shared "$shared_checkout" --scratch-dir "$scratch_dir" \
	--session-id "$scratch_session_id" --expected "$expected_json" --plan "$plan_json"
```

It refuses with `ok: false` and exit 2 when `expected.json` lacks full SHAs, a commit is missing from the Shared checkout, a required step needs a human, a target path has staged, unstaged, or untracked work, or a planned command does not resolve. It resolves scripts and paths from the head commit's tree, never from the Shared working files or the Shared HEAD, and it runs no planned command. Unrelated edits elsewhere in the Shared checkout stay as they are. On success, keep the returned `commands` with their `resolved` values as the attempt's resolved proof commands. An admission refusal is the caller's unavailable proof, not a Verifier REFUSED record.

## Machine record

`vstack-verifier` owns the complete record fields and Verdict definitions. Every record also contains `proof_steps`, an array of objects with these fields:

- `id` is the step's unique nonempty string ID from the brief.
- `outcome` is `passed`, `failed`, `unavailable`, or `not-run`. A failed negative probe is `failed`; a required journey without its runtime is `unavailable`. `not-run` marks a step the Verifier did not start because a step it depends on failed or was unavailable.
- `blocked_by` appears only on a `not-run` step. It names the step whose outcome stopped this one. That step is `failed` or `unavailable`, or is itself `not-run` with a chain that ends at one.
- `evidence` is a nonempty array of nonempty strings naming the action, observed result, and captured evidence paths. For unavailable proof, name the missing prerequisite and attempted route instead of inventing a log. For a `not-run` step, name the dependency and the blocking evidence.

Record one outcome per ID per attempt. A later corrective run belongs in a separate attempt, except for the single infrastructure recovery below. Each new attempt runs the full required proof set. Preserve failed attempts and their evidence unchanged. Extra optional step outcomes cannot satisfy a differently named required step. Label optional observations in the brief. Keep each step's required or optional status after seeing its outcome.

A pre-check REFUSED record may have empty `proof_steps` and `evidence` arrays because no app checks ran. It still needs its identifier keys and reason notes under END-STATE step 6b, and it never passes. A passing legacy record without `proof_steps` is malformed, not a compatibility case.

A missing required runtime input, failed declared Restore, or unproven Python environment containment is a pre-check REFUSED. Preserve the refusal reason and any setup evidence. Do not record app checks that did not run.

After preparation, an unavailable required step gives an UNAVAILABLE Verdict, not FAIL or DRIFT. Include full matching identifiers and the evidence collected before the stop. Explain why the affected step could not supply proof. A step marked `not-run` because of a dependency is not an unavailable step.

### Dependent steps after a conclusive result

When readiness or another step fails conclusively, the Verifier keeps running the steps that do not depend on it, including Doctor where it can run and mandatory teardown. It records each dependent step as `not-run` with `blocked_by`. A valid FAIL or DRIFT with `not-run` dependents stays that FAIL or DRIFT. A required step that could not run for an independent reason is still `unavailable` and makes the Verdict UNAVAILABLE. A `not-run` step never passes, never satisfies PASS or PASS+NOTES, and never carries a `recovery` object.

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

It exits 0 only for a structurally valid PASS or PASS+NOTES with matching identifiers, concrete evidence, and every expected required step passed. It exits 2 for malformed inputs or nonpassing proof. Its JSON preserves a parsed record, lists problems, and returns `valid` separately so a valid FAIL, DRIFT, REFUSED, or UNAVAILABLE record keeps its Verdict. `proof` classifies the result for the caller: `passed` with `ok: true`, `failed` for a valid FAIL or DRIFT, `unavailable` for any other valid nonpassing record, and `malformed` when `valid` is false. A valid `cleanup_error` adds no problem and does not change `proof`. A blank or non-string value is malformed.

The checker's `author_suite` comes from `expected.json`. Preserve it with the accepted record. The checker validates its shape. The caller checks the author check receipt and lineage before providing it.

`ok: true` is necessary, not sufficient for acceptance. `requires_review` is always true. The caller must still inspect evidence against each claimed passing observation, validate omp's isolation suffix and captured patches, read notes, and resolve `open_questions` through skill://implement/END-STATE.md step 6b's Settle-or-ask and proof rules. The checker validates string shapes, not evidence truth or human consent. It neither publishes nor mutates inputs.

For a recovered step, review both runs' evidence. Confirm the earlier run stopped for the declared infrastructure reason and did not report a behavioral failure. Verify that the same Verifier used the same usable head checkout and restore, made only a safe run-owned repair, and spent its allowance on one rerun. Inspect the rerun's evidence against the passing observation and retain the step's runtime deadlines. The checker validates the record's shape and consistent outcomes, not these facts.

Only after all END-STATE step 6b guards pass may implement or ship accept the Verdict. Preserve the expected set, unchanged record, checker output, actual isolation suffix, and evidence together. Missing, failed, unavailable, or not-run required proof blocks PASS and PASS+NOTES acceptance regardless of optional notes.

## Posted copy

Summaries of a Verdict and the copy on a PR or Flow page leave out `cleanup_error` and any note about it. Make the copy from the saved record and keep that record unchanged. The field is optional, so the copy is still a valid record.
