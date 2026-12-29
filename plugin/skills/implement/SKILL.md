---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
disable-model-invocation: true
---

# Implement

Read [END-STATE.md](END-STATE.md) before work. It owns the shared steps 0a–0b, 3b, 4–6, 6b, and 7, also used by hillclimb and tune-llm-flow. Run them at the points below, not as a separate invocation per ticket.

When the gathered task intent calls for sustained, measured improvement of an app's LLM-flow quality, cost, or latency, read skill://tune-llm-flow and reuse the setup contract in the source. Keep the run-start `inject_principles` call; the contract carries task facts, not stored Addon picks.

For CSS implementation, read skill://good-css. Include that CSS requirement in delegated briefs; work without CSS does not need it.

Before task-specific items, open the todo list as END-STATE.md says, with the shared steps and steps 1–3 below as `local` steps.

Run shared steps 0a–0b once.

If the user passes a ticket reference, resolve it through the configured issue tracker. Use project context and parent links to disambiguate it. Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) to any ambiguity that remains before using `ask` under flow-page's "Every ask in a Flow" when enrolled, or plain `ask` in chat. Fetch the full body and comments and state the title before starting. Load the full instructions for skill://tdd and skill://code-review at their steps below.

## Work within the agreement

Write the Flow question so the title and each label stand alone. Explain what changes for the user, not the mechanism. Use at most 60 words across `title`, `description` and `example`. Keep file names, paths, ADR numbers and skill names out of those fields and the labels. Give one concrete example for a new idea.

Give each option one gain and one cost. Mark exactly one `as_today: true` or explain `brief.no_as_today`. Give the recommendation in one line. Say how hard the choice is to undo. Use a deciding figure only to distinguish the options: one captured Pele flowchart, at most six nodes, with each option letter on an arrow of the same style. Settle what you can check yourself. In `round.now`, say what is settled; leave counts and next actor to the reader. A rewrite asks the same decision.

Use `bigger: true` for a choice that takes real work to reverse. Use `clears` for the open or resolved blocker its answer clears. Write what the blocker waits for and how to clear it. A Result figure about a decision shows what was chosen.


Read the supplied spec and tickets, including their context pointers, testing decisions, and decision-coverage records. Carry their agreed responsibilities, interactions, observable guarantees, constraints, and rationale into each slice. Use the existing inputs; a separate Architecture brief is not a prerequisite. Build sessions select Addons fresh rather than inheriting Addon pointers from those inputs.

Choose signatures, local types, private decomposition, file layout, and ordinary algorithms within that agreement. A parameter adjustment or private helper extraction needs no new architecture approval when it preserves the agreed behavior. Judge consequences, not signatures or visibility: a matching provider interface can still change residency, security, durability, or failure guarantees.

Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) before raising a departure question. Preserve the explicit agreement boundary for an actual consequential departure.

If repository evidence shows that a slice requires a consequential departure from an agreed responsibility, contract, or guarantee, pause the affected work. Record the governing decision, evidence, affected behavior, viable options with trade-offs and a recommendation, and the missing decision as an open question. In a direct run, use ordinary `ask` in the existing Stage under `skill://flow-page`'s "Every ask in a Flow" contract, including CLI publication and separate answer recording. In a subagent, return it to the orchestrator with the held work and evidence paths. Preserve useful partial work, but commit no affected slice and claim no completed delivery while its decision is unresolved.

Resume affected work only after the user's own answer resolves the departure. A recommendation, Headless automatic pick, timeout, cancellation, or absent answer is not approval. Keep unresolved questions and held work visible in the existing run record and reply. A new production interface for a test is a departure under skill://tdd's seam rule.

## 1. Pick the seams

Before the first code change, pick and record seams by skill://tdd's "Seams: where tests go" rule.

## 2. Red then green per slice

Implement the work described by the user in the spec or tickets, one slice at a time through skill://tdd. Plan each slice's red and green checks at its seam before its first code change, as END-STATE.md's [Check selection](END-STATE.md#check-selection) says. Run the red check before the change only where omp permits that run, then write only the code that turns it green. Follow tdd's seam rule for any Costly seam.

Publish each slice's red and green commands, observed outcomes, and captured proof through END-STATE.md's "Publish delivery progress". Where omp forbade a red run, publish that limit instead. Prose-only work may have no meaningful failing behavior test; state that limit instead of adding guidance-string assertions. Keep the slice task active until its actual completion criterion holds.

## 3. Run checks

After the last edit of the implementation, run the development checks that [Check selection](END-STATE.md#check-selection) picks for the changed paths. Shared step 4 checks the integrated change before review.

When you find a defect the change did not cause, follow [Found defects](END-STATE.md#found-defects). The implementer owns an in-scope blocking repair. Keep its hunks separate for step 6. If an Addon requires an isolated drafting worker, keep that route for the repair.

After all tickets and independent slices are finished, run shared step 3b, then step 4. Run shared step 5 once over the whole completed diff, before step 6 (Matt's order). Commit only accepted, checked work in step 6. Run step 6b on the committed head, then step 7 once for the invocation, up to the settled or capped End state.

If the tracker closes work through PRs, pass each ticket whose acceptance criteria are proved to skill://open-pr in shared step 7 as a closing reference. At End state commit, those tickets stay open. At End state open-pr, report them as `closing through the PR`. When delivery stops, read the tracker state back before reporting any ticket as closed. If the tracker does not confirm closure, report the observed status or the reason readback failed under [Close-out](END-STATE.md#close-out).

## Reply

Report the requested and reached End state, commits, PR URLs and observed status, development checks with their scope, unchecked gaps, and evidence paths, each accepted Verdict with its verifier identity, patch id, and evidence paths, Blast radius findings, open prune-comments work, and every skipped step or blocker. Do not claim a PR, readiness, merge, or End state that the chain did not observe.

Include the [found-defect outcomes](END-STATE.md#found-defects) from the run record, even if the run stopped before step 7.
