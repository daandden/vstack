# Verifier journal

The Verifier writes progress outside its Isolated clone. The delivery coordinator wakes when a form waits or the attempt is lost. Only the current coordinator can relay an answer. The journal does not provide a Verdict.

## Sub-features

- `relay`: A waiting controller receives the current coordinator's recorded answer exactly once.
- `lease`: The previous coordinator cannot publish or answer after takeover.
- `loss`: The watcher reports the exit of the actual Verifier eval kernel without manufacturing independent proof.
- `relabel`: A lost attempt gets one recovery in its own lane. Another lane, attempt ID, or resume cannot restart the same proof until that recovery completes.

## How to get to it (user POV)

- Run implement through committed-head verification or run ship on a PR that needs a fresh Verdict. Keep the coordinator live while the Verifier drives a pending form.
- Use the journal CLI to review progress and relay evidence. Read the actual omp completion separately for acceptance.

## Driving it with scripted omp transport

### Readiness

Step `verifier-journal-readiness`: Resolve `scripts/verifier-journal.ts` and `scripts/drive.ts` in the Verify skill and `plugin/skills/ship/scripts/verifier-journal.ts` and `verifier-progress.ts` in `CHECKOUT`. Require readable sources. The ready-to-run controller needs no Restore. Run the [checkout and omp RPC probes](../READINESS.md) in a separate marked run. Keep the correct checkout and controller observations, the wrong checkout and controller refusals, the submitted `form` response frame, and cleanup evidence. The probes use only localhost and no real credential.

### Journey

Preconditions: Use the baseline from [the feature index](README.md). Require the `ovnfs` and isolation backend checks from the worker lifecycle contract. Use fresh run directories in the marked Verify Scratch folder. The helper derives a separate `${VERIFY_RUN_DIR}-app` for the waiting controller. The model transport stays on localhost.

- Step `verifier-journal-relay`: Run `bun "$SKILL_DIR/scripts/verifier-journal.ts" "$CHECKOUT" "$VERIFY_RUN_DIR"`. Read `journal/pending.json` for the actual kernel start identity and the pending form before a response. Read `journal/superseded-publication.json` and `journal/superseded-answer.json` for old-lease refusals. Compare `journal/coordinator-answer.json` with `${VERIFY_RUN_DIR}-app/waiting-app/ui-responses.jsonl`. Require the actual controller to receive the recorded submitted value, `journal/settled.json` to show delivery and completion, and `journal/relay-completion.json` to retain omp's separate isolation notice.
- Step `verifier-journal-lost`: Read `journal/lost.json` for the recorded start and the watcher stop with `reason: "dead-kernel"` for that same PID and native start identity. No `complete` event or usable Verdict should appear for the lost attempt.
- Step `verifier-journal-relabel`: Run `bun test --timeout 30000 tests/verifier-journal.test.ts -t 'a lost attempt gets one recovery|a completed recovery releases'` from `CHECKOUT`. Require a refusal for a fresh start of the lost proof in another lane, one accepted recovery in its own lane, `recovery-used` after that recovery is lost, a refusal for a restart after resume, and a fresh start for a repaired head. Require a refusal beside an active recovery and a fresh start with the same proof after that recovery completes. This CLI case uses the real journal and ledger, not a model.
- Cleanup: Retain the two drives' actual RPC, scripted provider, run journal, and completion evidence. Run `bash "$SKILL_DIR/scripts/cleanup.sh" "${VERIFY_RUN_DIR}-app"` and `bash "$SKILL_DIR/scripts/cleanup.sh" "$VERIFY_RUN_DIR"`. Only release isolated workers under the worker lifecycle contract. If the supported route does not establish release, preserve the checkout identity and report it retained.

## Gotchas

- The coordinator pick in this recipe comes from a scripted RPC client. It proves relay transport and coordinator fencing, not human consent, a bound Flow publication, or native-model instruction following.
- Pending, stop, and complete events are liveness observations. Never substitute them for the actual Verdict and omp isolation notice.
- A controller that exits is not an exited eval kernel. Use the CLI regression's PID reuse and injected-heartbeat cases to distinguish those observations.
- omp 19.4.10 removed `async.enabled`. In RPC mode no setting keeps an eval cell in the foreground past omp's 60-second window, because `async.printWake` applies only to print and JSON modes. The coordinator's scripted cell finishes in seconds. Keep it well under 60 seconds: a backgrounded cell hands the next stub reply to the wrong agent.
