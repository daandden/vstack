---
name: vstack-maintain
description: Update and Hand edit knowledge for the grill and implement, with read-only fact-finding and bookkeeping commands.
disable-model-invocation: true
---

# vstack-maintain

An Update moves one or more Pins through confirmed row decisions. A Hand edit changes a vstack skill, agent, or rule outside an Update. This Addon supplies case knowledge to the running Matt skill. implement owns the branch, commit, review, and End state chain.

An Update is one ticket and one implement session. A Hand edit can span tickets. Run the commands from the vstack checkout root. Resolve the checkout and script paths once and pass absolute paths in briefs. Read GLOSSARY.md, house-style.yaml, and every docs/adr file for the affected choices.

## Flow page and diagnostics

Follow `skill://flow-page`'s "Stage entry/exit line" when producing `plan`, `merge`, `check`, `prepare`, or `gates` outcomes. Confirmation questions belong to the run requesting approval. Publishing a Result grants no approval.

Keep the plan, decisions file, gate evidence, patches, and other canonical deliverables at their existing paths. Save raw command stdout, stderr, and exit codes under this run's `maintain` Scratch entry, redacting credentials first. Publish Results before returning, including blocked or failed runs: a table of command or gate outcomes with explicit skipped cases, plus captured evidence attachments for the raw diagnostics and canonical exports. Use a Document Result when explaining a conflict or blocker needs prose. Link the plan and confirmed hand-off without rewriting them as another source of truth.

A drafting worker returns the publication receipt and evidence paths with its existing gate result. It does not publish a separate report page.

## Fact-finding for the grill

Write the Flow question so the title and each label stand alone. Explain what changes for the user, not the mechanism. Use at most 60 words across `title`, `description` and `example`. Keep file names, paths, ADR numbers and skill names out of those fields and the labels. Give one concrete example for a new idea.

Give each option one gain and one cost. Mark exactly one `as_today: true` or explain `brief.no_as_today`. Give the recommendation in one line. Say how hard the choice is to undo. Use a deciding figure only to distinguish the options: one captured Pele flowchart, at most six nodes, with each option letter on an arrow of the same style. Settle what you can check yourself. In `round.now`, say what is settled; leave counts and next actor to the reader. A rewrite asks the same decision.

Use `bigger: true` for a choice that takes real work to reverse. Use `clears` for the open or resolved blocker its answer clears. Write what the blocker waits for and how to clear it. A Result figure about a decision shows what was chosen.


The grill runs these commands before it asks about a case:

```sh
bun scripts/vstack-maintain.ts plan [<upstream>|<upstream>@<ref> ...]
bun scripts/vstack-maintain.ts merge --plan <Scratch>/plan.json
bun scripts/vstack-maintain.ts check --plan <Scratch>/plan.json [<artifact> ...]
bun scripts/vstack-maintain.ts check <artifact> ...
bun scripts/vstack-maintain.ts check --take <upstream>:<path>
bun scripts/vstack-maintain.ts check --rename <artifact>=<new artifact>
bun scripts/vstack-maintain.ts check --remove <artifact>
```

`plan`, `merge`, and `check` make no branch or worktree and write nothing in a checkout. They can fetch into the external Upstream cache. `plan` writes one Scratch entry of kind `maintain` and prints its plan.json path, even when no Pin moves. Keep that path for `merge` and `check` in this session. All commands accept `--root <checkout>`, `--upstreams <cache>`, and `--remote <url>`. `plan` and `gates` also accept `--scratch <dir>`, the absolute Scratch dir for their entry. Without it, the script resolves the project's Scratch dir. `plan` and `gates` write under the marked `maintain` session folder, using `PI_SESSION_ID` unless `--session-id` supplies the parent id with `--scratch`. `-h` prints usage. JSON failures exit 2. The `--scratch` dir and the external cache must not be inside a checkout.

The plan classifies unchanged, changed, moved, removed, and new rows. It groups rows that share an artifact and diffs each held row from its own `held_at` and `held_path`, not the global old Pin. Both Upstream sides of adapt and merge rows already contain the ordered House style replacements (ADR 0008). Judgment rules still need an agent.

