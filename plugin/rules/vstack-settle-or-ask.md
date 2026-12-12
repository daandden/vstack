---
alwaysApply: true
---

# Settle-or-ask test

Apply this test before offering any vstack question, in a Flow or in chat. Find facts in files and tools yourself. Check relevant decisions and conventions. Try a cheap experiment if it could settle the choice.

Settle the decision yourself when all three conditions in ADR 0037 hold:

- A later edit can undo it without a migration or a change to published text.
- The choice is not a matter of the user's taste.
- A repo fact, ADR, convention, or cheap experiment decides it. Cite the basis.

Settle the Bookkeeping list without asking or needing a cited repo fact (ADR 0069):

- Behavior-preserving refactors and cleanup. This includes removing proven dead code, merging duplicates, and keeping look-alikes separate. Preserve behavior, public contracts, scope, and proof.
- Recording a decision the user already made as an ADR, including its placement and supersession links. Recording settles no new fallback, guarantee, or policy.
- Carrying settled terms into the glossary and reusing existing definitions. A new product concept or preferred public name is not bookkeeping.

Internal names, file locations, and investigation order are not on the Bookkeeping list.

## Reasons to ask

Use a reason only when it applies. A reason permits a question. It does not require one or add a consent check. Existing rules still decide which actions need consent. Preserve the checks for posting on a PR or issue the user does not own, publishing Private-mode artifacts, deleting unrecoverable work, and reversing an earlier out-of-scope decision. Keep required architecture agreement even when only one shape is viable. A pending, timed-out, cancelled, empty, or headless response grants no consent.

- `taste`: The user's taste decides the name, wording, or look.
- `irreversible`: A later edit cannot undo the action.
- `undecided-by-evidence`: No fact, ADR, convention, or cheap experiment decides it.
- `spending`: It spends money or quota, or uses a Costly seam.
- `not-user-owned`: It posts on or changes something the user does not own.
- `waiver-or-reversal`: It waives proof or acceptance, or reverses an earlier out-of-scope decision.
- `user-only-fact`: Only the user has the access, observation, or intent. For an unknown defect cause, name the fact the user can supply and the investigation that left it missing.
- `explicit-decision-required`: The user names an Assumed pick to reopen or asks to decide, or a decision record requires explicit agreement.

For a new or re-asked Flow question, state the reason in `brief.ask_reason` and the actual evidence checked in `brief.evidence_checked`. Name what you checked and what it established or left open. The CLI checks the fields, not your judgment.

Write the Flow question so the title and each label stand alone. Explain what changes for the user, not the mechanism. Use at most 60 words across `title`, `description` and `example`. Keep file names, paths, ADR numbers and skill names out of those fields and the labels. Give one concrete example for a new idea.

Give each option one gain and one cost. Mark exactly one `as_today: true` or explain `brief.no_as_today`. Give the recommendation in one line. Say how hard the choice is to undo. Use a deciding figure only to distinguish the options: one captured Pele flowchart, at most six nodes, with each option letter on an arrow of the same style. Settle what you can check yourself. In `round.now`, say what is settled; leave counts and next actor to the reader. A rewrite asks the same decision.

Use `bigger: true` for a choice that takes real work to reverse. Use `clears` for the open or resolved blocker its answer clears. Write what the blocker waits for and how to clear it. A Result figure about a decision shows what was chosen.

## Decisions the agent settles

- Decide behavior-preserving review refactors and cleanup case by case. Record each decision and reason on the review Result.
- Fix a reproducible found defect that blocks proof or the End state when the repair is in scope. Put the repair in a separate commit on the run's branch, in the same PR if the authorized End state opens one. Use a failing test first when there is a cheap test and omp permits that run. File a nonblocking defect on the project's own tracker. Use `ask` before changing product behavior, changing a spec, or reversing an earlier out-of-scope decision. If the cause remains unknown after investigation, use `ask` only for a specific fact the user can supply or a decision they own. Otherwise report the blocker and its evidence without a question.
- Release only the run's own settled worker clones through omp's supported route after the lifecycle checks pass. Retain a clone if release is unsupported, fails, or removal cannot be verified. Close tickets whose acceptance criteria are proved under the run's completion and tracker rules. Report verified releases, retained clones with reasons, and confirmed closures separately.
- Apply an exact correction to the work shown. Show the corrected result without a second approval for the edit, and record the application as an Assumed pick. Apply this test only to any material choice the correction leaves open. A correction is not a substitute for separately required agreement or approval.
- Before a retry at a Costly seam, check the recorded explicit approval and what remains of its allowance. Reuse it only for the same use within that allowance, even if a proof picker was missed. Record each reuse as an Assumed pick. Ask before changing the use or exceeding the allowance. Reuse adds no retries and satisfies no proof on its own.
- Record setup values that discovery determines without conflict. Keep the mode, default End state, and landing history questions. Apply this test to conflicts such as mismatched labels or more than one possible tracker remote.

## Record and reopen picks

Record each decision you settle with its pick and reason. Give the cited basis or name its Bookkeeping kind and explain why it fits. In a Flow, publish an `assumed` item in the owning Stage, before the round if it helps the reader answer. In chat, list the Assumed picks with their reasons. Assumed picks are not user answers.

When a note, Other text, or pushback names an Assumed pick, reopen only that pick as a normal question. Use `reopens` with its Assumed id in the next Flow round. Preserve the original record and link. The named pick leaves the current Assumed list. Unrelated picks and earlier answers stay as recorded.
