---
name: code-review
description: Review changes since a fixed point on three axes, Standards, Spec, and conditional Blast radius. Runs each axis as its own reviewer in parallel, publishes a linked summary and findings on the Flow page, and asks only about findings it cannot decide. Use to review a branch, PR, work-in-progress changes, or changes since a commit, branch, tag, or merge-base.
---

Review the supplied change scope against the fixed point on separate axes:

- Standards checks the documented coding standards and smell baseline.
- Spec checks the originating issue or spec.
- Blast radius runs blast-radius only in a run when the diff touches what outside code depends on, or the user requests it.

Each axis runs in its own fresh `vstack-reviewer` so that findings from one do not mask another.

Resolve the absolute vstack root through the Private-mode rule once. Read `docs/vstack/issue-tracker.md` under that root in Standard mode, or `<vstack root>/config/issue-tracker.md` in Private mode. If it is missing, stop and tell the user to run `/skill:setup-vstack`. Subagents use the supplied root, never resolve it again.

Follow `skill://flow-page`'s "Stage entry/exit line". A subagent reviewer returns its structured review Result and open questions to the coordinator for publication in a Flow or delivery in chat.

## Process

### 1. Pin the fixed point

When the caller passes a pinned fixed point or diff command and commit list, reuse that scope. Also reuse any uncommitted work and untracked paths that the caller names. The PR case below does not run, and you create no checkout, even when the user's words name a PR.

Otherwise, when the user supplies a PR as a number or URL, pin it through these steps:

1. Read `code-host.md` under the vstack root: `docs/vstack/code-host.md` in Standard mode, `<vstack root>/config/code-host.md` in Private mode. If it is missing, stop and tell the user to run `/skill:setup-vstack`. For a CLI config, require a usable `read-pr` command row, not `unsupported`. For an MCP config, read the named server's current tool list, descriptions, and parameter schemas. Select its tool for `read-pr` by what it does and the arguments it accepts, using the recorded project facts. No operation row is needed. If discovery fails, the server is unreachable, or no tool can read the PR, stop and name the server and the failure or missing capability. Tell the user to connect that server or update setup. Never guess the host from the remote or use `ask` for a fixed point available through that host.
2. Read the PR through that `read-pr` command or selected tool. Use the config's project facts to interpret the response. The fixed point is the target ref's latest commit, the base SHA. The reviewed commit is the source ref's latest commit, the head SHA.
3. Fetch both exact commits from the repo and remote that the config names. For an MCP config, follow its project facts for fetching the PR's base and head, including a fork's head; do not assume GitHub or GitLab refs. For the GitHub and GitLab CLI configs, fetch the target branch and the PR head ref: `refs/pull/<n>/head` on GitHub, `refs/merge-requests/<n>/head` on GitLab. A fork's head need not be a branch on that remote. Make sure that both full SHAs resolve with `git rev-parse --verify <sha>^{commit}`. If the fetch facts or either commit are unavailable, stop and report the gap rather than reviewing a substitute.
4. Read PR source from Git objects at the head SHA, never from a checkout: `git show <head-sha>:<path>` reads a file, `git ls-tree -r --name-only <head-sha>` lists files, and `git grep -n <pattern> <head-sha> --` searches them. Read standards sources and callers outside the diff the same way. Create no checkout, and leave the user's working tree, index, and current branch unchanged. Only an executed Blast radius proof needs files on disk; it runs in an omp Isolated clone, as step 4, Run the reviewers, describes.

Otherwise use the commit SHA, branch, tag, or merge-base that the user supplied. If missing or ambiguous, check the request, branch history, and available comparison metadata. Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) before using `ask` for a fixed point the evidence cannot identify. Follow flow-page's "Every ask in a Flow" when enrolled, or use plain `ask` in chat. Do not review a guessed diff.

Make sure that the ref resolves with `git rev-parse <fixed-point>`.

Capture the review scope once. For committed work, use `git diff <fixed-point>...HEAD`; three-dot compares against the merge-base. When the caller passes uncommitted work, use `git diff <fixed-point>` against the working tree, including staged and unstaged changes, plus the contents of every untracked file the caller names. Capture those untracked paths explicitly; git diff does not include them. Stop for a bad ref or only when this complete scope is empty, not when `...HEAD` alone is empty.