`merge` reports the file paths and line ranges where Upstream edits overlap local edits. It makes no draft and replays nothing. For a Playbook, the default destination is SKILL.md. If its contribution lives elsewhere, pass `--decisions <file>` with `file_maps`, keyed by row id and then Upstream file path. Each value is a path within the artifact.

`check` reports target actions, current register rows and Dispositions, callers, and name clashes at the current Pins. For a rename or removal, callers include Upstream forms such as `/<name>`, and `adopt_callers` lists callers that need a flip. With `--plan`, check also covers every artifact of the Update rows. Read the returned callers before asking.

Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) to Update and Hand edit choices after reading the diagnostics. Reuse the confirmed hand-off and record evidence-settled choices and reasons without a picker. Preserve the explicit approval for an adopt-to-adapt flip. Deliver a remaining question through `ask` under skill://flow-page's "Every ask in a Flow" when enrolled, or plain `ask` in chat. Publish diagnostics as Results, not speculative skill drafts. State each moved Upstream as `<upstream>@<ref>` with each decision and reason. Preserve row ids, new-item paths, and Hand edit targets in the hand-off. A later session cannot use this session's Scratch entry as its plan. Mechanical gates need no approval.

### Update cases

- Existing rows: Accept, Hold, or Change Disposition. A Hold keeps that row's text at its effective old version. Unresolved choices default to Hold. Pins can move while individual rows stay on Hold.
- Changed rejects: compare the new text with the reason and revisit condition. Also reconsider unchanged rejects whose reason starts `Deferred at `.
- New items: Accept, Defer, or Change Disposition. Read the entire item. A new item has no older contribution to Hold. Defer records reject with `Deferred at <pin>: <gist>`.
- Adopt: byte-identical at the selected Pin, minus agents/openai.yaml. A required House style row, a caller fix, a rename, or a Fan-out fix can require adapt. Obtain explicit approval for an unconfirmed flip and record its reason. Never patch an adopt copy and leave its row adopt.
- Removed items: when a decision remains, give no recommended option. For an unshared artifact, offer Drop, Keep as a vstack original, and Hold. For a shared artifact, offer Remove its contribution, Keep its contribution as vstack text, and Hold. Never delete an artifact that another row still names.
- Renamed adopt items: for a remaining choice, offer Follow the new name, Keep the vstack name, or Hold, with no recommendation. Follow keeps adopt and changes every caller. Keep requires an adopt flip and a required House style replacement from the new Upstream name to the vstack name. Apply the shared test to other moves, then handle the text by Disposition.

### Hand edit cases

- Add: a new original skill, agent, or rule joins `originals:`. A new name must not clash with an Upstream item at a current Pin.
- Clash: for an unresolved clash, offer Take the Upstream item if `check` allows it, or Pick another name. A rename cannot take a clashing item. Give no recommended option.
- Take: a rejected or unregistered item at its current Pin, never a newer ref. Check prints the artifact, row, Disposition, and matching required House style rows. Record the one-line reason from the decision and evidence. Adopt takes stay byte-identical. Required rows can make a take adapt.
- Edit or rename of adopt text: for each unconfirmed flip, offer Flip to adapt or Drop this target, with no recommended option. Include each affected adopt caller. If the user drops a required caller, also drop the rename or removal that needs it.
- Rename: keep the artifact kind, move the artifact, set a skill's frontmatter name to the new folder name, and change every caller. Record the required rename House style row.
- Remove: delete the artifact and change every caller. Rows that name only that artifact become reject. Record the one-line reason from the decision and evidence. Shared rows keep their other artifacts.
- Drop an Upstream: remove its Pin and every register row of it. Remove artifacts that only those rows name and change their callers. Identify Upstream-only House style rows and rules from source and usage. For a remaining ownership choice, give no recommended option.

A timed-out answer is not confirmation. The grill uses its own question and closing steps. It never substitutes an automatic answer or unavailable questioning for the user's decision. Renew an unresolved question through the shared Flow publication and `ask` contract, with `again` on the Flow-authored question as the shared protocol says.

## Knowledge for implement

