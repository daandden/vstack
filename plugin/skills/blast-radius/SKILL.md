---
name: blast-radius
description: "Blast radius knowledge for code-review: find breakage outside the diff and prove the facts that make a change safe."
disable-model-invocation: true
---

# Blast radius

Find what a change breaks outside the diff before it ships. `skill://how` explains what code does. `skill://why` explains why it has that shape. Blast radius checks breakage elsewhere.

Listing callers is not the job. Follow dependencies that a symbol search does not reveal and prove the facts that make the change safe.

Follow `skill://flow-page`'s "Stage entry/exit line" for a safety-review run. The coordinator publishes reviewer evidence.

## Do not trust your own writeup

A convincing writeup is not evidence. Find the one or two facts that safety depends on and prove them with real code.

For each fact, get as far down this proof ladder as is cheap. State where you stopped:

1. Assertion alone. This proves nothing.
2. Source citation. Point at a real `file:line` or the library's source.
3. Failure walkthrough. Show why the bad case cannot happen, step by step.
4. Executed proof. Run a script or test that calls the real code and fails if the fact is false.
5. Running app. Reproduce the case in the app.

Step 4 is usually a small script that imports the same library version that the app ships and calls the exact function at risk.

## Scratch

Open the marked `blast-radius` session folder through `skill://vstack-tmp`. When this run delegates, pass the project Scratch dir and session id through `skill://vstack-fan-out`.

Use a distinct run entry inside the marked folder for proof scripts, outputs, and disposable data. Keep each runner's entry disjoint. The vstack root is separate from Scratch and is passed unchanged to nested writers.

## Steps

1. Read the change, its added, changed, and deleted symbols, and the behavior that the diff does not spell out. Pin the change once:
   - When the caller passes a pinned diff command and commit list, reuse them. When it also passes a PR's head SHA and Shared checkout, you run in the Isolated clone it started for you; use that clone for the step 5 proof.
   - Otherwise, when the user supplies a PR as a number or URL, resolve the vstack root once through the Private-mode rule, or use a supplied one. Then follow items 1–4 of the PR case in step 1 of `skill://code-review` to pin the base and head SHAs and read source from Git objects.
   - Otherwise resolve the fixed point from the supplied reference and comparison evidence. Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) before using `ask` for an unresolved fixed point. Follow `skill://flow-page`'s "Every ask in a Flow" when enrolled, or use plain `ask` in chat. A reviewer worker returns the question to its coordinator. Once resolved, pin `git diff <fixed-point>...HEAD` and `git log <fixed-point>..HEAD --oneline`.

   Use the pinned base and head from `skill://code-review` for the PR diff and commit history. Read further history only when a claim needs it.
2. Find the one fact that makes the change safe. For example, a cache operation only removes dead entries and has no other effect. Concentrate on proving that fact instead of listing hypothetical risks.
3. Look where a symbol search stops. Read the library source at its pinned version and any local patch. Trace microtasks, unmount and teardown, framework semantics, API JSON, database columns, wire formats, other languages reading the bytes, feature flags, and downstream consumers.
4. Assess each risk honestly. Name its likelihood and cost. Keep confirmed risks and list checked, cleared risks separately. Cite a real `file:line`. Report a search with no results as such. Never invent callers or APIs.
5. Prove the safety fact. Write a script or test in this run's Scratch entry that executes the real code, run it, and paste the observed output. For a PR, run it only through [Run a PR proof](#run-a-pr-proof). Preserve its command and script path. If you cannot run a proof, state the missing prerequisite and mark the fact unproven. A source citation alone is not executed proof.
6. Run `skill://compare-attempts` only when the user explicitly requests several attempts or compare-attempts. A big or wide diff alone does not start the pass or warrant a question. Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) before offering an optional pass. A reviewer worker returns any qualifying question to its coordinator. If the caller says "skip step 6", skip it even when the request mentions several attempts.

For step 6, declare kind `reply`. Give each runner the pinned diff command, commit list, any PR head SHA and Shared checkout, this skill's steps 1–5, and "skip step 6" to prevent recursion. Require the full hand-back, proof script, command, and observed output. Pass the project Scratch dir, session id, and each runner's distinct entry inside the marked folder.

Keep the rubric with the parent. It covers the safety fact, depth on the proof ladder, risks with real `file:line` citations, and cleared items. Pick the strongest hand-back as the draft. Graft confirmed risks from the others and drop unproven duplicates. Re-run every retained proof script in this run's entry in the marked `blast-radius` folder, through [Run a PR proof](#run-a-pr-proof) for a PR, and record its output. Apply no patch for kind `reply`. Retain the compare-attempts synthesis note and evidence paths.