Capture the commit list with `git log <fixed-point>..HEAD --oneline`; it may be empty for uncommitted work. For a PR, use `git diff <base-sha>...<head-sha>` and `git log <base-sha>..<head-sha> --oneline`. The head SHA replaces `HEAD`, and the uncommitted-work case does not apply. Give every reviewer the same diff command, untracked paths and contents, and commit list, and for a PR the head SHA with the Git object reads from item 4. Use this complete scope for Blast radius triggers and every axis.

For Blast radius, a run exists when the user typed `/skill:code-review` or a user-typed Matt skill runs code-review (for example, implement's review step). The prompt header `[IMPORTANT: User invoked the "code-review" skill` marks a direct user invocation. A child reviewer uses the run fact in its parent's brief. A model-started code-review is not a run.

Check Blast radius after pinning the diff. The user's words override the trigger list, including "check blast radius" and "skip blast radius", and the older "check safety" and "skip safety". A Blast radius trigger fires when requested or when the diff changes something that code outside it depends on:

- Public interface: an exported symbol, endpoint, CLI command or flag, or event changes or disappears.
- Persisted or wire data: a schema, migration, serialized format, stored key, or API payload.
- Configuration: a key, environment variable, feature flag, or default.
- Dependencies: an added, removed, or bumped dependency, a lockfile change, or a local patch change.
- Lifecycle or ordering: initialization, teardown, async timing, concurrency, or cache invalidation.

Record every trigger that fired, or `Blast radius: not triggered`. Record an explicit skip as `Blast radius: skipped by request`.

If a trigger fires outside a run, do not read `skill://blast-radius` or run the Blast radius reviewer. In the Blast radius report, name each trigger that fired. State that no blast-radius proof ran, and recommend `/skill:code-review` for the proof. Standards and Spec run as before.

### 2. Identify the spec source

Read the tracker workflow from the vstack configuration above. Look for the originating spec in this order:

1. Issue references in the commit messages (`#123`, `Closes #45`, GitLab `!67`, or tracker keys such as Jira `MY_PROJ-12`), fetched with their full body and comments through that workflow. For an MCP tracker, read the named server's current tool list, descriptions, and parameter schemas. Select the issue and comment read tools using the recorded project facts and original issue key, without per-operation config rows or assumed tool names. If discovery fails, the server is unreachable, or a needed capability is missing, name the server and gap in Spec's chat line, then try the next source. CLI, local-markdown, and no-tool prose configs keep their configured workflows.
2. A path the user passed as an argument.
3. A file under `docs/`, `specs/`, or `.scratch/` matching the branch or feature. In Private mode search `<vstack root>/artifacts/` instead of `.scratch/` too.
4. If there is no readable source, apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md). Use the fixed-point question route only when the user can identify a missing source that matters to the review.

Record Spec as `skipped` when the evidence establishes that no spec exists, including when the user says there is none. Record it as `unavailable` when an identified source cannot be read or no source could be identified. Give the reason in either case.

### 3. Identify the standards sources

Search the repo for every file that documents how code is written. Include `CODING_STANDARDS.md` and `CONTRIBUTING.md` whenever they exist. For a PR, search and read them at the head SHA through step 1's Git object reads, not in the working tree.

When the diff changes CSS, read skill://good-css. When it changes animation or motion behavior, also read skill://improve-animations with its review guide and RULES.md before judging. These conditions apply in the coordinator and delegated review work. Motion findings belong to the existing Standards axis, with its blocking decisions and evidence requirements, not a separate gate.

On top of whatever the repo documents, the Standards axis always carries the smell baseline below: a fixed set of Fowler code smells (_Refactoring_, ch.3) that applies even when a repo documents nothing. Two rules bind it:

- The repo overrides. A documented repo standard always wins; where it endorses something the baseline would flag, suppress the smell.
- Always a judgement call. Each smell is a labelled heuristic ("possible Feature Envy"), never a hard violation. Like any standard here, skip anything tooling already enforces.

