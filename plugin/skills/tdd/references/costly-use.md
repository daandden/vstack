# Check and record Costly uses

Use the absolute `costly-uses.sqlite` path in the run record. The coordinator records approvals. Workers claim starts and record measurements in that same ledger.

## Initialize once

For a fresh delivery, standalone tdd, or standalone ship run, initialize the ledger after creating its run entry:

```sh
bun "$(realpath skill://tdd/scripts/costly-use.ts)" init "$ledger"
```

Keep the ledger and its CLI version across resume, worker handoffs, retries, and chained ship. `init` refuses an existing path. If the recorded ledger is missing or unreadable, restore the original or hold affected work. An approval receipt does not show what the run already spent.

## Describe the use

Save one use per command or journey. Here is a Costly use:

```json
{
  "crew": "delivery/pr-12",
  "step": "app-read",
  "activity": "list staging records",
  "command": "bun scripts/drive.ts --list --project staging",
  "effect": {
    "operation": "list records",
    "service": "Example API",
    "route": "staging service account",
    "resource": "staging project records",
    "quota": "staging read quota"
  },
  "triggers": ["service", "account", "paid-quota"],
  "seconds": null
}
```

- `crew` names a stable proof context, such as a PR lineage or a ticket's development checks. Keep it across changes of head and retries. `step` is the proof step ID, and `activity` distinguishes commands in that step.
- `command` records the actual command for evidence. Omit secrets.
- `effect` names the operation, service, account or credential route, resource, and quota. Use `null` for an inapplicable field other than `operation`. Include the limits that affect the operation or resource. Keep these fields the same when only spelling, checkout path, or head changes.
- `triggers` lists the actual Costly effects, including external calls that a local command makes. Use `service` for a real service beyond localhost, `credential` or `account` for a real credential or account, and `paid-quota` for paid quota. Name the corresponding effect field for every trigger. Use `[]` when none apply, including for long local tests.
- `seconds` records the estimate, or `null` if unknown. Time is evidence, not an approval criterion or an execution deadline.

## Preview and record approval

Run `bun <tdd skill directory>/scripts/costly-use.ts preview <ledger> <uses.json>` on an array of uses. Each decision is `ordinary`, `covered`, or `approval-needed`. Preview accounts for one start per listed use without spending any.

