# Isolated-worker lifecycle

A parent owns its isolated workers' results. It lands or holds their patches, saves useful work outside their checkouts, and keeps a worker available while a question needs it. It releases no worker, so every checkout stays on disk when the run ends. The shared contract is `plugin/skills/vstack-fan-out/WORKER-LIFECYCLE.md`.

## Sub-features

- `worker-status` locates each worker's checkout through the read-only `worker-clone.ts status` command.
- `worker-implementer` returns a real patch that lands through a non-isolated merger.
- `worker-fixer` holds a review-fixer patch while its question is unanswered. After a scripted answer, a merger lands the fix.
- `worker-early-stop` keeps a third worker's unlanded patch readable outside its checkout.
- `worker-no-release` checks that no transcript call releases a worker and that all three checkouts are on disk before the parent exits.

## How to get to it (user POV)

- Run `/skill:implement-spec` for a spec whose tickets need isolated implementers and review fixes.
- Locate a worker with `worker-clone.ts status <agent-id>` from the original source checkout.

## Driving it with worker-lifecycle.ts

### Readiness

Step `worker-lifecycle-readiness`: Resolve `scripts/worker-lifecycle.ts` and the fixture's `omp` and `git`. Use [checkout and RPC readiness](../READINESS.md#omp-rpc) and require actual omp discovery. In a disposable parent session read the supported isolated-worker tools; run `worker-clone.ts status` for a nonexistent disposable child ID. Require `unknown`. This preflight has no dependency Restore and needs no real account. Preserve the observations and remove the disposable parent fixture.

### Journey

Preconditions:

- Follow the baseline and Doctor steps in `README.md`.
- Use a new `VERIFY_RUN_DIR`. The helper configures isolation only in that run's throwaway omp home.
- The checkout contains the status CLI. The helper invokes that checkout's script, not the installed plugin's script.
- Use real omp and an installed real ovnfs daemon. The helper asks `ovnfs --json status` under the calling home, then uses the returned state and mount for both the throwaway omp wrapper and worker-status lookups. The public status command honors `OVNFS_STATE` and `OVNFS_MOUNT` when set. The helper changes no machine settings.

Step `worker-lifecycle-drive`: Run:

```sh
bun "$SKILL_DIR/scripts/worker-lifecycle.ts" "$CHECKOUT" "$VERIFY_RUN_DIR"
```

The helper uses `drive.ts` with one serialized provider-reply queue. It starts a fresh parent session with the plugin linked and a committed disposable integration repository. All worker edits, patch capture, non-isolated mergers, and commits run through real omp tools. The stub replaces only the model provider.

A successful command prints `lifecycle: passed`. Check these files before Cleanup:

- Step `worker-lifecycle-implementer`: `lifecycle/implementer.patch` holds the implementer's patch, and `lifecycle/parent.json` names its integration commit.
- Step `worker-lifecycle-fixer`: `lifecycle/fixer-question.json` records the unanswered question, the held patch path, and the `present` worker. `fixer-answer.json` records the scripted fixture answer separately. `parent.json` names the later landing commit.
- Step `worker-lifecycle-early-stop`: `lifecycle/early-stop.json` records the unfinished worker and its held patch. Read `lifecycle/protected.patch` and require `preserve this unfinished work`. It is outside every worker checkout and did not land.
- Step `worker-lifecycle-present`: `implementer-final.status.json`, `fixer-final.status.json`, and `protected-final.status.json` report each worker `present`. The parent wrote them in its last cell, after it checked each checkout directory on disk, so both observations precede its exit. `final-listing.json` lists the same three checkouts.
- Step `worker-lifecycle-no-release`: `lifecycle/session/` holds the parent, worker, and merger transcripts. Run `bun "$SKILL_DIR/scripts/release-calls.ts" "$VERIFY_RUN_DIR/lifecycle/session" $(jq -r '.workers[].id' "$VERIFY_RUN_DIR/lifecycle/parent.json")`. Require exit 0 and empty `removed` and `unresolved` arrays.
- Step `worker-lifecycle-passed`: `lifecycle/passed.json` names both integration commits, the held patch, all three workers, and `release_calls: 0`. Inspect the repository with `git show <commit>:lifecycle.txt`: the implementer commit contains `implemented`, and the review-fixer commit contains `reviewed`.
- Step `worker-lifecycle-rpc`: `worker-lifecycle/rpc.jsonl` contains the actual tool results and a final `get_state` response. Require no failing `tool_execution_end` frame.

After the parent exits, omp can remove the checkouts by its own rules. The helper removes only checkouts whose name, path, and fixture source match a saved worker status. It records each attempt and any skipped mismatch in `lifecycle/harness-cleanup.json`. An empty array means that omp left none. The run under test does not perform that deletion.