Each smell reads *what it is* → *how to fix*; match it against the diff:

- Mysterious Name: a function, variable, or type whose name doesn't reveal what it does or holds. → rename it; if no honest name comes, the design's murky.
- Duplicated Code: the same logic shape appears in more than one hunk or file in the change. → extract the shared shape, call it from both.
- Feature Envy: a method that reaches into another object's data more than its own. → move the method onto the data it envies.
- Data Clumps: the same few fields or params keep travelling together (a type wanting to be born). → bundle them into one type, pass that.
- Primitive Obsession: a primitive or string standing in for a domain concept that deserves its own type. → give the concept its own small type.
- Repeated Switches: the same `switch`/`if`-cascade on the same type recurs across the change. → replace with polymorphism, or one map both sites share.
- Shotgun Surgery: one logical change forces scattered edits across many files in the diff. → gather what changes together into one module.
- Divergent Change: one file or module is edited for several unrelated reasons. → split so each module changes for one reason.
- Speculative Generality: abstraction, parameters, or hooks added for needs the spec doesn't have. → delete it; inline back until a real need shows.
- Message Chains: long `a.b().c().d()` navigation the caller shouldn't depend on. → hide the walk behind one method on the first object.
- Middle Man: a class or function that mostly just delegates onward. → cut it, call the real target direct.
- Refused Bequest: a subclass or implementer that ignores or overrides most of what it inherits. → drop the inheritance, use composition.

### 4. Run the reviewers

Run Standards. Run Spec only with a readable source from step 2. Run Blast radius only when a step-1 trigger fired within a run. An explicit "skip blast radius" or "skip safety" skips Blast radius even within a run.

When Blast radius runs, carry the project Scratch dir and session id through `skill://vstack-fan-out`.

For a PR, Blast radius runs first, in its own omp Isolated clone, outside the lines below. Before this step, read skill://vstack-fan-out and follow its isolation prerequisite and WORKER-LIFECYCLE.md. If the prerequisite fails, stop the review: publish Blast radius as blocked through step 5, report code-review as not run, and point at `/skill:setup-vstack`.

Spawn one `vstack-reviewer` via eval `agent(<prompt>, agent="vstack-reviewer", isolated=True, apply=False, merge=False)`: the Blast radius reviewer prompt below, the vstack root, the Scratch dir and session id. Wait for its result. If it cannot be spawned, stop: publish Blast radius as blocked through step 5 and report code-review as not run.

Save its hand-back, proof script, outputs, and the clone helper's reports outside its clone. That saved evidence is the safe trigger: release the child through WORKER-LIFECYCLE.md before step 5, including when the review stops early. Report a clone whose removal is not verified as retained. Then start the other axes through the lines below.

Count the axes that run through the lines below, leaving out a PR's Blast radius. With two or three, use this Fan-out line. With only Standards, use the single-subagent line below.

Before this step, read skill://vstack-fan-out.

