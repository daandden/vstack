---
name: ship
description: Isolated PR verification and bottom-up merges.
disable-model-invocation: true
---

# Ship

You own what lands. Verify each PR independently, land only the verified run from the bottom, then keep your hands off the stack. Shipped ends at merge. Deploys and releases are outside this skill.

Accept the caller's chain facts. Follow these rules in skill://implement/END-STATE.md:

- [Check selection](../implement/END-STATE.md#check-selection) and [Repeat no work](../implement/END-STATE.md#repeat-no-work): author checks and retries.
- Step 0a: the chain facts, Code host routing, and the reuse of the vstack root and Scratch dir.
- Step 4: Verify discovery and link repair.
- Step 6b: [Start and accept one attempt](../implement/END-STATE.md#start-and-accept-one-attempt), the one path that admits, starts, watches, and accepts each Verifier attempt, and the accepted Verdict.

Follow `skill://flow-page`'s "Stage entry/exit line" and "Every ask in a Flow" for all user questions through `ask`, including Flow CLI publication and separate answer recording. Follow END-STATE.md's "Publish delivery progress" and track verification and landing tasks per PR.

Write the Flow question so the title and each label stand alone. Explain what changes for the user, not the mechanism. Use at most 60 words across `title`, `description` and `example`. Keep file names, paths, ADR numbers and skill names out of those fields and the labels. Give one concrete example for a new idea.

Give each option one gain and one cost. Mark exactly one `as_today: true` or explain `brief.no_as_today`. Give the recommendation in one line. Say how hard the choice is to undo. Use a deciding figure only to distinguish the options: one captured Pele flowchart, at most six nodes, with each option letter on an arrow of the same style. Settle what you can check yourself. In `round.now`, say what is settled; leave counts and next actor to the reader. A rewrite asks the same decision.

Use `bigger` for a bigger decision. Use `clears` when the question stands in for a blocker. A blocker's text says what it waits for and how to clear it. A figure on a Result about a decision shows what was chosen, not the choices again.

## 0. Establish the frontier

For a fresh standalone ship run, [initialize one ledger](../tdd/references/costly-use.md#initialize-once) for the stack in this run's Scratch entry. On resume use the recorded path. In a chained run, use the delivery caller's recorded ledger instead. Hold affected proof if the original is unavailable.

Open or resume [one run journal and coordinator lease](references/verifier-journal.md) for the entire stack. Keep distinct attempt IDs and proof lanes per PR. The lease holder alone starts attempts, publishes questions, asks, and records answers and approvals. It passes the current lease to each worker it starts while the journal is open, so the worker's development-check claims succeed.

Take the PR or bottom-to-top stack from the caller. Resolve the default branch through `default-branch`. Read each PR's base, head, state, checks, review state, and merge state through `read-pr`. Freeze the bottom-to-top PR numbers for this pass. Confirm that each descendant depends on the previous PR. Keep independent work outside this chain.

If the frontier is not merge-ready, run skill://babysit in drive mode first with the chain facts. Continue only after its blockers clear. ship changes a branch only through `update-branch` in step 4, and never rebases or force-pushes. The caller owns each conflict and each step 2 move through the Conflict owner in END-STATE step 7.

## 1. Verify every PR independently

Never verify your own PRs. Only a Verdict from an agent that did not write the code counts, because an author checks what it meant to build. CI green and approving bot reviews are not Verdicts, because neither runs the change as a user would.

Fetch each exact base and head commit. Read the base and head SHAs from `read-pr`; do not substitute the default branch for a stacked PR's parent. Compute each PR's stable patch id with the three-dot diff in END-STATE step 6b. Read [the required-proof contract](references/verdict-record.md) and derive the current caller-owned required proof set for each PR before delegation or reuse. Reuse a caller's accepted Verdict only when its patch id matches and its recorded passing steps cover that current set. Preserve the expectations, per-step outcomes, and checker output, and record the verified and current SHAs. An old record without structured outcomes needs fresh verification.

Before starting a Verifier or accepting a reused Verdict, follow [receipt admission](references/suite-receipt.md#check-a-pr-before-proof) on this PR's observed head. Record the author check receipt, its scope, and its tested tree. A missing or unusable receipt requires the author-side fallback, with checks selected under END-STATE.md's "Check selection" for the PR's whole change. If it cannot pass through existing authorized repair, keep the PR unverified. Reusing a Verdict does not bypass the receipt check.

For each new verification or reverification, save an `expected.json` and a `plan.json` for that PR using [the expected-record and proof plan contract](references/verdict-record.md). Put the receipt check's `author_suite` object in caller-owned `author_suite`. List every path ship's own authorized repair changed, committed or not, in `target.paths`, or `[]` when ship owns no work in the Shared checkout. For a reused Verdict record the current receipt and tree without changing the original Verifier record.

Prepare END-STATE step 6b's Verifier brief for each PR that needs a new Verdict, with a distinct Scratch entry per PR. Use the SHAs and PR number from `read-pr`. Resolve ship's own `git rev-parse --show-toplevel` to an absolute path for the Shared checkout. Choose the Verify skill through END-STATE step 4. Count changed files and diff lines for each PR.

Start and accept each new attempt through END-STATE step 6b's [attempt path](../implement/END-STATE.md#start-and-accept-one-attempt), with the PR as its lineage. Preview the batch's known required activities together and ask once about uncovered gating effects under the [Costly use contract](../tdd/references/costly-use.md#preview-and-record-approval), which says when a start count applies. Keep optional questions separate. Reuse the caller's ledger across the stack and on reverification. On an admission refusal or missing approval, preserve the fix or unrun action and keep that PR's proof unavailable for step 2. Reusing an accepted Verdict for the current patch and required set starts no attempt and claims no start.

If one PR is ready, start it with the attempt path's single-subagent line. If two or more are ready, use the Fan-out line below. Start automatically. Keep the calls schemaless so their result text includes omp's isolation notice.

Reconcile every started Verifier, including batch, partial-start, and step 3 reverification paths, under the attempt path's lifecycle duty before a ceiling or early stop. A reused Verdict starts no worker. Report clone-release outcomes separately from detached head worktree `cleanup_error` and the app Verdict.

Before this step, read skill://vstack-fan-out.

Fan-out (skill://vstack-fan-out): parts: one per PR that needs a Verifier and is ready. One eval cell: per part, `agent(<prompt>, agent="vstack-verifier", isolated=True, apply=False, merge=False)`; no `wait()`, because each handle delivers its own result when it settles. Each prompt: END-STATE step 6b's Verifier brief for one PR, the Shared checkout absolute path, the vstack root, and the Scratch dir and session id. Dispatch each part under the journal lease and watch every started attempt. Never apply a Verifier patch. If they cannot start or isolation is off, stop: after END-STATE step 6b's safe own-run infrastructure retry is exhausted or unavailable, ship cannot verify its own PRs, so point to `/skill:setup-vstack`.

Accept each part through the attempt path's isolation, record, checker, notes, and `open_questions` checks. Record who produced each Verdict. Post only complete valid Verdict records yourself through `comment-pr` from a Scratch file, unless the caller already posted them, including REFUSED, FAIL or DRIFT with `not-run` steps, and records with `cleanup_error`. Include SHAs and patch id as returned, expected proof IDs, per-step outcomes, evidence paths, notes, Verifier identity, any cleanup error, and any separate isolation-evidence gap.

Publish each validated verifier record as a human-readable table row with PR, Verdict, Verifier, Verified base, Verified head, Patch id, and Proof. Attach its unchanged JSON and captured evidence; retain notes, open questions, and isolation failures in a Document. Record unavailable and malformed verdicts honestly rather than turning them into passing rows. The verifier itself stays run-only and authors no Flow content.

Apply the attempt path's own-run infrastructure recovery and lost-attempt rules before step 2's ceiling, including on partial starts and reverification. They add no behavioral retry for FAIL or DRIFT.

## 2. Find the contiguous verified run

Walk upward from the lowest unmerged PR. PASS and PASS+NOTES pass only when every expected required proof step passed, the run is available, and `cleanup_error` is absent. Missing, failed, unavailable, or not-run mandatory proof cannot pass as an optional note. Stop at the first FAIL, DRIFT, REFUSED, or UNAVAILABLE run, including any run with a valid `cleanup_error`. REFUSED counts as unavailable and never verifies a PR; report its reason and needed setup. Report cleanup errors separately from the preserved verdict. The PRs below the stop are the verified run, and the top PR of the run is the ceiling. A passing PR above the stop waits, because it cannot land without the code below it. A PR whose branch neither holds nor needs that code can land on its own after it moves onto the default branch. ship does not make that move. Report it to the caller's Conflict owner in END-STATE step 7. The moved PR needs a fresh verdict through step 1 first, because its old verdict ran with that code beneath it and the default branch does not have it. Freeze this run for the current pass and report its PR numbers and ceiling. DRIFT never passes. Name its stale step and recommend skill://maintain-app-verification to the caller. ship never maintains it.

## 3. Recheck the patch before landing

A verdict covers a patch, not its commits, and a merge of a base into a branch moves that PR to a new head SHA without failing any check. Fetch current base and head and recompute the stable patch id with the same three-dot diff. Compare it to the accepted verdict's patch id and check coverage of the current required proof set. If either differs, run a fresh isolated verifier for this PR through step 1, including the Shared checkout path in its brief. Do not explain away tests, docs, lint changes, or build differences as noise. A fresh FAIL, DRIFT, REFUSED, or UNAVAILABLE run caps the run here. Apply step 1's record, proof-coverage, and cleanup-error validation to every fresh record. A matching patch id preserves an available verdict across new SHAs only with complete current required proof; record the current SHAs as well as the verified SHAs. It never clears a cleanup error. A run with `cleanup_error` needs a fresh verifier run through step 1 with successful teardown before it can pass.

Recheck the author check receipt on the newly observed head before accepting proof, even when the stable patch id matches. Reuse the receipt only for this PR's accounted-for history. Otherwise run the exact-head fallback in step 1.

## 4. Prepare only the bottom PR

Fetch the exact current default-branch tip. Prepare only the lowest PR in the verified run. Re-read its merge state and required checks through `read-pr`. When the merge state is clean, required checks pass on the current head, and the accepted Verdict's stable patch id matches the current three-dot diff from step 3, leave the branch as it is and proceed to landing, even when it is behind the default branch. The combination of newer default-branch changes and this PR is first tested by the default branch's push CI after landing.

Use `update-branch`, which merges the base into the branch, only when the Code host reports a conflict or that the PR cannot merge. Under strict branch protection, GitHub reports a PR that needs an update as `BEHIND` rather than `CLEAN`, so update it there. If `update-branch` reports a conflict, or the Code host cannot update the branch, stop and report the branch to the caller's Conflict owner in END-STATE step 7. If `update-branch` is unsupported, report the gap and continue only when `read-pr` says that the PR can merge.

On an observed conflict-free update through `update-branch`, keep the operation response and the PR's before and after head and base SHAs. Before step 3, record that merge on the PR's author check receipt as a base update. A conflict resolution is not a conflict-free base update. This record grants no branch write authority.

If this PR's base is not the default branch, retarget only this PR to the default branch through `retarget-pr`, because a PR whose base is still its parent's branch merges into that branch, not the default branch. Re-read its SHAs, checks, and merge state. Repeat step 3 after every update or retarget. Leave descendants untouched until this PR merges.

## 5. Land one PR at a time

Read the project's Landing method from the `- Landing method: <method>` line in `code-host.md`'s project facts, and the allowed methods through `merge-methods`. Use the stored method if it is unique and allowed. Treat several stored lines as missing. When no method is stored, use squash when allowed, else the repository's only allowed method. Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) to a missing or rejected method that these rules do not resolve. Preserve the user's decision over a different history shape. Before merging, use `ask` for any remaining choice among allowed methods. The Code host can refuse a rebase landing when a replayed commit conflicts. Never rebase or force-push the branch to make a method possible. If no method is available or a required answer is missing, leave the merge undone.

If the current bottom PR is mergeable now and required checks pass, run `merge-pr` with the chosen method and the current head SHA as its guard. Never bypass protections, for example with `gh pr merge --admin`.

Use `auto-merge` only when the user requested merge-when-ready, or the End state is shipped and a required check is pending. Arm only the current bottom PR, and only when its verdict covers its current head, because auto-merge lands whatever head is ready. Use the same method and head guard. If requirements remain pending without that authorization, or `auto-merge` is unsupported, stop and report them. An auto-merge request that `read-pr` reports says only that auto-merge was requested for this PR. It does not prove a merge, stack readiness, or a current patch verdict. Report an armed request only after observing it. If the Code host cannot report the state, label it unknown and stop without advancing the stack.

A merge command succeeding is not evidence that the PR merged, because a merge queue can report success when it only queued the PR. Wait for step 7's merge observation before preparing the next PR.

## 6. Recompute after each merge

After step 7 observes a merge, fetch the default branch. Read the PR's merge commit and base branch through `read-pr`. A landed PR reads merged with the default branch as its base, not its parent's branch. Confirm that the merge commit is present in the default branch with `git merge-base --is-ancestor`. If either check fails, stop and report the mismatch. Drop only the merged PR from the frozen list. Read the new bottom PR's base, head, checks, and patch id. Do not assume the Code host retargeted it. Repeat steps 3–5 and 7 for this PR only. Stay within the verified run from step 2.

## 7. Leave the stack alone while it lands

Step 4's preparation of the current bottom PR is the only change to a branch or base, because a merge lands whatever its branch and base hold at that moment, verdict or not. A base that moves to the default branch when its parent merges is expected, not damage to repair.

While the current PR waits, use `required-checks` to identify checks that block merge. For pending checks, run `watch-checks` through bash with `timeout: 0`, and with `async: true` when other work remains. A backgrounded watch delivers its result automatically. Keep working and never poll its job. Use `wait` only when no other work remains. If `watch-checks` is unsupported, poll `required-checks` instead.

After the watch returns, re-read the PR and all review threads. A watch returning is not proof of readiness. Poll `read-pr` for state, merged state, merge state, checks, and any auto-merge request while the current PR waits to merge. Keep pending or queued states pending. Readiness and an armed request are not a merge. Advance only when `read-pr` reports the PR merged.

Stop on these hard failures:

- The PR closed without merging.
- A required check failed or was cancelled, blocks merge, and auto-merge is no longer pending.
- `read-pr` reports that the PR cannot merge without new changes, for example a conflict or a failing required status.

Report the blocking state and evidence. If a merge stalls, find out why before you change anything. Never retarget, arm, or merge descendants around a blocked frontier. If the current head or base changes while waiting, repeat step 3 before further merge action. If an armed request no longer has a passing patch verdict, disarm it through `auto-merge` before reverification. Report any race with a completed merge instead of claiming that the new patch was verified.

## 8. Stop at the ceiling

When the verified run merges, stop. Report what landed, the next unverified PR, and what verifying it requires. Extending the run requires a new pass through step 1. If no PR passes from the bottom, land nothing.

Publish a delivery table of verified versus current SHAs, verdicts, the frozen run and ceiling, landed PRs, and the next gap. Append Timeline events for verification, patch-id rechecks, branch updates, retargets, queued or armed requests, merge observations, and default-branch ancestry checks. Update `pr` and `check` facts only from actual reads. Submit `end-state` with `reached: "shipped"` only after every PR requested by the run has the merge and ancestry proof above. A partial ceiling, armed request, queue success, or passed verifier is not shipped.

## Reply

Report the verified run and its ceiling, each PR's actual verdict and verifier identity, and what landed and how it was confirmed. Report any cleanup error separately from the app outcome or refusal, and mark that run UNAVAILABLE. Include evidence paths, stopped or skipped steps, and what the next gap needs. For DRIFT, name the stale step and recommend skill://maintain-app-verification to the caller. Do not report shipped until every PR in the requested run merged into the default branch.