Draft every Update and Hand edit in one isolated `vstack-worker`. The installed plugin can load from the Shared checkout, so only patches that pass the scoped gate may land there. Validate and the load smoke still run in full. Between a draft landing and implement's shared step 4, the Shared checkout can contain a tree that no integrated check has covered yet. implement owns the branch, review, commit, and PR in the Shared checkout.

The parent tracks each drafting and review-fix-wave worker through skill://vstack-fan-out/WORKER-LIFECYCLE.md. After its accepted patch lands and no question, conflict, or follow-up needs it, release the settled worker and record the observed outcome. On gate failure, a changed plan, an unavailable notice, a failed apply, or any early return, preserve useful unapplied drafts and diagnostics outside the clone before deciding release. Keep exact held and retry patches in stable Scratch copies. Running or still-needed workers stay retained with concrete reasons. Each fresh fix wave or retry has its own lifecycle entry; the drafting worker never releases itself.

Record a stable proof context for the draft or review-fix wave. Pass its `crew` and the delivery run's absolute Costly use ledger path in every drafting brief, including retries and after resume. While the delivery's run journal is open, also pass the current coordinator lease. The coordinator alone records approvals.

Spawn one `vstack-worker` via eval `agent(<prompt>, agent="vstack-worker", isolated=True, apply=False, merge=False)`: the drafting brief below, the confirmed hand-off, the shared ledger path and stable proof context, the vstack root, the Scratch dir and session id. Wait for its result. If it cannot be spawned, stop: report the Update or Hand edit as not done, and point at `/skill:setup-vstack` when `task.isolation.enabled` is off.

Read the worker's patch path from omp's completion notice, `Isolation: changes captured at … (apply=false). Not applied.`, as skill://implement/END-STATE.md step 6b does. Never derive a path from an agent id. Require passing typecheck and a passing `gates --tests <files>` report for the patch. If either check fails, land nothing and report the failing check and evidence path. Read the patch and apply it on implement's branch in the Shared checkout with `git apply -- "<patchPath>"`.

For each wave of review fixes, as implement's END-STATE.md step 5 defines them, run the single-subagent line above again after the earlier patch landed. Give the fresh worker code-review's result and the fixes it calls for. Keep only those fixes in the patch. Update the affected checks and follow the drafting brief's typecheck and scoped gate rules. A branch's existing Change note covers review-fix pushes without another note or a raised version. If the fixes change a target, a row, a decision, or the Change note's text or level, run `prepare` before the scoped gate. Land the patch the same way. Draft fixes only in the isolated worker.

### Drafting brief

Write only in your clone and in the marked `maintain` session folder. Open that folder in explicit subagent mode through `skill://vstack-tmp` before saving manual evidence. Never commit. Run every command from your clone's root. Pass `--scratch <project Scratch dir> --session-id <parent session id>` to every `plan` and `gates` run.

Run `bun install --frozen-lockfile` in your clone before the maintainer commands.

Use the passed ledger and proof context to classify, claim, and measure checks under `skill://tdd/references/costly-use.md`. Save the receipts with the gate evidence. On resume keep prior execution IDs and receipts. A fresh execution gets a distinct ID. Return a held check and its refusal to the coordinator rather than recording approval yourself.

For an Update, rerun `plan` at each stated `<upstream>@<ref>`. Compare its row set and new-item paths with the confirmed hand-off. If they differ, stop with a report of the difference. Do not apply decisions to unseen rows. Write the decisions file yourself from the confirmed decisions. For a Hand edit, rerun `check` at the current Pins for the targets and their callers.

Before drafting, read `plugin/rules/vstack-writing.md` and the skills that it names. Read `skill://skill-creator` for skill changes. Write and merge each accepted row's Upstream text into the vstack text yourself. Keep each row's effective old baseline and reason in view, especially for shared artifacts. Keep clean hunks and resolve overlaps from the actual texts. No script composes row drafts. Leave held rows' text alone.

Apply the judgment-based House style rules to new adapt, merge, and original text: Fan-out lines, single-subagent forms, skill references, and ask-tool. Check against every contributing row's reason and the ADRs. A real trade-off can need an ADR. Ordinary reversible edits do not. Follow `skill://domain-modeling` for that decision.