Fan-out (skill://vstack-fan-out): parts: one per axis that runs. One `task` call; `tasks[]` has one item per part, each with `agent: "vstack-reviewer"`. Each `task`: that axis's reviewer prompt below, the vstack root, the Scratch dir and session id. Wait for every result. If they cannot start, stop: publish the affected axes as blocked through step 5 and report code-review as not run.

Issue the reviewer calls together in the foreground and aggregate every returned report.

Spawn one `vstack-reviewer` via `task` (`agent: "vstack-reviewer"`): the Standards reviewer prompt below, the vstack root. Wait for its result. If it cannot be spawned, stop: publish Standards as blocked through step 5 and report code-review as not run.

The Standards reviewer prompt must include:

- The full diff command, named untracked paths and contents, and commit list.
- For a PR, the head SHA: "Read changed files, standards sources, and callers from Git objects at this commit with `git show`, `git ls-tree`, and `git grep`, never from the working tree."
- The list of standards-source files you found in step 3, plus the smell baseline from step 3 pasted in full (the reviewer has no other access to it).
- For CSS changes, require the reviewer to read skill://good-css. For changed animation or motion behavior, require skill://improve-animations with its review guide and RULES.md. Pass the observed browser evidence and any unavailable checks. The reviewer applies the same conditions independently, ties blocking motion findings to applicable rules and evidence, and reconciles browser-supported exceptions rather than imposing a blanket property ban.
- The brief: "Report, per file/hunk where relevant, (a) every place the diff violates a documented standard: cite the standard (file + the rule); and (b) any baseline smell you spot: name it and quote the hunk. Distinguish hard violations from judgement calls: documented-standard breaches can be hard, but baseline smells are always judgement calls, and a documented repo standard overrides the baseline. Skip anything tooling enforces. Give each finding a short title, a label (`issue` for a hard violation, `suggestion` for a judgement call), whether it blocks the merge, its impact, the suggested change, and its evidence, in that order. Open the impact with what a user or caller sees, such as 'When you run X, Y happens instead of Z', then state the decision the user faces. The impact describes behavior only and names no file path; the file and line go in the evidence, for whoever fixes it. Say whether the cited sources settle the change, or why it needs the user's judgement. Under 400 words."

The Spec reviewer prompt must include:

- The full diff command, named untracked paths and contents, and commit list.
- For a PR, the head SHA: "Read changed files and the spec's related code from Git objects at this commit with `git show`, `git ls-tree`, and `git grep`, never from the working tree."
- The path or fetched contents of the spec.
- The brief: "Report: (a) requirements the spec asked for that are missing or partial; (b) behaviour in the diff that wasn't asked for (scope creep); (c) requirements that look implemented but where the implementation looks wrong. Quote the spec line for each finding. Give each finding a short title, a label such as `issue` or `suggestion`, whether it blocks the merge, its impact, the suggested change, and its evidence, in that order. Open the impact with what a user or caller sees, such as 'When you run X, Y happens instead of Z', then state the decision the user faces. The impact describes behavior only and names no file path; the file and line go in the evidence, for whoever fixes it. Say whether the spec settles the change, or why it needs the user's judgement, such as a spec line that reads two ways. Under 400 words."

The Blast radius reviewer prompt must include:

- The pinned diff command, named untracked paths and contents, and commit list.
- For a PR, the head SHA and the canonical Shared checkout toplevel: "You run in your own omp Isolated clone. Read source from Git objects at the head SHA, and run the step 5 proof only through blast-radius's Run a PR proof, using this clone. In this clone alone, you may run that section's clone helper `prepare` and `check` and the proof. Make no other write outside Scratch."
- Every trigger that fired.
- The run fact from step 1: "A user-started Matt run exists." A child runs Blast radius only when its parent's brief states this fact.
- The brief: "Run `skill://blast-radius` on this diff and skip its step 6. Return its hand-back in under 400 words, plus the proof script and its output."
- The project Scratch dir and session id, and a distinct run entry in the marked `blast-radius` session folder.

### 5. Show the report, then ask

Write the Flow question so the title and each label stand alone. Explain what changes for the user, not the mechanism. Use at most 60 words across `title`, `description` and `example`. Keep file names, paths, ADR numbers and skill names out of those fields and the labels. Give one concrete example for a new idea.

Give each option one gain and one cost. Mark exactly one `as_today: true` or explain `brief.no_as_today`. Give the recommendation in one line. Say how hard the choice is to undo. Use a deciding figure only to distinguish the options: one captured Pele flowchart, at most six nodes, with each option letter on an arrow of the same style. Settle what you can check yourself. In `round.now`, say what is settled; leave counts and next actor to the reader. A rewrite asks the same decision.

Use `bigger: true` for a choice that takes real work to reverse. Use `clears` for the open or resolved blocker its answer clears. Write what the blocker waits for and how to clear it. A Result figure about a decision shows what was chosen.


Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) to each finding before publishing the report. Decide findings the evidence settles, such as a documented-standard breach, a missing spec requirement, a confirmed risk, or a cleared claim.

Decide behavior-preserving refactors and cleanup case by case. Trace who owns each helper, which callers need it to change together, and what checks support the change. An exact duplicate can justify extraction when both copies implement one rule. Keep even identical copies separate when sharing would couple independent owners. Preserve public contracts, scope, proof, and acceptance criteria.

