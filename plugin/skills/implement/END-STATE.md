# Shared End state block

implement, implement-spec, and hillclimb read this file before work. Reuse these steps by reference. Do not maintain a second copy in a caller. The caller inserts its work steps between 0b and 3b. Before task-specific todo items, add one todo item per step to its todo list in execution order, for the steps below and the caller's own steps. An item holds the step's id with its source, `shared` for a step in this file and `local` for a step in the caller's file, then the step's heading, such as `shared 0a. Settle the End state` or `local 5. Merge each result`. The source keeps apart a shared and a local step with the same number. Keep the ids as each file numbers them. The item also carries its status, as `skip: <reason>` for a step the run does not finish, and any blocker. The full text of a `shared` step stays in this file and the text of a `local` step stays in the caller's file. Do not copy step paragraphs into the todo list.

## Question timing

Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) before classifying a question. A question is gating if its answer can change the committed patch, its proof, or the End state. Resolve gating questions before advancing the affected work. Verifier open questions and CI-failure waivers remain gating.

Hold non-gating questions in the run record and continue delivery, including through chained skills. Holding a question grants no approval for its action. Routine release of the run's eligible workers and closure of proved tickets under the configured tracker rules are [close-out actions](#close-out), not held questions.

Use the [Costly use contract](../tdd/references/costly-use.md) for delivery checks, including development checks and independent proof. Start routine verification without a launch question. The coordinator asks for and records approvals under that contract's [Delivery approval](../tdd/references/costly-use.md#delivery-approval) rules, chained ship included. Hold a question about an optional check until the requested End state is reached or delivery stops. If a required use stays uncovered, run an equivalent permitted alternative only when it meets the same proof requirement. Otherwise record the unrun action and hold the affected End state. Approval grants no extra retry and changes no evidence requirement.

At close-out, apply the Settle-or-ask rule again to the held list. Use `ask` only for a question that still needs an answer. When enrolled, follow `skill://flow-page`'s "Every ask in a Flow" contract, including CLI publication and separate answer recording. In chat, use plain `ask`. Preserve unanswered questions and their pending actions in the run record and reply.

Ask only for a concrete fact that only the user has, a consequential unresolved choice, or required consent. Never ask whether to launch routine verification, rerun an already authorized check, override one of omp's check restrictions, or continue after an arbitrary timeout.

## Check selection

The delivery coordinator owns check selection for implement and implement-spec. Workers, integration, review fixes, repair commits, and ship follow it. omp's rules on check timing, scope, duration, and test creation come first. Follow them as given.