For a removal or rename, change every caller in your clone. Each changed adopt caller needs its confirmed flip and reason. Write or move adapt and merge artifacts yourself. `prepare` writes adopt copies and takes from the Pin, not agent-authored adopt drafts. It keeps an existing adapt take so a correction survives another prepare.

#### One decisions file

Store the file outside your clone, inside the marked `maintain` session folder. It can contain Update rows, Hand edit targets, and Upstream drops together:

```json
{
  "decisions": [
    { "id": "matt/example", "action": "accept", "reason": "The current reason still holds." },
    { "id": "matt/held-example", "action": "hold", "reason": "Keep this contribution." },
    { "id": "matt/new-example", "upstream": "matt", "path": "skills/engineering/new-example", "action": "defer", "gist": "Review after the caller changes." }
  ],
  "targets": [
    { "action": "edit", "kind": "skill", "artifact": "plugin/skills/local-example" },
    { "action": "edit", "kind": "skill", "artifact": "plugin/skills/adapt-example", "reason": "The edit adds the local contract." },
    { "action": "edit", "kind": "skill", "artifact": "plugin/skills/adopt-example", "flip": { "confirmed": true, "reason": "The caller needs the local contract." } },
    { "action": "add", "kind": "rule", "artifact": "plugin/rules/local-contract.md" }
  ],
  "upstreams": [
    { "action": "drop", "upstream": "old-upstream", "house_style": ["old-upstream-rule"] }
  ],
  "changelog": ["Record each shipped change in the repo's style."]
}
```

Update rows use `action` accept, hold, or defer. A changed Disposition uses `disposition`, `artifacts`, and `reason`. New accepted rows also need `upstream`, `path`, and a unique `id`. Removed rows use `removal` drop, original, remove-contribution, or keep-contribution. Renamed adopts use `rename` follow or keep. Keep needs `disposition: adapt` and a new reason. Hand edit actions are add, edit, take, rename, and remove. `kind` is skill, agent, or rule. Takes also need `upstream`, `path`, and `reason`. Renames need `to`. Removals that make rows reject need `reason`. `flip` belongs only to an adopt edit or rename.

An `edit` target can carry an optional, nonempty, one-line `reason`. `prepare` sets that reason on every adapt row that lists the artifact. Other Dispositions keep their reasons. An adopt flip still uses `flip.reason`.

An `upstreams` entry drops a whole Upstream that the user confirmed to drop. `prepare` removes its Pin from `pins.yaml` and every register row of that Upstream, of every Disposition, so none stays as reject. It removes every House style row whose `upstream` is that key, plus each row or rule id in `house_style` that applies only to that Upstream's text. Delete each artifact that only those rows name before `prepare`, and add a `remove` target for each shipped one so `prepare` checks its callers. `prepare` refuses while such an artifact exists, as it does for a `drop` removal. Run `bun scripts/check-register.ts` on the result.

Run `prepare --decisions <file> [--plan <rerun plan.json>]`. It starts from branch HEAD and replays earlier accepted decisions at that HEAD, so later targets keep earlier uncommitted rows and Change-note entries. Repeat a target's confirmed decision when revising it. Keep the original plan for an uncommitted Update. It writes the Decision register, Pins, Hold fields, House style rows, adopt copies, takes, and one Change note. Repeats at the same HEAD update that note and combine entries without duplicates.

