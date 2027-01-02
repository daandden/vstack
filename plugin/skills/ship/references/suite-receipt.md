# Author check receipts

An author check receipt records the checks that covered a delivery's change before review. Use `bun <ship skill directory>/scripts/suite-receipt.ts <operation> <request.json>`. The script and the `author_suite` field keep their original names. Save each request and result with the delivery evidence. Every operation takes `repo`, the absolute Shared Git toplevel. `receipt` is the absolute path of a receipt in the delivery's Scratch entry. Use a new path for each run. The CLI returns `ok: false` and exits 2 on a refusal or nonpass. Preserve failed attempts.

## Run the author gate

1. Select the checks for the whole integrated change under skill://implement/END-STATE.md's "Check selection". Run them after the integrated work and Verify skill development checks, before review. In vstack, `bun scripts/vstack-maintain.ts gates --tests <files>` is a scoped gate. The full gate is the same command without `--tests`.
2. Declare the intentional untracked dependencies or runtime inputs in `inputs`, an absolute JSON file of checkout-relative paths. Omit `inputs` when there are none. Keep source paths out of this declaration. The CLI refuses undeclared ignored inputs and source links that leave the tested tree.
3. Claim each check's actual use in the delivery ledger. Run `run` without an outer tool deadline. Preserve the commands' own deadlines. Supply:
   - `commands`: the selected checks as an array of exact argv arrays, in run order.
   - `scope`: `static`, `scoped`, or `full`. Use `full` only for the project's complete suite.
   - `rationale`: why the checks cover the changed behavior and affected callers. Map each required case, including every named edge case, to the assertion that checks its expected result.
   - `branch` as the recorded remote branch, `local_branch` as the recorded local branch when they differ, plus `receipt` and `repo` as above.
4. Before review, require `ok: true` and confirm that each mapped assertion ran and passed in a recorded check. A separate probe or a rationale alone cannot prove a case. Report any missing case as a proof gap. Keep `tested_tree`, each check's output, and the receipt in the run record. In vstack preserve the maintainer gate report, whose `testFiles` shows a scoped selection.

`run` records the Git tree of the actual working source with a temporary index, before and after execution. It does not move HEAD or stage the checkout's working changes. It writes the receipt as `incomplete` before the first check and runs the checks in order, stopping at the first failure. The receipt records the starting commit, delivery branch, scope, rationale, inputs, tested tree, and each check's command, exit status, signal, and output paths. It starts unbound.

A `run` or `fallback` request saved before this rule names one `command`, and the CLI refuses it. Rebuild the request with `commands`, `scope`, and `rationale` from a fresh check selection. Do not convert the old command into a selection.

A receipt that passed proves only its recorded scope. Diagnose any other result before a fresh run:

- `failed`: a check exited nonzero. Read its output for a test failure or an application defect.
- `unavailable`: a check stopped on a signal, or the inputs changed during the run. Find the interruption or the change.
- `incomplete`: the CLI itself stopped, as under a tool cutoff, before it recorded an outcome. Read the partial outputs.

## Bind the commit and PR

Each later change carries matching evidence for exactly its delta, in `reviewed`. For a version 2 receipt, `reviewed` has `from_tree`, `to_tree`, `scope`, `rationale`, and `checks`. `checks` is a nonempty array of `{ command, exit_code, stdout, stderr }`, with the argv array, exit code 0, and absolute output paths of passing checks that ran on `to_tree`. A behavior-preserving change can use `scope: "static"` with only the static check. Supply this object only after the recorded checks passed on that delta. Do not claim an unexplained difference as a checked change.

A version 1 receipt is a full-suite receipt from before this rule. The CLI keeps its version 1 format and never adds a scope. Its later changes still need `reviewed` with `from_tree`, `to_tree`, `typecheck` (absolute evidence path), and `tests` (nonempty array of absolute covering-test evidence paths). It cannot record a change that only a static check covers. For such a change, run a fresh version 2 receipt on the current head, with checks selected for the whole change, and bind and publish that receipt instead.

- `bind` takes `receipt` and the guarded branch tip as `commit`. Bind implement-spec's integration commit early only when its tree equals `tested_tree`. Otherwise wait for the guarded step 6 commit. If the commit differs from the tested tree, supply `reviewed` for exactly the recorded review fixes.
- `advance` accounts for a later checked commit. Supply `branch`, the last accounted-for commit as `previous`, the new commit as `head`, `kind: "scoped"`, and `reviewed` as above. `scoped` is the recorded kind for a checked commit of any scope, `static` and `full` included. Record one call per commit. Before the PR is open, pass the `receipt` path and omit `pr`. After it opens, pass its observed `pr` URL. Only record real repair or review-fix commits under the existing authorized route.
- `publish` takes `receipt`, `pr` (the full URL from `read-pr`), `branch` (its observed head branch), and `head` (its full observed commit ID). It binds the receipt to that PR and records a pointer in `~/.vstack/suite-receipts/` by the repository-qualified PR URL. The pointer and receipt stay local. A subsequent ship session uses the same index regardless of worktree. Only a disposable fixture supplies an explicit absolute `index` override.

## Check a PR before proof

1. Fetch the exact commits from `read-pr`. Run `check` with `pr`, `branch`, and `head`, omitting `receipt` to find the indexed one. Keep the result. It requires a passing receipt for this PR and branch, a bound commit that is an ancestor of the observed head, and a record of every subsequent change in the delivery's branch history. For a recorded base update, the merged base history is covered by that update, not by a list of separate feature commits. Its `author_suite` names the receipt, the tested tree, and, for a version 2 receipt, the scope.
2. On a missing or unusable receipt, run `fallback` before starting a Verifier or accepting a reused Verdict. Select the checks for the PR's whole change under the same "Check selection" rules. Supply the same observed PR identity, `repo`, a new `receipt` path, `commands`, `scope`, `rationale`, a new `checkout` record path outside the checkout, and an absolute `inputs` JSON file. Use `[]` for no runtime inputs. Classify and claim each check's use as above. Run it as the author from the Shared checkout on its exact-head view. The helper uses the Shared repository to make and remove an ovnfs view at the fetched head. It does not stash, switch, or run from the working bytes of the Shared branch. Use only declared runtime inputs in the temporary view. Unrelated tracked, ignored, and untracked files in Shared are neither moved nor borrowed.
3. A passing fallback is bound and indexed for the observed PR. Run `check` again to obtain `author_suite`. Use this object as caller-owned provenance beside any accepted Verdict. Preserve the earlier failure. After each authorized repair on the newly observed head, diagnose the failure and run the selection again. Without an authorized repair route, hold verification and report the failing check. The fallback grants no permission to edit, commit, or push to the PR. A failed view removal leaves a passing receipt valid. The result's `cleanup_error` keeps the failure.

An older vstack reads a version 2 receipt as not passing. Its ship then runs its own full-suite fallback instead of reusing the receipt.

For a conflict-free Code host `update-branch`, call `advance` with `pr`, `branch`, `previous`, and `head`, `kind: "base-update"`, the merged `base` SHA, and the absolute `evidence` path for the operation and PR readback. The CLI checks both parents and the conflict-free merge tree. Retargeting without a head change needs no commit record. An unexplained update or a conflicting merge does not extend the receipt. Check again at the new head before proof reuse or landing.