Group known uncovered gating uses in one question. Name each effect and the number of starts requested. In a delivery, ask under [Delivery approval](#delivery-approval) instead. Keep optional activities separate under skill://implement/END-STATE.md's "Question timing". Apply provider point-of-risk approvals separately. A ledger allowance cannot grant provider permission.

Write the Flow question so the title and each label stand alone. Explain what changes for the user, not the mechanism. Use at most 60 words across `title`, `description` and `example`. Keep file names, paths, ADR numbers and skill names out of those fields and the labels. Give one concrete example for a new idea.

Give each option one gain and one cost. Mark exactly one `as_today: true` or explain `brief.no_as_today`. Give the recommendation in one line. Say how hard the choice is to undo. Use a deciding figure only to distinguish the options: one captured Pele flowchart, at most six nodes, with each option letter on an arrow of the same style. Settle what you can check yourself. In `round.now`, say what is settled; leave counts and next actor to the reader. A rewrite asks the same decision.

Use `bigger: true` for a choice that takes real work to reverse. Use `clears` for the open or resolved blocker its answer clears. Write what the blocker waits for and how to clear it. A Result figure about a decision shows what was chosen.

For a Flow, publish and ask under skill://flow-page's "Every ask in a Flow" and record the native answer separately. In chat, use `ask`. Record only a submitted answer that explicitly approves the named effects and limits. Silence, empty responses, cancellation, timeout, unavailable pickers, and headless picks never approve. Keep the original answer in the run record. The CLI checks the stated provenance and records scope. It cannot authenticate a human or infer consent.

Run `bun <tdd skill directory>/scripts/costly-use.ts approve <ledger> <approval.json>` with `decision: "approved"`, `channel: "flow"` or `"chat"`, and `answer` set to the immutable reference to the actual answer. Set `allowances` to an array of `{ "use": <complete use object>, "starts": <approved number of starts> }` entries, one per approved effect and trigger set.

On a delivery with an open [run journal](../../ship/references/verifier-journal.md), include the current coordinator's `lease` in the approval. A superseded coordinator cannot record approvals. Do not pass the lease to the Verifier.

The ledger matches approvals by `effect` and `triggers` within the delivery. A corrected command or another attempt does not change the scope. A different route, wider effect, or exhausted allowance needs a new answer. Replaying an answer cannot add starts. Record reuse as an Assumed pick with the original answer and remaining allowance. An allowance changes neither the proof requirements nor the retry limits.

### Delivery approval

These rules apply to an implement or implement-spec delivery, including its chained ship and every worker and Verifier that it starts. Standalone tdd, ship, setup-app-verification, and maintain-app-verification keep the start counts above.

- Before the first Costly use, group the known uncovered required uses in one question. Name each effect's operation, service, account or credential route, resource, and quota. Say that permitted repairs can spend more than the first attempt. Ask for no start count.
- Record each approved use without `starts` unless the answer itself sets a limit. That approval covers every start of the same effective use for the rest of the delivery, including permitted repairs, resume, other workers, and chained ship.
- Ask again only for a new effect, a new delivery, or a spent explicit limit. A grant recorded with `starts`, because the answer set a limit or it was approved before this rule, keeps that limit. Replaying its answer can neither raise nor remove the limit.

## Prepare final verification

Save one `expected.json` per attempt under the [Verdict contract](../../ship/references/verdict-record.md). Assign a unique attempt ID in the run record and keep it across resume. Keep genuinely human-needed steps in `expected.json`. Costly approval cannot replace a required human action.

Preview known required activities together. For several PRs in one batch, preview their required starts together so shared allowances cover the total. Preview optional candidates separately. Defer optional use of a shared allowance until it cannot consume starts needed by required proof. Leave uncovered optional activities unrun and handle their questions at close-out. Resolve uncovered required uses and preview again after any answer or change. Require `ready: true` when uses were previewed.

Immediately before starting, require a successful caller-side [admission](../../ship/references/verdict-record.md#proof-plan-and-admission) with the attempt's `expected.json` and `plan.json`. Preserve the results. On refusal, report the fix and proof gap and start no Verifier. Record the attempt as starting before delegation. Start one Verifier for that attempt without a launch question. If a start is uncertain, keep the evidence and follow the existing recovery rule instead of launching the same attempt again. Pass the ledger path, attempt ID, and proof context to the Verifier. Preview does not bind execution commands.

## Claim and measure execution

Prepare the run-owned working and evidence directories before claiming a start. Leave paths the command must create absent. Immediately before a command or journey, run `bun <tdd skill directory>/scripts/costly-use.ts claim <ledger> <execution.json>`. For a development check, supply `{ "execution": "<run-unique ID>", "use": <actual use object> }`. For final proof, include `"attempt": "<stable attempt ID>"` and `"phase": "initial"`.

Use `"phase": "recovery"` only for a permitted infrastructure rerun of a claimed initial use. Copy its `attempt`, `crew`, `step`, `activity`, `effect`, and `triggers` unchanged. Give the rerun a fresh `execution` ID and record the actual command. The ledger permits one recovery start per attempt and proof step, even when the step has several activities.

With an open run journal, coordinator claims include `lease`. The coordinator passes its current lease in the brief of every worker it starts while the journal is open, and that worker includes it in its development-check claims. A claim with a superseded lease or none is refused; return it to the coordinator. Final-proof claims include `verifier` from the attempt's private binding instead. Replacing the coordinator never changes the scope, allowance, or the active Verifier's credential.

Run only when the claim exits 0 with `ok: true`. Save the receipt first. A covered claim atomically consumes one start and returns the remaining allowance, or `null` for a delivery approval without `starts`. An uncertain start still consumes its claim. Keep the original execution ID on resume. Give a permitted rerun its own execution ID. The Verifier reports held steps to its caller. The caller handles approvals. Run mandatory teardown even if the ledger is unavailable.

After execution, including a failure or stop, retain the command evidence and elapsed time. Run `bun <tdd skill directory>/scripts/costly-use.ts measure <ledger> <measurement.json>` with `{ "claim": "<claim receipt>", "seconds": <elapsed seconds> }`. Preserve the receipt. A claim or measurement does not prove the step passed.