The Change note records patch for a Hand edit, minor for an Update, and major when a shipped skill, agent, or command name is removed or renamed. `prepare` preserves comments, quoting, flow style, key order, and untouched YAML text. It leaves `plugin/package.json` and CHANGELOG unchanged. A maintainer-run Plugin release later folds pending notes into a dated CHANGELOG heading and raises the version once. See [Change notes and Plugin releases](../../../docs/maintainer.md#versions-and-changelog).

`prepare` refuses independently changed replacement inputs with `category: input-conflict` and `conflicts` paths. Reconcile those differences without discarding the other task's work. An earlier preparation owns only its recorded output bytes, not every dirty file. A competing run receives `category: preparation-busy`; retry after the owner finishes. See [maintenance preparation ownership](../../../docs/maintainer.md#preparation-ownership) for receipt, lock, and partial-write recovery.

After the last change in your clone, run `bun run typecheck`, then run `bun scripts/vstack-maintain.ts gates --tests <files>` with the existing test files that cover the changed paths. For prose-only changes, use existing tests for the affected workflow and state that they do not test the prose. Do not add guidance-string assertions. Only the test phase is scoped. Validate still checks the changed skill folders, the register check still prepares the required Upstream cache, and the load smoke still runs in full.

Every invocation retains its `report.json` and command stdout and stderr in one Scratch entry of kind `maintain`. The report names the exact selected files in `testFiles` and records each phase's duration, outcome, command, revision, and runtime environment. Test subphases report non-browser tests, browser tests, and candidate-reader preparation when present. The smoke runs outside the home directory, always removes its temporary directory, and retains failed smoke artifacts in that same entry.

Full gates record phase `shadow` receipts with input hashes, predicted reuse, and the fresh outcome. Read unknown-input and evidence-completeness reasons as ineligibility, not permission to omit checks. Shadow hits never skip work or authorize delivery. A scoped report is never full proof. Shared step 4 selects and runs the integrated change's checks before review under skill://implement/END-STATE.md's "Check selection", and runs the full gate only when no scoped gate covers the change and omp permits it. The independent Verifier owns final proof on the committed head. Actual reuse needs a separate decision.

Any failure, interruption, or incomplete required phase blocks the patch. A background acknowledgement is not a completed check. Fix the cause and rerun typechecking and the scoped gate after the final fix. Return the typecheck outcome, each gate stage's name and `ok` value, and the evidence paths. If a failure remains, report the failing check and its evidence path. Compare the same commands and environment when measuring improvements. Summed phase occupancy across concurrent invocations is not elapsed delivery time. The non-browser suite is the measured optimization target, and browser parallelism alone does not address that cost. No judge or sample corpus runs in this gate.

## Plugin release

The maintainer runs `bun scripts/vstack-maintain.ts release` from a commit with pending Change notes. It folds that commit's notes into a dated CHANGELOG heading, raises the version once by their highest level, removes those notes, and records the prepared commit in `plugin-release.json`. It leaves working-tree changes for a normal PR. Notes added later on main stay pending without preparing the Plugin release again. ship does not cut Plugin releases.

Keep the receipt with the Plugin release's manifest, CHANGELOG, and note removals. Reconcile changed Plugin release inputs before retrying `input-conflict`. See [Change notes and Plugin releases](../../../docs/maintainer.md#versions-and-changelog) for CI validation and command guarantees.

## Extra criteria in implement's one code-review pass

Use these criteria in the existing pass, not a second review or a separate closing gate:

- Trigger: compare changed visible skill descriptions with neighboring skills for requests that can select either. Only for an overlap, use the selection-only trigger evals in skill-creator's trigger-evals reference. Return the queries, scores, and evidence paths. A hidden Addon gets no trigger eval: its description never selects it.
- Domain: check every change against every ADR and the glossary. Name the ADR or term for a conflict or an avoided word.
- Subagent: inspect targets and the skills they call for concurrent subagents outside a Fan-out line, unnamed or non-vstack roles, and Flow-bound user questions that bypass flow-page's "Every ask in a Flow" contract, including CLI publication and separate answer recording. Preserve genuinely unbound `ask` and the native approval exception in `skill://flow-page`.
- Update Fan-out: review every changed Upstream item, adopt included, and every caller, including callers whose own Upstream text stayed unchanged. Follow calls across skills. Check the Session model rule (ADR 0004), roles, and asking wording. Check that every step with two or more parts uses the Fan-out line, and that every single-subagent line ends with a stop or skip clause from skill://vstack-fan-out's FORMS.md, so that no caller does a subagent's work itself. Check each accepted row's hunks against the final text so no Upstream change is lost. Return reviewed paths, findings with file and line, evidence, proposed fixes, and open questions without asking. Review coverage that is missing is not a clean result.

When implement delegates these criteria, use code-review's Fan-out line and reviewer briefs. Pass the resolved vstack root, target and caller paths, code-review's result from any earlier review, and the project Scratch dir and session id when the reviewer writes Scratch. implement handles findings in its review step and owns every later commit and publication action.