Step `worker-lifecycle-nondefault-namespace`: Repeat the drive in a new Verify run with an owned daemon. Create a fresh, short temporary directory and a disposable `HOME`:

```sh
T=$(realpath "$(mktemp -d /tmp/vstack-ovnfs.XXXXXX)")
H="$T/home"
mkdir -p "$H/.o2"
printf 'state: %s\nmount: %s\n' "$T/state" "$T/mount" > "$H/.o2/ovnfs.yml"
```

Start the daemon with `env -u OVNFS_STATE -u OVNFS_MOUNT HOME="$H" ovnfs start`. Save the start result and `env -u OVNFS_STATE -u OVNFS_MOUNT HOME="$H" ovnfs --json status` to the Verify run. Require that both paths equal the config and retain the PID.

Run the helper with that same `env -u OVNFS_STATE -u OVNFS_MOUNT HOME="$H"` prefix. Compare `lifecycle/ovnfs-status.json` with the captured status. Call the generated `data/ovnfs` wrapper with `--json status` under `HOME="$VERIFY_RUN_DIR/data/home"` and those variables unset. Require the same state and mount. Require every saved worker identity to be on that mount. This exercises discovery without environment overrides and verifies both consumers against the running daemon.

Before stopping this daemon, run `ovnfs --json status` with the original disposable HOME and no overrides. Require the recorded PID, state, and mount. Stop only that daemon using the same environment and `ovnfs stop`. Retain discovery, run, and teardown evidence before deleting the temporary directory. Leave the original user's daemon and home unchanged.

Step `worker-lifecycle-namespace-overrides`: Repeat the owned-daemon drive above in a new Verify run, with a fresh `T`, `H`, and config. Use `env HOME="$H" OVNFS_STATE="$T/override-state" OVNFS_MOUNT="$T/override-mount"` for the daemon start, caller status, helper, teardown status, and stop commands. Require status and the helper's discovery to agree on the two override paths, not the config paths. Call the generated wrapper in the throwaway omp home with both override variables unset, as in the config-only drive. Require the wrapper and the saved worker identities to use the override namespace. Keep the same run and teardown evidence.

Run `bun test --timeout 30000 tests/worker-lifecycle.test.ts` and save the result as separate CLI proof. The command-boundary fixture observes status in the caller's home and the configured wrapper in the throwaway home. Both paths arrive unmodified, including when the caller overrides them. The same file checks that the transcript audit counts worker releases and not service stops. This test does not exercise real isolated work.

Step `worker-lifecycle-cleanup`: Run Doctor again and then Cleanup as the Verify skill says. Require exit 0 for each attempted removal in `harness-cleanup.json`. Check that the helper skipped any mismatches. Cleanup removes the disposable repository and home, not the patch copies, transcripts, raw RPC proof, or lifecycle records. Confirm those evidence files survive.

Step `worker-lifecycle-parent-vs-head`: Probe the base CLI without checking out the base: `T=$(mktemp -d); git archive <base> plugin/skills/vstack-fan-out/scripts plugin/skills/vstack-worktree/scripts | tar -x -C "$T"; bun "$T/plugin/skills/vstack-fan-out/scripts/worker-clone.ts" processes X --before /dev/null`. A base that still has the process check accepts the arguments, then fails with `JSON Parse error` on the empty status file. Run the same arguments against the head and require exit 2 with `usage: worker-clone.ts status <agent-id>...`. There is no meaningful executable red test for prose.

This scripted drive proves that the operations work and leave the checkouts in place. The stub writes the replies, so the drive does not prove that a model stays silent about cleanup. The [run ending check](README.md#run-ending-check) in the native recipes covers that.

## Gotchas

- `process.execPath` inside omp's JavaScript eval is the omp executable, not Bun. Invoke the status script with `bun`.
- Keep each foreground bash and eval call under 60 seconds. Since omp 19.4.10, RPC has no setting to extend that window. If a cell moves to the background or returns before its merger finishes, the parent can consume the merger's next reply.
- The parent waits for each worker and non-isolated merger with `agent().wait()`. End their turns with text so omp completes the child and gives the queue back to the parent. The parent uses omp's patch capture notice, not a structured `yield` result.
- omp standardizes equivalent `/private/var` and `/var` source paths on macOS before computing run-record identity. The status CLI must match that spelling while keeping listing paths canonical.
- A failed drive may still have a successful RPC prompt result. Missing `lifecycle/passed.json`, a failed tool frame, or a failed assertion means the lifecycle proof failed. Preserve diagnostics and run Cleanup before starting a new run.
