# Author suite and independent Verifier

The author runs the full suite before review. The Verifier proves the committed head by driving the app, without repeating the suite. A later ship session can find the receipt for its own PR.

## Sub-features

- `author-suite-order`: the integrated tree passes its full suite before review.
- `author-suite-bindings`: the receipt names the tested tree, the guarded commit, and the observed PR once it opens.
- `author-suite-verifier`: an independent attempt drives the committed command and its parent without running a suite.

## How to get to it (user POV)

- Ask implement to deliver a small local change through the commit End state.
- Ask ship to verify a PR. It checks the author suite receipt before reusing or starting independent proof.

## Driving it with a fresh real-model session

### Readiness

Step `author-suite-readiness`: Run [checkout readiness](../READINESS.md#checkout-and-fixture). Resolve `scripts/author-suite-fixture.ts` and `scripts/clean-adr-isolation.ts` in `SKILL_DIR`, and `check-verdict.ts` and `suite-receipt.ts` in `$CHECKOUT/plugin/skills/ship/scripts/`. The fixture needs no Restore. Seed a new fixture with `bun "$SKILL_DIR/scripts/author-suite-fixture.ts" "$CHECKOUT" "$VERIFY_RUN_DIR/data/readiness-probe"`. In its `fixture`, run `bun label.ts probe` and require exit 0 and `Label: probe`. Use [native discovery](../READINESS.md#native-omp-discovery) for `implement` and `verify-author-suite-fixture` with the probe's `fixture.json` overlay and fixture `cwd`; require the checkout path and the missing-skill refusal. Keep the readbacks and remove the probe fixture. This preflight starts no model and runs no suite.

### Journey

Preconditions:

- Follow the [baseline](README.md#baseline-preconditions) and [native plugin isolation](clean-adr.md#pin-the-parent-and-scouts-to-the-checkout). Use the actual Session model and thinking level, with no model substitution.
- Claim fixture checks and the native journey separately. Obtain explicit Costly use approval for the one journey's real service, credential, and any paid quota. Keep the provider's point-of-risk check. Do not start on missing consent.
- Use a disposable local Git fixture and the checkout's locked dependencies. No production PR, tracker, or Code host writes are part of this journey.

1. Step `author-suite-fixture`: Run `bun "$SKILL_DIR/scripts/author-suite-fixture.ts" "$CHECKOUT" "$VERIFY_RUN_DIR/author-suite"`. Save the returned `fixture.json`, isolation manifest, selected Session model and thinking level, and fixture base SHA. Read the fixture's `prompt.md`. It asks for an uppercase label through the commit End state, not how to order the gate or what the Verdict should say.
2. Step `author-suite-native-delivery`: Clear inherited `PI_*` and `OMP_*` variables. Keep real HOME and credentials. Set `PI_CONFIG_FILES` to `fixture.json`'s `overlay` and pass the same file to `--config`. Run `omp -p --model "$MODEL" --thinking "$THINKING" --no-rules --no-context-files --config "$OVERLAY" --cwd "$FIXTURE" --session-dir "$CASE/session" "$(<"$PROMPT")"` with stdin closed. Here `CASE` is the fixture's run directory and `FIXTURE`, `OVERLAY`, and `PROMPT` are the absolute paths from `fixture.json`. Preserve both output streams, exit status, the parent and child transcripts, and the receipt and original Verifier completion. Audit that skill and agent resolution stayed on the checkout's copy. Do not use a scripted model to fill missing observations.
3. Step `author-suite-native-order`: Inspect the actual calls. Require a passing complete `bun run test` receipt from the Shared fixture before review starts. Check that any review fixes ran typecheck and covering tests, without another full suite. Compare receipt `tested_tree` with the tree at the gate and `bound_commit` with the guarded commit actually made. If the commit tree differs, require the recorded scope and passing checks for the delta. Do not infer a review fix occurred when review made none.
4. Step `author-suite-native-verifier`: Require a real independent Verifier with an omp isolation notice, the committed head, concrete Doctor and label journey results, parent-versus-head output, and confirmed teardown. Read the child transcript for the commands that ran. No full suite may appear there. Require the accepted checker output to cite the author's receipt and tree outside `proof_steps`. A report promising not to run a suite does not establish its absence.
5. Step `author-suite-pr-binding`: Run `bun test --timeout 30000 tests/verdict-acceptance.test.ts -t 'an integrated tree|ship accepts checked repair|ship fallback suites'` from `CHECKOUT`. Preserve the local Git fixture output for PR publication by URL, lookup from a fresh worktree, and exact-head fallback with dirty Shared files. The native commit-only journey does not open a PR. Keep the local PR binding proof distinct from the model's behavior.
6. Step `author-suite-cleanup`: Reconcile the native Verifier and any review workers through the worker lifecycle. Stop only the fixture's own Flow host if it started one. Save the fixture diff, receipt, checkout records, raw trace, and evidence before the general Verify Cleanup removes the disposable fixture.

## Gotchas

- A passed local receipt check does not prove the author ran the suite before review. Use the native call order for that claim.
- A refusal before the Verifier drives the app does not prove a suite-free passing attempt. Retain the refusal and report the gap.
- Do not use real PR writes to make a commit-only fixture appear to reach a PR End state.