- Plan the checks before editing. Run them on the completed change after the last edit. Where omp forbids a run before or during the edit, record that limit instead of a red or green run. Record only red evidence that a run produced.
- For a behavior-preserving change, such as a rename, run the project's static check. Without one, run the narrowest permitted focused test.
- For a behavior change, run the named commands that omp permits and test the changed behavior and affected callers. Cover every named case, including edge cases and required UI behavior, in the author check receipt. Prefer durable assertions at the affected seam. A separate smoke check cannot fill a gap in the receipt.
- Run the full suite only when no narrower check covers the change and omp permits it.
- When no permitted check meets a real requirement, keep the gap. Report exactly what stays unchecked and why, and count that proof as missing.
- Route failures outside the change and its authorized scope through [Found defects](#found-defects).

Record each selection with its scope (`static`, `scoped`, or `full`), the reason it covers the change, the commands, their outcomes, the inputs, and the tested tree. A static or scoped selection is never labeled full. Passing ticket checks do not cover the integrated change.

## Repeat no work

Before an expensive step, check its inputs, a fresh evidence destination, isolation, readiness, and authorization. Diagnose the first failure. Tell an interrupted run, such as a tool cutoff or a signal, apart from a failing test, an application defect, Verify skill Drift, and unavailable proof. Keep the evidence. Repair the cause before a retry, or record a demonstrated transient cause. Reuse successful unchanged work where the proof rules allow it.

Keep the one own-run infrastructure retry and, separately, the single FAIL or DRIFT repair cycle per verification pass, as the [own-run recovery rule](../../rules/vstack-recovery.md) says. Use fresh isolated attempts and the full required proof set where a step requires them. Stop before changing shared services or weakening proof. Report the cause, the attempted repair, the evidence, and the unmet End state.

## Found defects

For implement and implement-spec, follow the Settle-or-ask test in `plugin/rules/vstack-settle-or-ask.md`. A found defect is a defect the run's change did not cause. Record the symptom, the baseline revision and reproduction evidence, and whether it blocks required proof or the authorized End state. A failed check on the changed head alone does not establish a baseline defect.

- **Blocking.** When the defect is reproducible on the unchanged baseline and has an in-scope repair, assign the repair to the existing implementation owner. Use a failing test first through skill://tdd when a cheap test can reproduce it and omp permits that run, as [Check selection](#check-selection) says. Record the proof gap if no cheap test applies. Keep the repair separate from the requested change. Land it on the run's branch under step 0b's guard, then re-establish the affected proof on the repaired tree. Use steps 4 and 6b as applicable. Preserve the existing retry limits. Step 7 carries the repair in the same PR when the authorized End state opens one. At End state commit, open no PR.
- **Nonblocking.** File the defect, with its reproduction and evidence, on the project's own tracker without a routine confirmation. Read `issue-tracker.md` in the project config directory from step 0a. Use its configured create and read operations. For MCP, select both operations from the named server's current descriptions and schemas using the project facts. Read the created issue back before claiming it was filed. If the route is unavailable, the write fails, or readback cannot confirm it, record that outcome and continue independent work. Preserve the existing posting and Private-mode checks.
- **Escalation.** Hold the affected work if a repair would change product behavior, change a spec, or reverse an earlier out-of-scope decision. Follow the agreement contract in skill://implement and [Question timing](#question-timing). If the cause is still unknown after investigation, identify the specific fact only the user can supply or the decision they own. Explain why independent work cannot resolve it. If neither exists, report the blocker with its evidence and ask nothing. Route any question through `ask` under skill://flow-page's "Every ask in a Flow" contract when enrolled, or plain `ask` otherwise. Unanswered questions and unresolved defects satisfy no proof.

Record each disposition and its reason as the Settle-or-ask rule says. In the run evidence and reply, distinguish a landed repair with its observed commit SHA and proof, a filed nonblocking defect with its read-back issue link, and an unresolved defect or failed tracker write with its evidence and what remains. A proposed repair or unconfirmed write is not a completed action.

## 0a. Settle the End state

Write the Flow question so the title and each label stand alone. Explain what changes for the user, not the mechanism. Use at most 60 words across `title`, `description` and `example`. Keep file names, paths, ADR numbers and skill names out of those fields and the labels. Give one concrete example for a new idea.

Give each option one gain and one cost. Mark exactly one `as_today: true` or explain `brief.no_as_today`. Give the recommendation in one line. Say how hard the choice is to undo. Use a deciding figure only to distinguish the options: one captured Pele flowchart, at most six nodes, with each option letter on an arrow of the same style. Settle what you can check yourself. In `round.now`, say what is settled; leave counts and next actor to the reader. A rewrite asks the same decision.

Use `bigger: true` for a choice that takes real work to reverse. Use `clears` for the open or resolved blocker its answer clears. Write what the blocker waits for and how to clear it. A Result figure about a decision shows what was chosen.


If the caller supplies a vstack root, reuse it. Otherwise, resolve the vstack root once through the Private-mode rule. Reuse the caller's project Scratch dir and session id when supplied. At the top level, resolve the project dir once through `skill://vstack-tmp` with no kind and take the id from `PI_SESSION_ID`. Follow the subagent rule there if the brief lacks either value. The project's config directory is `<vstack root>/docs/vstack/` in Standard mode or `<vstack root>/config/` in Private mode. Run Code host operations through `code-host.md` there. Run `ci-logs`, `rerun-ci`, `set-secret`, and `set-variable` through `ci.md` there. Operation ids name the steps; CLI configs supply command rows, while MCP configs supply the server, project facts, and pins. Use git for local history and pushes. Chained skills use the paths that the run passes them. They never resolve these paths again.

Keep one run record across every ticket. It holds the requested End state and the chain facts. Retain each chained skill's hand-back in the record.

For a fresh delivery run, [initialize its Costly use ledger once](../tdd/references/costly-use.md#initialize-once). Use the recorded path on resume and hold affected checks if the original ledger is unavailable.

The chain facts are what step 7 passes to each chained skill:

- The effective End state
- The `code-host.md` and `ci.md` paths
- The vstack root
- The project Scratch dir and Scratch session id
- The local branch recorded in step 0b
- The last recorded commit SHA for each branch the run commits to
- The remote branch name (step 0b)
- The base SHA and the whole-diff command
- The last SHA this run pushed
- The prune-comments outcome with its open work
- The final-diff Blast radius findings (step 5)
- The development check evidence paths from step 4
- The passing author check receipt with its scope, tested tree, bindings, and later checked changes
- The accepted Verdict from step 6b, with Verifier identity, base and head SHAs, patch id, and evidence paths
- Held non-gating questions and their pending actions
- The absolute path of the shared Costly use ledger in this run record entry. Record stable proof contexts for each delegated ticket, review wave, or delivery lineage. Reuse the ledger and those contexts across handoffs, retries, and resume.

Follow `skill://flow-page`'s "Stage entry/exit line" for the caller's implement or implement-spec run. Record the Flow id, Stage id, and URL in the run record and chain facts. Follow [Publish delivery progress](#publish-delivery-progress) throughout the run.

Settle the End state once, before any work: commit, open-pr, merge-ready, or shipped. Commit stays on the current branch. Open PR opens a ready PR for the verified work and stops without waiting for checks, reviews, or conflicts. Merge-ready drives the PR until it can merge. Shipped merges it into the default branch. Reuse an already settled caller End state rather than settling it again. Otherwise settle it in this order:

1. If the user's words or the ticket name an End state, use that. Words that only ask for a PR, such as "open a PR", settle End state open-pr. This also counts as naming it in a Headless prompt.
2. Otherwise, if `code-host.md`'s project facts hold the line `- Default End state: <commit|open-pr|merge-ready|shipped>` with one of those four values exactly, take that project default with no question.
3. Otherwise apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) after checking which End states the project supports. If only commit is supported, record that basis and ask nothing. For a remaining choice, recommend commit and use `ask` under skill://flow-page's "Every ask in a Flow" contract when enrolled, or plain `ask` in chat.

Before work, say which End state the run took and where it came from: the words, the ticket, the project default, supported operations, or the answer.

Submit `{ "kind": "end-state", "requested": "<requested End state>" }` once the choice is settled. Keep that requested value even when unsupported operations cap the effective chain. Record the ceiling and its reason in the run record and a Document Result. A ceiling is not a reached End state. Record the source of a choice as an answer or cited Assumed pick; a default or Headless choice is not user consent.

Offer only the End states whose needed operations the project supports:

- End state open-pr needs `default-branch`, `list-prs`, `create-pr`, and `read-pr` from `code-host.md`. It needs no CI service operation.
- merge-ready needs those four operations plus `required-checks`, `review-threads`, and `reply-thread` from `code-host.md`, and `ci-logs` from `ci.md`.
- shipped needs the merge-ready operations plus `merge-methods`, `merge-pr`, and `comment-pr` from `code-host.md`.
- A stack of PRs also needs `retarget-pr`.

At the start of every run, read the current tool list, descriptions, and parameter schemas of each MCP server named by the configs this step reads, `code-host.md` included. Match every needed operation to a tool by what it does and the arguments its schema accepts, using the recorded project facts. A saved MCP operation row or tool name is not proof of current support. Keep Check and the CI rerun pinned; resolve other operations from the server's descriptions. If tool-list discovery fails or a server is unreachable, offer only commit, even for a configured CI server. Name that server and the observed failure. Tell the user to connect the named MCP server before starting a PR chain.

Every other operation, including `edit-pr` and `rerun-ci`, is optional. Chained skills resolve Code host operation ids through the same rule: choose an MCP tool from the named server's current descriptions and parameter schemas, using the project facts; a missing operation row does not mean unsupported. An optional MCP operation is unsupported when no live tool matches it. For a CLI config, use its command row, where `unsupported` keeps its meaning. A step whose optional operation is unsupported skips that action and reports the gap.

Missing `code-host.md` limits the run to commit. Missing `ci.md` limits it to End state open-pr if the Code host supports it. Name each missing file and point to `/skill:setup-vstack`. Cap an unsupported request at the furthest supported End state and name the missing operations or config.

An interactive timeout does not settle the End state. Re-ask the unanswered gate once through the same contract, with `again` on the Flow-authored question before `ask`. If it times out again, stop before work, branching, or committing. Cancellation also stops before those actions. If the picker lost or never showed the question, apply the own-run recovery rule before stopping for unavailability. A recorded timeout, cancellation, or empty response follows the existing re-ask rules, not infrastructure recovery. A Headless run skips the project default. It takes the End state that its prompt names, or else commit, and says so. This Headless choice is not user consent. Tool absence is not a timed-out answer.

The effective End state authorizes every step up to it. End state open-pr authorizes the guarded push and PR creation, not babysit. Merge-ready authorizes babysit in drive mode. Shipped authorizes ship to merge the verified run into the default branch. Deploys and releases are outside this flow.

## 0b. Branch

Read the current branch with `git symbolic-ref -q HEAD`. Detached HEAD stops the run at every End state. With End state commit, stay on that branch. Otherwise read the default branch through the `default-branch` operation. If HEAD is on the default branch, create and switch to `<type>/<slug>` from HEAD, with a type and slug that describe the work. Otherwise stay on the current branch, an omp worktree's `wt/<time>` branch included. Use no worktree. Record the chosen local branch for the rest of the run.

Record the remote branch name. If the local branch is `wt/*`, the remote branch name is a new `<type>/<slug>` that describes the work. Otherwise it is the local branch's name. Never rename the local branch. Add `alias branch:<remote branch>` to the Flow, or the current branch at End state commit, so read-only observations follow the intended branch.

Read the remote tip before any history edit and before the first push. Run `git ls-remote --exit-code <remote> refs/heads/<remote branch>`. Exit code 2 means that the remote branch does not exist yet, and every commit after the base is unpushed. Otherwise fetch it with `git fetch <remote> refs/heads/<remote branch>` and record the fetched SHA as the remote tip. Every commit that the remote tip contains is pushed.

Push with `git push -u <remote> <local branch>:<remote branch>`, which creates the remote branch or fast-forwards it. Push every later update the same way. Before every push, require the pushed branch's `git rev-parse <branch>` to equal its tip recorded under the branch guard below. On a mismatch, push nothing. For a stale-state failure, read branch state again once under the own-run recovery rule and repeat the same guard; keep the recorded SHA unchanged. If the mismatch remains, stop with a blocker that names both SHAs. If git rejects a push, preserve its output and apply that same bounded recovery when the failure is run-owned infrastructure or stale state; otherwise stop and report it. After every push that updates the remote branch, record its SHA as the last SHA this run pushed. Return that SHA to the caller.

Keep every pushed commit as it is. Rebase, amend, or reorder only commits after the remote tip, and push only fast-forwards, never with `--force` or `--force-with-lease`. Bring a pushed branch up to date by merging its target into it.

Branch guard. Apply this rule to every commit and merge in this file and in every skill that reuses it:

1. At step 0b, record `git rev-parse <local branch>` as the local branch's initial commit SHA.
2. Before a commit or a merge that can commit automatically, run `git symbolic-ref -q HEAD`. Require `refs/heads/<branch>` for the recorded local branch, or for the reported branch that the Conflict owner checked out. For a stale-state or run-owned lookup failure, read branch state again and repeat this guard once under the own-run recovery rule. A persistent detached HEAD, another branch, or failed lookup stops the run before the commit. Leave the index and working tree as they are. Report the expected branch and the actual branch or detached SHA.
3. Right after a commit or merge, capture the new commit's SHA with `git rev-parse HEAD`. Require it to equal `git rev-parse <branch>` before recording it as that branch's last commit SHA. On a stale-state or run-owned lookup failure, repeat these reads once under the own-run recovery rule; never repeat a successful commit or merge. A persistent mismatch or failed lookup stops the run with both results. After an allowed history edit, make the same comparison before updating the recorded SHA.
4. Read commit lists with `git log <base>..<branch>` and the head SHA for verification or reporting with `git rev-parse <branch>`. The immediate post-commit check above uses `HEAD` only to identify the new commit.

Before a push, compare the branch tip with its last recorded commit SHA, as the push rule above says. A guard or tip-check blocker reaches no End state. Its delivery table row shows the expected and actual values.

## 3b. Prune comments

Run skill://prune-comments over the whole diff before development checks and review, at every End state. Make direct fixes only. Report any fix that needs a new shape as open. Keep accepted fixes for step 6, without staging unrelated changes. If the critic is unavailable or its second report is rejected, keep accepted fixes, list prune-comments as open, and continue. Its failure never blocks the chain.

Record "prune-comments already run" for skill://open-pr even when the pass stopped, together with its open work. The skill must not repeat this pass.

## 4. Prepare the Verify skill and run development checks

List the project's Verify skills: skills named `verify-*`, plus, in Private mode, directories `<vstack root>/skills/verify-*/`. Deduplicate links and targets. For a Private copy missing its checkout link, create an absolute symlink at `.omp/skills/verify-<app>` and ensure `.omp/skills/verify-*` is in the resolved git common dir's `info/exclude`, following skill://setup-app-verification. Leave shared ignores unchanged; preserve unrelated exclude lines and existing destinations. Read its SKILL.md by absolute path for the rest of this session; helpers stay relative to that directory.

Before each development test command or journey here or in step 5, follow the Costly use contract above. Use the same ledger for scoped checks, the pre-review author checks, and reruns. Classify by actual effects, including external calls made by local commands, and claim each execution before it starts.

If there is one Verify skill, use it. If several exist, match their descriptions and feature maps to the changed behavior and required proof. Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) before using `ask` for a proof choice the evidence leaves open. Follow the caller's question contract. If no Verify skill exists, run skill://setup-app-verification in the same run to create one, and state that implement commits its output in step 6. Then use it.

Select the recipes needed for step 6b from the Verify skill and ticket. Keep their names, required journeys, and readiness step IDs in the run record for step 6b. Run the Readiness section of every selected recipe in the Shared checkout, including unchanged recipes, before any dependent smoke check. A missing Readiness section is a recipe defect, not a pass. Claim each probe under the Costly use contract. Keep an uncovered use unrun. Run scoped development tests and targeted smoke checks of the changed behavior. The full journeys belong to the independent Verifier in step 6b. Open the marked `verify` session folder through `skill://vstack-tmp`. Record actual probe observations and failed, refused, or unavailable checks separately from passing proof. Save output, notes, and disposable `data/` under `<app>-<run-id>/` inside that folder.

For data-bearing frontend changes, read skill://break-ui before choosing robustness cases. Exercise realistic adverse content and applicable collection boundaries through that project's existing Verify interfaces. Include the same conditional reference in delegated UI verification briefs. The existing Verify owner retains execution and evidence; a loaded reference is not a passing check.

Drift is a failure in the Verify skill's own instructions or controller while its Doctor check passes. Run Doctor where it can run before you classify readiness or smoke failure. Wrong app behavior is a finding, never Drift. A failed required Restore is a refusal. Hold the dependent checks on a failed or refused prerequisite. On Drift, run skill://maintain-app-verification for that one named feature, with no source-wave Fan-out, and state that implement commits its output in step 6. In Standard mode, maintenance edits only the Verify skill's directory. In Private mode, edit the single copy under the vstack root in place and commit nothing. Retain its clean, changed, or blocked outcome, changed files, and product findings. Rerun the affected readiness probes and retry the smoke checks once. Step 5 covers maintenance edits too.

Run-only consumers (the step 6b Verifier and forensics) may reuse this discovery and choice but never maintain. They report the drifted step and evidence to their caller. Step 6b's caller repairs the Verify skill as that step says. Forensics captures with the surface's own profiler, debugger, or CDP instead.

Run the [author check gate](../ship/references/suite-receipt.md#run-the-author-gate) in the Shared checkout after integration and before review. implement and implement-spec take this path. hillclimb takes it once on its final return to implement, not when it uses this step to choose a measurement surface. ship uses its own receipt admission instead. Select the checks for the whole integrated change under [Check selection](#check-selection). In vstack, `bun scripts/vstack-maintain.ts gates --tests <files>` is a scoped gate, and the full gate is the same command without `--tests`.

Review can start only after a passing receipt covers the integrated change. Repair an integration failure through the existing implementation and landing routes. Check the unchanged baseline for a found defect and route a baseline failure through [Found defects](#found-defects). Preserve the failed receipts. After each fix, run the selection again with a fresh receipt until it passes. Neither repair route spends the Verifier's step 6b repair-and-retry cycle.

In implement-spec, bind the receipt to the integration commit now only if its tree equals `tested_tree`. Otherwise, leave it unbound until step 6. The receipt covers the tree its checks read, not the later review fixes.

## 5. Review the whole diff

Run skill://code-review once over the whole completed diff at every End state, including commit. Pin the base SHA, diff command, and commit list, reading the commit list from the branch ref as step 0b's branch guard says. Include accepted cleanup and Standard-mode Verify edits, plus the proven uncommitted work that implement will commit.

implement reviews before its step 6 commit (Matt's order). implement-spec's merger commits each ticket as it lands, implement-spec reviews once after its last merge, and step 6 commits the review fixes. hillclimb and tune-llm-flow commit each accepted win, review once after their last work commit, and commit review fixes in new commits. Keep Standards, Spec, and Blast radius findings separate. code-review owns the Blast radius trigger list.

code-review's result is each finding that it decided, plus the user's answer to each question that it asked about a finding. The review fixes are the changes that this result calls for: the suggested action of each decided card that asks for a change, a fix for each confirmed Blast radius risk, and the fix that the answer picks for each asked finding. Make the review fixes and update the affected development checks before advancing.

Check the review fixes under [Check selection](#check-selection). Record the before and checked trees, the scope and its reason, and the evidence in the run record. When vstack-maintain is loaded, follow its scoped gate and landing rules.

Carry the Blast radius findings and the final-diff proof to skill://open-pr: the proven or unproven safety fact, confirmed risks, cleared items, proof paths, and the base and diff that they cover. The skill reuses the Blast radius findings only when they cover its final diff and base.

## 6. Commit

Commit the accepted, checked work to the local branch from step 0b, after its branch guard. For implement, this follows review. implement-spec keeps its per-ticket merger commits and commits the review fixes here, after review. hillclimb and tune-llm-flow retain accepted-win commits and put review fixes in new commits. tune-llm-flow also retains its separate reusable-eval commit. Include the Standard-mode setup-app-verification and maintain-app-verification output that step 4 kept uncommitted. Stage only this run's accepted paths or hunks. Leave unrelated changes uncommitted. Keep Private config, artifacts, Verify maintenance, and Scratch out of git. Use the repo's commit convention. Write commit bodies.

For a found defect repaired by implement before this step, commit its checked hunks separately from the requested work. For implement-spec, retain the repair's separate Merger commit.

Follow the [receipt binding contract](../ship/references/suite-receipt.md#bind-the-commit-and-pr) before step 6b. Bind a pending receipt to the guarded commit whose tree is the tested tree, plus only the recorded review fixes and their passing checks. If implement-spec already bound the integration commit, record the later checked review commits instead of rebinding it. Never bind to an earlier integration commit when uncommitted Verify skill work was part of the checked tree.

Record the actual commit as a task or Timeline fact with its SHA. A commit alone does not reach the commit End state. Step 6b must accept independent proof first.

The approved environment fixes from skill://session get one commit per approved mistake class. Each of these commits carries proof that its new check fails on a real past mistake.

## 6b. Verify the committed head

At every End state, commit included, an independent Verifier checks the committed head after step 6 (ADR 0043). The author's checks from step 4 are not independent verification. The Verifier checks only committed work: the base SHA from step 0a and the local branch's tip, `git rev-parse <local branch>`, or the PR's base and head SHAs from `read-pr` when step 7 or ship runs this step. Compute your own patch id for comparison as the first field of `git diff <base_sha>...<head_sha> | git patch-id --stable`.

Before opening each PR in a stack, verify its branch with the parent branch's exact tip as base and its own tip as head. Keep a separate author check receipt and accepted Verdict for each branch.

Resolve your own `git rev-parse --show-toplevel` to an absolute path. Include `Shared checkout: <absolute Git toplevel>` in every Verifier brief, including retries and calls from ship. Give the Verifier the full base and head SHAs, the PR number when one exists, the relevant build and runtime checks, and the Verify skill's name or absolute path from step 4. Require parent-versus-head proof of the real changed surface, not only a successful launch.

Before delegation, prepare the attempt's `expected.json`, `plan.json`, and required-step brief under [the Verdict contract](../ship/references/verdict-record.md). Derive the required set from the ticket and chosen Verify skill, including the readiness step IDs recorded in step 4. It repeats none of the author's checks. Cite the caller's bound author check receipt in `author_suite`, outside the required steps. In `plan.json`, list every project command the required steps use, and in `target.paths` every path this run changed, committed or not, from the run record.

### Start and accept one attempt

implement and ship start and accept every Verifier attempt through this path, including retries, reverification, and each part of ship's Fan-out. The caller supplies the lineage (the local branch, or the PR from `read-pr`), the attempt's `expected.json` and `plan.json`, its `author_suite`, and its Flow Stage. The caller keeps its own publication, posting, End-state gate, and repair or ceiling rules.

Open or resume the delivery's [run journal and coordinator lease](../ship/references/verifier-journal.md) before final-proof approval or start. Save the lease, authorize one attempt, and pass the Verifier its private attempt binding. Keep the watcher running alongside the Verifier. Only the current coordinator publishes forms, calls `ask`, and relays the recorded answer to the pending form. While the journal is open, pass the current lease in the brief of every worker the coordinator starts, such as a FAIL repair implementer, a review fixer, or a Merger, so its development-check claims succeed. Never pass the lease to a Verifier.

Follow [Prepare final verification](../tdd/references/costly-use.md#prepare-final-verification). Preview known required activities together and optional candidates separately. Resolve uncovered gating uses under [Question timing](#question-timing). Then run [admission](../ship/references/verdict-record.md#proof-plan-and-admission) with `pre-spawn --plan`. Require a ready preview for the known required uses and a successful admission, then start automatically without a launch question. Pass admission's resolved `commands` in the journal `start` request's `proof`. On refusal, keep the fix and proof gap. An admission refusal is unavailable proof, not the Verifier's Verdict, and starts no Verifier. Reuse of an accepted Verdict for a matching patch with current required coverage starts no attempt and claims no start.

Give the Verifier the stable attempt ID, proof context, and shared ledger path. Name any optional activities the Verifier can run without spending an explicit limit that required proof needs. The Verifier claims each actual use before running it, including any permitted in-attempt rerun. A missing claim holds the action, except mandatory teardown. An uncovered optional activity stays unrun and is not passing proof. Permission to start and claim receipts are never evidence that proof passed.

Verifier brief: before any mutation, follow `vstack-verifier`'s authoritative system Working Tree notice and canonical Shared checkout guard. Keep the Isolated clone's baseline unchanged, even when clean. Declare required untracked dependency and runtime paths in one Scratch JSON array, using `[]` when none are required. Prepare a separate detached ovnfs head checkout through skill://vstack-worktree's `scripts/worktree.ts open --commit <head_sha> --record <record.json> --inputs <inputs.json>` and the bundled ship `scripts/prepare-verifier.ts` preflight and clean-head commands with that same declaration and record. Construction excludes unrelated caches; subsequent validation still refuses hidden undeclared source, clone-local masking, dirty tracked bytes, or missing declared inputs. If isolation or head setup fails, return REFUSED with the reason and needed setup. Run no app checks. The caller may rebuild its own clone inputs and retry as described below; the Verifier never weakens these checks. Run every required step in the prepared head checkout in `vstack-verifier`'s staged order: prerequisites, readiness, build and Doctor, then the journeys. Start no long journey until its readiness passed. After a readiness failure or a conclusive FAIL or DRIFT, still run Doctor where it can run, the independent steps, and teardown, and record dependent steps as `not-run`. Read the base without checking it out. Keep tracked files unchanged and remove through `scripts/worktree.ts remove --record <record.json>` on every exit. If removal fails, preserve the actual Verdict and evidence and add a nonempty `cleanup_error`. Save logs, screenshots, and notes inside the marked `verify` session folder at `<app>-<run-id>/`, with a distinct entry per verification. Wrong app behavior is FAIL. A stale instruction while Doctor passes is DRIFT. Name the failing step and evidence. Return the complete `vstack-verifier` Verdict record as one plain JSON object, without a code fence or surrounding text. The Verifier authors no Flow content. Only omp adds the isolation notice after the reply.

Keep the call schemaless so its result text includes omp's isolation notice.

Track each final Verifier, including retries, through skill://vstack-fan-out/WORKER-LIFECYCLE.md. Retain it until the machine record and runtime isolation suffix have been checked, the original completion text and evidence are preserved outside its clone, and no question or follow-up needs it. Then release the settled child and record the observed outcome. On malformed or unavailable results, preserve the actual text, patches needed for validation, diagnostics, and useful failed-run work before release instead of claiming validation passed. Reconcile all started Verifiers before any stop or retry; running or still-needed workers remain retained with reasons.

This parent-owned clone release is separate from the Verifier's detached head worktree cleanup and its `cleanup_error`. Preserve the actual Verdict and report clone-release failures or unverified removal separately. Never apply a Verifier patch.

Make the call below inside the journal's `dispatch` effect under the current lease. Keep the watcher running instead of waiting on its handle, and retain the actual completion text when it arrives.

Spawn one `vstack-verifier` via eval `agent(<prompt>, agent="vstack-verifier", isolated=True, apply=False, merge=False)`: the Verifier brief above for this head, the Shared checkout absolute path, the vstack root, the Scratch dir and session id. Do not wait; keep working. If it cannot be spawned, stop: the Verdict is unavailable after the own-run recovery rule's safe retry is exhausted or unavailable, and the End state is not reached; point to `/skill:setup-vstack` when `task.isolation.enabled` is off.

Use the result text returned by eval `wait()` or `handle.wait()`, or the auto-delivered completion. Decode one leading JSON object with a JSON decoder that reports where the object ends and respects strings and escapes. Inspect the remaining suffix separately for the actual omp-added isolation notice. Braces or `Isolation:` text in JSON strings do not mark the boundary. Verifier-authored claims, record fields, notes, fenced text, and diff contents are not isolation evidence. The handle's `output()` and `agent://<id>` omit the notice, so neither can recover it.

- `Isolation: no changes captured.` proves a clean isolated run. It needs no patch path.
- `Isolation: changes captured at … (apply=false). Not applied.` names a root patch. Read it and every nested-repository patch named by omp's notice, including the `- nested repository patch:` lines after `Isolation: changes captured for N nested repositories (apply=false). Not applied.` Any tracked edit in any captured patch invalidates the run. Never use `AgentHandle.patchPath`, derive a path from an agent id, or apply a Verifier patch.
- A capture error makes the Verdict unavailable. Report the exact error. A missing omp isolation notice also makes it unavailable. Report that the runtime isolation notice is missing, separately from a capture error. An unreadable named patch leaves isolation evidence unavailable. Name that gap.

Validate the decoded record before accepting or posting it. Require `verdict` as PASS, PASS+NOTES, FAIL, DRIFT, REFUSED, or UNAVAILABLE, and `evidence` as an array of strings. Optional `notes` and `open_questions` must be arrays of strings. For non-REFUSED records, require full `head_sha` and `base_sha` strings matching the requested commits, a string `patch_id` matching the computed stable patch id, and concrete evidence for the named checks. For REFUSED, require all three identifier keys, each either null only before validation or computation reached that value, or a validated matching value. Require nonempty reason notes naming the refusal and needed setup. An empty evidence array is valid for REFUSED because no app check ran. Keep a valid refusal as REFUSED. Do not reject its null identifiers as malformed or relabel it FAIL or DRIFT. REFUSED is always unavailable.

Check `proof_steps` and run the shipped `check-verdict.ts` on your saved `expected.json` and decoded record as `skill://ship/references/verdict-record.md`'s "Caller checks" says. Use its `proof` field to route the attempt: `passed` goes to the acceptance checks below, `failed` is an available FAIL or DRIFT for the caller's repair or ceiling rule, and `unavailable` or `malformed` is unavailable proof. A valid FAIL or DRIFT with `not-run` dependent steps keeps that Verdict. The checker's success does not replace the actual isolation-suffix and captured-patch checks above, evidence review, notes review, or user answers below.

If supplied, `cleanup_error` must be a string with non-whitespace content. Empty or incorrectly typed values make the record malformed. A valid `cleanup_error` makes the run unavailable, regardless of its Verdict or isolation suffix. Preserve the actual Verdict and evidence, including an already REFUSED Verdict. Report the app outcome or refusal and the cleanup error separately. Never accept PASS or PASS+NOTES with this field. Missing, malformed, incomplete, or mismatched records or evidence never pass and are not posted. Record who produced the Verdict.

PASS and PASS+NOTES pass only when available, after you read the notes and resolve each `open_questions` item. Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) and [Question timing](#question-timing). Use top-level `ask` in the caller's Stage for any remaining user decision. Keep proof and acceptance waivers explicit. Silence is never approval.

An UNAVAILABLE Verdict reports a required step that could not supply proof. Preserve the record and evidence. Apply the own-run recovery rule, and stop if the allowance was spent or no safe repair is available. Do not route the unresolved stop into FAIL or DRIFT repair.

On a lost or silent attempt, follow [lost-attempt recovery](../ship/references/verifier-journal.md#lost-or-silent-attempts). Preserve the journal, the recovery allowance, and the actual proof gap. Reconcile the worker before a replacement. A lost attempt gets at most the single, safe own-run infrastructure retry on the unchanged inputs and SHAs. A `complete` event without the actual completion and isolation notice leaves the Verdict unavailable.

The Verdict is also unavailable if a Verifier cannot start, isolation is off, isolation or head preparation fails, a record is malformed or mismatched, the isolation notice is missing, a captured patch contains a tracked edit, or a valid `cleanup_error` is supplied. Preserve each failed attempt's actual record and evidence. For run-owned infrastructure, apply the own-run recovery rule before stopping. If permitted, rebuild clone inputs this run owns, then retry with a fresh isolated Verifier and the same required inputs, SHAs, and proof checks. Account for the failed worker through the lifecycle contract before retrying. A failed retry, shared-state repair, or recovery that weakens proof stops the run. Report what was tried and that the End state was not reached. For an isolation failure that remains, retain its REFUSED record and point to `/skill:setup-vstack`. This infrastructure allowance does not reset or extend the FAIL or DRIFT cycle below.

This path ends with the attempt's preserved record, checker output, isolation notice, and evidence, and one outcome: accepted proof, an available FAIL or DRIFT, or unavailable proof. The caller handles that outcome.

### Handle the outcome

For implement and implement-spec, route a found defect through [Found defects](#found-defects) before taking the repair path below.

Only an available FAIL or DRIFT enters this repair path. On FAIL, fix the problem in a new commit through skill://tdd where a seam exists, with checks selected under [Check selection](#check-selection). On DRIFT, repair the Verify skill through skill://maintain-app-verification for the named feature, as step 4 says. In Standard mode, commit its output in a new commit. In Private mode, commit nothing. Each repair commit passes step 0b's branch guard first. Then run a fresh attempt through [the attempt path](#start-and-accept-one-attempt) on the current head, with the full required proof set. Allow one repair-and-retry cycle per pass of this step. If the second Verdict of a pass does not pass, stop and report that the End state was not reached.

Before retrying after a repair commit, record that commit's passing checks, selected under [Check selection](#check-selection), as a later change on the author check receipt. The independent attempt still proves the entire new committed head.

Keep the accepted Verdict in the run record: verdict, Verifier identity, base and head SHAs, patch id, expected required proof set, per-step outcomes, checker output, and evidence paths. The owning producer publishes a human-readable Result and captures the original machine record and evidence. Step 7 reuses it only with coverage of the current required set, and the delivery table's Proof column shows it. Only after acceptance may the owning chain publish `reached: "commit"` with its SHA and Verdict evidence.

Keep the checker's caller-owned `author_suite` beside the unchanged machine Verdict. It never satisfies a required step and its tested tree need not match the final head's tree.

ship starts and accepts each PR's attempt through [the attempt path](#start-and-accept-one-attempt), with its own Fan-out line for a batch. In ship, apply the same own-run infrastructure recovery before stopping for a Verifier that cannot start or has unavailable proof. A FAIL or DRIFT still caps the verified run as ship step 2 says, instead of the behavioral repair-and-retry cycle above.

## 7. Chain to the End state

Run the chain once, after all the work of the invocation, not once per ticket. At commit, stop after step 6b.

For every later End state, run skill://open-pr with the chain facts from step 0a. Each PR needs its own author check receipt and accepted step 6b Verdict before it opens. If the skill returns a changed diff, check, review, commit, and verify it before continuing. Cite the accepted Verdict in the PR body.

For each PR, use the skill's `read-pr` result. Require an open, non-draft PR whose head SHA equals the last SHA this run pushed to its head branch. Save the URL, observed status, branches, base and head SHAs, and pushed SHA. If creation or readback fails, the head differs, or the PR is closed or still a draft, stop and report the blocker. The accepted commit remains the furthest End state reached. A step 0b branch guard or tip-check failure still reaches no End state.

Before reusing proof, [bind the author check receipt](../ship/references/suite-receipt.md#bind-the-commit-and-pr) to the observed PR URL, head branch, and head SHA. Account for every later repair or review-fix commit with its passing checks.

Verdict reuse check: fetch the exact base and head commits and compute the PR's three-dot patch id as in step 6b. Reuse the accepted Verdict only if the patch id matches and its passing steps cover the current required proof set. Record the current SHAs beside the verified ones.

If the patch differs or coverage falls short, run step 6b on the PR head under its existing repair and retry limits. Without an accepted Verdict, stop at commit and report the blocker. Push any accepted repair through step 0b's guard, read the PR again, and repeat the status, head, receipt, and proof checks. Do not start babysit for this repair.

If the PR body lacks the current Verdict or cites older proof, refresh it through `edit-pr` using the body file contract in skill://open-pr. Do this again whenever a later Verdict replaces it. If the host cannot update it, report the missing or stale citation without blocking End state open-pr.

Only after every PR in the run passes these checks, publish `reached: "open-pr"` with each PR's URL, observed head, and Verdict evidence. Pending or failing PR checks do not block this End state. If this is the effective stop, go to close-out without a separate Verdict comment, babysit, or ship. Otherwise continue to merge-ready.

Then run skill://babysit in drive mode with the chain facts and PR frontier. After babysit reports merge-ready, read each PR's base and head SHAs through `read-pr` and repeat the Verdict reuse check above. If the check fails, run step 6b on the current PR head. Push any accepted repair through step 0b's guard and run babysit again. A stack keeps one Verdict per PR. Post each accepted Verdict through `comment-pr` from a Scratch file, with its SHAs, patch id, expected proof set, per-step outcomes, evidence paths, notes, and Verifier identity. Unsupported `comment-pr` is a reported, nonblocking gap for merge-ready.

If a chained skill returns a found defect, apply [Found defects](#found-defects). After a repair commit, use the guarded push and current-head proof routes above. Keep the original failed check and any consumed retry in the run record.

Publish `reached: "merge-ready"` only after both current-head readiness and accepted proof cover the final patch. For shipped, run skill://ship with those facts and accepted Verdicts. Both skill://open-pr and skill://babysit return to this caller. Neither starts the next link. Stop at the effective End state or a reported blocker and report what was actually reached.

Conflict owner: babysit reports each conflict and each stale base here. ship reports each branch that `update-branch` cannot update and each step 2 move. The reported branch can be any branch of the run's stack. Fetch it and check it out, and fetch its target: the PR's base branch from `read-pr`, or the default branch for a step 2 move. For a step 2 move, first retarget the PR to the default branch through `retarget-pr`. Pass step 0b's branch guard against the reported branch before running `git merge <remote>/<target>`, because the merge can commit automatically. Resolve each conflict once. Resolve mechanical conflicts and behavior already decided by the ticket and spec. Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) to an unresolved behavior choice. If it needs the user's decision, run `git merge --abort`. Use `ask` under skill://flow-page's "Every ask in a Flow" when enrolled, or plain `ask` in chat. In a worker, return the question to the parent instead. Without the user's answer, leave the merge aborted and record a blocker. With the answer, merge again and apply it. Reconcile the reported caller drift, and pass the same guard before an explicit merge commit. Record the resulting commit through step 0b's post-commit check. Push it as a fast-forward to the PR's head branch with the step 0b push. Then check out the recorded local branch again. If the reported branch is the run's remote branch, record the new last pushed SHA, and record the merged target tip as the new base SHA. Then run babysit again, or return a moved PR to ship for its fresh verdict. If the diff changed, re-establish the affected proof and Blast radius findings.

## Close-out

Run close-out when delivery stops at the effective End state or a blocker. Route remaining held questions through [Question timing](#question-timing).

Before the final report, reconcile every Isolated clone the run owns through `skill://vstack-fan-out/WORKER-LIFECYCLE.md`. implement-spec runs local step 9 for its implementers and review fixers. Release eligible workers through omp without a new confirmation. Keep any surviving clone if the supported operation is unavailable or fails. If the lifecycle check cannot verify removal, report it as retained and `not verified`, never released. For an expired job row, preserve the failure and report the host prerequisite named in the lifecycle contract. Do not delete clone files directly or act on another run's checkouts.

Follow the caller's completion and configured tracker rules without a routine confirmation for closing proved tickets. Missing required proof leaves a ticket open. Preserve `plugin/rules/vstack-posting.md` for draft-first posting where required and the existing consent check for deleting unrecoverable work.

When the effective stop is End state open-pr and the run reaches it, report each PR link and say "The run did not wait for checks or reviews." Leave tickets that close through the PR open and report them as `closing through the PR`. Keep the Flow open while any such ticket is open.

When the run stops, at the effective End state, at commit, or at a blocker, publish a table Result on the caller's Stage with the columns Ticket, Status, Commit, and Proof. Write one row per ticket, or one row for unticketed work. Add a row for step 6 review fixes and for each step 6b Verifier repair commit:

- Ticket: the ticket's number and short title, a short name for the work, "Review fixes", or "Verifier repair".
- Status: `closed` only when the tracker confirms closure, `closing through the PR` when closure still depends on the PR, or the actual open or committed outcome with its reason.
- Commit: the short SHA of its commit, or `none` with where its changes wait, such as a held patch path or the working tree.
- Proof: red and green evidence paths and the accepted Verdict with its Verifier identity, patch id, and evidence paths, or the reason proof is missing.

Add one row per found defect. Use its disposition for Status, the repair SHA or `none` for Commit, and the proof paths, read-back issue link, or unresolved evidence for Proof. Count a found-defect repair only once if it is also a step 6b repair.

List worker outcomes separately in the close-out report and reply. For a verified release, give the worker identity, the observed release result, and the before and after evidence. For a retained worker, give its identity, why it stayed, and the preserved work and evidence paths. For an unsupported or failed release or unverified absence, include the diagnostic and any saved status. Worker retention is not a ticket closure or proof outcome.

Finish the caller's Stage through flow-page after publishing its Results and retiring unresolved questions with reasons. Close the Flow with `close` only when the requested End state was reached, every task is settled, no blocker or ticket remains open, and every Stage is finished. Otherwise leave it open. A completed Stage or a green observation does not close it.

## Publish delivery progress

This is the common publication contract for implement, implement-spec, tdd, pr, skill://open-pr, babysit, ship, and Verify setup and maintenance. Read `skill://flow-page` for the typed fields and receipts. Keep canonical run records, PR body files, Verify skills, and machine verdicts as real deliverables. Publish their human-facing Results on the same Flow, never a separate report page.

Follow `skill://flow-page`'s "Stage entry/exit line". A nested tdd cycle is part of the existing implementation run, not an independent result-producing run. ship publishes its validated human summary.

Record shared and local execution steps as `task` items before work. Reuse existing ticket and chain task ids from `show` instead of duplicating them. Update only changed fields. Activate a task when work starts; mark it done with concrete evidence only when its completion criterion holds. Use `skipped` or `inapplicable` with a reason for omitted work. A task waiting for a missing prerequisite stays pending or active with a linked `blocker`; resolve that blocker only when the prerequisite clears.

For implement and implement-spec, keep each task update and Timeline event in the coordinator's run record as it occurs. Include nested work that reports progress to the implementation Stage. Submit all pending task updates and Timeline events together in one Flow contribution at each milestone:

- After each ticket lands.
- After review.
- After each Verdict.
- At close-out, even when the run ends blocked. Flush every remaining update and event before finishing the Stage.

Keep pending items in the run record until their contribution commits. The Flow page can show stale task progress between milestones. Keep the existing timing for initialization, gating questions, rounds, answers, proof acceptance, and End state updates.

Other producers keep their existing timing, including ship, babysit, PR work, and Verify setup and maintenance. This applies even when the implementation chain calls them.

Keep one Timeline Result per run and use `revise.add` to append events. Include red and green checks, live proof, commits, held patches, failed pushes, PR reads, review dispositions, exact CI build links and consumed reruns, verifier verdicts, queued or armed requests, and confirmed merges when they occur. Give commands, outcomes, source SHAs, evidence, and known times. Unknown, blocked, failed, and skipped are outcomes, not success. Capture redacted logs, screenshots, patches, and verdict files as typed attachments and link them to the relevant Results or Timeline events. Missing proof gets an unavailable attachment with its reason.

Publish a delivery table with named rows and evidence links plus a Document for chain facts, limitations, review risks, and blockers that do not fit the table. Use Code/diff when source or change excerpts explain a result. Revise the existing Result or append new events rather than copying the whole run. Keep each fact in its own record.

Record observed PR URLs and states with `pr` items, then update those ids after later reads. Record checks with `check` items and evidence tied to the queried head and exact build. A pending check stays pending. Unknown, cancelled, skipped, unsupported, or unavailable provider states belong in the Timeline and Document, not a fabricated passed or failed check. Authored facts remain reported facts; the strip's read-only observations from the separate Code host and CI configurations remain separate. Never execute observation configuration or infer authorization, readiness, or End state from the strip.

Only the owning chain updates `end-state.reached`. Attach the establishing evidence at each step:

- `commit` after step 6b accepts proof of the committed head.
- `open-pr` after step 7 confirms every PR is open, ready for review, at the pushed head, and covered by accepted proof of its current patch.
- `merge-ready` after babysit's current-head conditions and final patch coverage pass.
- `shipped` after ship confirms every requested PR merged into the default branch with accepted proof.

Nested verification and PR drafting preserve the caller's requested End state. A standalone non-delivery draft or Verify-maintenance run uses `requested: "none"` only when it delivers no commit or PR.

Publish Results before finishing the Stage, including when blocked. Return all original hand-back fields and concrete evidence paths to the caller. Publication supplements the hand-back and grants no execution, tracker, PR, or merge permission.