The Blast radius reviewer in `skill://code-review` always skips step 6. That skill owns the Blast radius trigger list. Do not add a second trigger list here.

## Run a PR proof

A PR proof executes the head SHA's code in an omp Isolated clone. The Shared checkout's HEAD, index, and files stay as they are.

1. Declare the untracked inputs the proof needs, such as ignored config files or installed dependencies, as a JSON array of checkout-relative paths in this run's Scratch entry. Use `[]` when it needs none. Tracked files come from the head commit. The clone also carries the Shared checkout's ignored files, including build output and caches made from other source. List them with `git ls-files --others --ignored --exclude-standard --directory`, declare each one the proof needs, and keep stale build output out of the proof: load head source, or build from the head into this run's Scratch entry. Leave unrelated caches in place.
2. Use the Isolated clone your caller started for you. Check that your Working Tree notice names it and that its canonical Git toplevel differs from the supplied Shared checkout. Without a caller's clone, start a proof runner:

   Before this step, read skill://vstack-fan-out and follow its isolation prerequisite and WORKER-LIFECYCLE.md. If the prerequisite fails, stop: mark the fact unproven and point at `/skill:setup-vstack`.

   Spawn one `vstack-worker` via eval `agent(<prompt>, agent="vstack-worker", isolated=True, apply=False, merge=False)`: the proof runner brief below, the vstack root, the Scratch dir and session id. Wait for its result. If it cannot be spawned, stop: mark the safety fact unproven and report that no proof ran.

   Save the runner's reports outside its clone. That saved evidence is the safe trigger: release the runner through WORKER-LIFECYCLE.md, including when the run stops early, and report a clone whose removal is not verified as retained.
3. From the clone's toplevel, prepare it and save the JSON report:

   ```sh
   bun "$(realpath skill://blast-radius/scripts/pr-clone.ts)" prepare --clone <clone path from your Working Tree notice> --shared <Shared checkout> --head <head-sha> --inputs <inputs.json>
   ```

   Before it moves anything, the helper requires the working directory's canonical Git toplevel to equal `--clone` and to differ from `--shared`, and every existing input to resolve inside the clone after following links, including links in parent directories. It then detaches the clone at the head SHA, discarding the tracked edits the clone inherited from the Shared checkout, and checks each input again, including against links the head commit adds. The clone is disposable, so this discard is expected; the Shared checkout keeps its own edits. On `ready` with exit 0, continue. On `unavailable` with exit 3, report the safety fact unproven and name each missing input; the proof and all other head code stay unrun, and the missing input stays missing rather than created, copied, or stubbed. On `refused` with exit 2, report the reason and run nothing.
4. Run the proof with the clone's toplevel as working directory. Load head code from that directory, not relative to the script's own location. Then run the helper again with `check` in place of `prepare` and save its report. A refused `check` means the proof changed tracked source, so its output is unavailable as proof.

The proof runner brief:

> Run one Blast radius proof in your own omp Isolated clone. Check that your Working Tree notice names your clone and that its canonical Git toplevel differs from the Shared checkout <path>. Your coordinator wrote the proof script <path> and inputs file <path> for this run in its Scratch entry <path>. Confirm that both files lie inside that entry, read the script, and run only it. Follow blast-radius's Run a PR proof steps 3 and 4 for head <sha>. Save the `prepare` report, the proof command, stdout, stderr, exit code, and the `check` report in <your Scratch output path>, and return them with your canonical toplevel and HEAD.

## What to hand back

- What it does. State the change, including behavior that is not obvious from the diff.
- The one fact that makes it safe. State the fact, its proof-ladder level, and the evidence. Mark it unproven if no executed proof established it.
- Risks. For each, name the failure, real `file:line`, likelihood, cost, and a way to check it. Paste the proof for material risks.
- Cleared. State what you checked and why it is safe.
- Before you merge. Name the cheapest test or repro that catches the real bug. Include the proof script, command, and observed output.

Cite real code, and strip private information before publishing. The reply must state whether the safety fact is proven or unproven.

Publish the hand-back as a Document Result and the safety facts as a ledger. Use `confirmed` only for executed proof that establishes the claim, `cleared` for checked risks, and `unproven` with missing proof for source-only or unavailable checks. Keep proof-ladder level, likelihood, cost, alternatives, and exact observed output. Use Code Results for the proof script or relevant diff and Timeline for executed, blocked, or skipped probes. Attach redacted proof scripts and outputs while preserving their Scratch paths. The reply summarizes Results on the Flow page, not a separate report page.