If resolving a finding would change behavior or a public contract, or choose product behavior the spec leaves open, apply the shared test to that choice rather than treating it as cleanup. Use one question per finding when a reason to ask applies and the choice needs the user's decision. If no question qualifies, publish no round and open no picker.

In a Flow, publish through `skill://flow-page` before asking about findings. Give the Stage a `status` sentence. If the change must not merge, record that verdict in `verdict`. Submit one `review` Result with all three `axes` and its authoritative `entries`. The page groups findings by whether they block the merge.

- Each axis names `standards`, `spec`, or `blast-radius`, and has a `status`: `findings` when it completed with findings, `clean` when it completed without findings, `skipped` when deliberately not run or not triggered, `unavailable` when its source or provider could not be read, or `blocked` when a prerequisite prevented completion. Every status except `findings` needs a `reason`. A blocked axis may retain findings already established, but its reason must name the uncompleted work. Never use `clean` for an axis that did not run.
- Each finding is one entry with a local `ref` such as `std-1`, its `axis`, `title`, `label`, `blocking`, `impact`, `location`, `action`, and `evidence`. `location` gives the source file and line, or the named interface when no source line is known. Keep each reviewer's order within its axis. The impact opens with what a user or caller sees. The script assigns the entry's id and links, including after a focused correction.
- Record `repair` on each blocking finding. Use `action` for the fix and `diff` for its changed lines. Update `repair` with `revise` as work proceeds. Record tests in `proofs`, even when their outcome differs from the repair state. See [Review fields](../flow-page/references/results.md).
- Blast radius risks use the same finding cards. Keep the confirmed or unproven proof level in the `label`, the consequence in `impact`, the proposed change and missing proof in `action`, and the proof script, command, and observed output in `evidence`. Publish the safety fact and cleared checks as a separate `ledger` Result. Do not repeat risks in that ledger. A clean Blast radius axis may still have a safety fact and cleared checks, but has no fabricated finding card.
- When a trigger fires outside a run, use Blast radius `skipped`, with a reason naming the triggers, stating that no proof ran, and recommending `/skill:code-review`. If reviewers cannot start, publish the affected axes as `blocked` with the launch failure before stopping.

Keep every finding visible, including findings you decide need no change. Put the decision and reason in the card's `action` and set `blocking` to match. Record a claim's decision in its `status` and `consequence` without overstating its proof. For a settled disposition, name the finding by title and ref in its Assumed pick. Tell the user they can reopen a decision by naming the finding in a note or message. Reopen only that pick under the shared rule.

In a Flow, prepare the round's `now` and each question's Decision `brief` using `skill://flow-page/references/reader-needs.md`. Include `brief.ask_reason` and `brief.evidence_checked` for every new or re-asked question, and `asked_again_because` on re-asks. Each question names the finding and ends with "?". Its `results` names `<review ref or id>/<entry ref or id>` so the script links both ways. Deliver the complete round and record answers through flow-page's "Every ask in a Flow" contract. Outside a Flow, use plain `ask` with the same decision context in chat.

Settling a draft finding does not authorize posting. Follow the [posting rule](../../rules/vstack-posting.md) before posting on a PR or issue the user does not own, even when no finding needs a question.

In a Flow, use flow-page's "Close the Stage" after recording the review decisions or no-question outcome.

With a Flow page, summarize each axis's count and worst issue in chat, or its explicit state and reason, instead of repeating the findings. Without a Flow page, deliver every finding, its evidence and decision, and each axis's state and reason in chat before asking about unresolved findings. For Blast radius include its triggers or skip reason and, when proof ran, whether the safety fact is proven or unproven. Never select a worst issue across axes. Present question links through flow-page's "Every ask in a Flow" contract, not in the completion summary. The caller receives each decided finding plus each question's answer. For a PR, report the Blast radius clone's release or retention as step 4 says.

## Why three axes

A change can follow standards but implement the wrong requirement. It can implement the spec but violate conventions. It can pass both and break an unchanged caller, stored data, or teardown order.

Reporting each axis separately stops one from masking another.
