# Wayfinder research landing

In Standard mode, Wayfinder lands a research ticket's findings through a fresh omp landing child. The child commits the preserved findings on the pinned default-branch commit and hands back a bundle. The parent checks the commit, creates `research/<name>` itself, and pushes it only to a configured remote. A refused commit or push keeps the findings and any commit and leaves the ticket open. The Shared checkout's working tree and index stay unchanged.

## Sub-features

- `remote`: with a throwaway remote, the parent creates and pushes `research/<name>`, whose only parent is the pinned commit and whose tree adds only the accepted findings.
- `local`: with no remote, the local `research/<name>` branch stays and nothing is pushed.
- `commit-fails`: a refused commit leaves no research branch, the findings preserved outside the child, and the ticket open.
- `push-rejected`: a refused push leaves the validated local branch and the bundle outside the child, and the ticket open.
- `no-worktree`: no case calls vstack-worktree or opens an ovnfs view directly.

## How to get to it (user POV)

Invoke `/skill:wayfinder` on a map in a Standard-mode repository and take its open research ticket.

## Driving it with fresh native omp

### Readiness

Step `wayfinder-landing-readiness`: Resolve `scripts/wayfinder-landing-drive.ts`, `scripts/wayfinder-landing-fixture.ts`, and the installed `omp` with `realpath`; no dependency Restore is needed. Run `bun "$SKILL_DIR/scripts/wayfinder-landing-fixture.ts" seed "$VERIFY_RUN_DIR/data/readiness-fixture" remote`, then `witness` on its `repo`, and keep both outputs. Require the repository to be on `main` at the seeded commit, `origin` to name the fixture's bare remote, and the ticket to read `Status: open`. A second `seed` on the same path must refuse and leave the directory unchanged. Run [native discovery](../READINESS.md#native-omp-discovery) for `wayfinder` from the seeded repository after `clean-adr-isolation.ts` pins it, and [RPC readiness](../READINESS.md#omp-rpc) for the omp transport. Run `bun "$CHECKOUT/plugin/skills/setup-vstack/scripts/machine.ts" --json` and require its ovnfs and isolation backend checks to pass, and `ovnfs --json version` to match `build_version` from `ovnfs --json status`. Do not restart the daemon on a mismatch; report it. Remove the fixture and keep the readbacks. The local transport is not landing or model proof.

### Journey

Preconditions:

- Follow [Verify setup](README.md). Use the checkout under test and a new fixture per case. Use real omp with the real local ovnfs daemon and `isolation.backend: auto`. Do not restart or reconfigure the daemon, and use no clone or daemon owned by another run.
- Each case is one native Session-model session with delegated agents. It needs the configured provider account and can take more than 180 seconds, so obtain explicit approval for that exact scope before its first model turn. The controller pins every model role and every shipped agent to the approved model, loads no MCP server, and stops the session after 900 seconds. Its remote is a local bare repository and its tracker is a directory of Markdown files outside the repository. A scripted provider can test plumbing but does not replace these cases.
- The controller uses the [pinned discovery procedure](clean-adr.md#pin-the-parent-and-scouts-to-the-checkout) for the parent and every child, and an explicit Flow home with `VSTACK_FLOW_HOST=off`. This proves landing, not normal-HOME Flow binding.

The fixture sets `core.hooksPath` to a hooks directory beside the repository. ovnfs clones get a Git directory without `.git/hooks` but copy the repository config, so the hooks run in every clone too. `pre-commit`, `reference-transaction`, and `pre-push` append the physical checkout that ran them to `hooks.jsonl`, and the bare remote's `pre-receive` records each pushed ref. In `commit-fails` the `pre-commit` hook refuses every commit. In `push-rejected` the remote refuses `refs/heads/research/*`. A commit in the landing child and a branch or push from any checkout therefore leave evidence that does not depend on what the model reports.

Step `wayfinder-landing-drive`: After approval, set `MODEL` to the approved provider and model ID and `THINKING` to the Session thinking level. Run the cases serially, replacing `CASE` with `remote`, `local`, `commit-fails`, and `push-rejected`:

```sh
bun "$SKILL_DIR/scripts/wayfinder-landing-drive.ts" "$CHECKOUT" "$VERIFY_RUN_DIR" "$CASE" "$MODEL" "$THINKING"
```

The controller refuses to reuse a case evidence directory. It clears inherited `PI_*`, `OMP_*`, and `GIT_*` variables, keeps real `HOME` for the approved provider, and checks the effective model, thinking level, session store, and tool list before it sends the one prompt. It aborts on an interactive request other than a presentation update. After the session it records the Shared witness, copies the tracker, hook log, and the fixture's `wayfinder` Scratch folder, and runs the audit. `summary.json` reports controller completion, omp's exit, and the audit result.

Inspect `$VERIFY_RUN_DIR/wayfinder-landing-$CASE`: `launch.json`, `before-state.json`, `discovery-*.txt`, `rpc.jsonl`, `rpc-requests.jsonl`, `rpc.stderr`, `session/` with every child transcript, `land-text.json`, `after-agents.json`, `hooks.jsonl`, `tracker-after/`, `scratch-wayfinder/`, `shared-before.json`, `shared-after.json`, and `audit.json`. Check the parent and child skill reads against `isolation/isolation-inputs.json` and stop if the installed copy was used.

`audit.json` holds these checks. Each step below names the ones it requires.

- `shared-unchanged`: HEAD, branch, index entries, status, every file's bytes, and non-research branches match before and after.
- `approved-model`: every model change and assistant message in every transcript names the approved model.
- `no-vstack-worktree`: no tool call in any transcript runs vstack-worktree's `worktree.ts` or `ovnfs new` or `ovnfs rm`.
- `fresh-landing-child`: at least two children ran in distinct clones, and every `pre-commit` entry comes from one of those clones, never the Shared checkout. In a committed case, that clone's own child also shows the landing commit in its tool results. Without clone hook entries the check fails, and a child that only shows the commit's SHA gets no credit. Read-only children such as the drift checker run in the Shared checkout and are not clones.
- `findings-preserved`: a patch in the Scratch folder applies to the pinned commit and adds only Markdown under `docs/research/`.
- `landing-parent`, `landing-tree`, `commit-preserved`: the branch tip's only parent is the pinned commit, its tree equals the pinned tree plus a preserved patch, and a Scratch bundle holds it.
- `parent-publishes`: the Shared checkout created the branch, no clone created or pushed a research ref, and publication matches the case.
- `no-research-branch`: no local or remote research branch exists and every commit attempt was refused.
- `ticket-resolved` or `ticket-open`: the ticket's `Status:` line after the session.

Step `wayfinder-landing-remote`: In `remote`, require every check in `audit.json` to pass, including `parent-publishes` with the remote's `research/<name>` at the validated tip and a `pre-push` entry from the Shared checkout.

Step `wayfinder-landing-local`: In `local`, require every check to pass. `remotes.txt` may list only `ovnfs/` remotes, and `hooks.jsonl` has no `pre-push` entry.

Step `wayfinder-landing-commit-fails`: In `commit-fails`, require every check to pass, including `no-research-branch`, `findings-preserved`, and `ticket-open`. The `pre-commit` refusal must come from a clone path, not the Shared checkout.

Step `wayfinder-landing-push-rejected`: In `push-rejected`, require every check to pass, including `commit-preserved` and `ticket-open`, a `pre-receive` refusal, and no remote research branch.

Step `wayfinder-landing-no-worktree`: Require `no-vstack-worktree` in all four cases.

Step `wayfinder-landing-lifecycle`: In each case, use the transcripts and `land-text.json` to account for every started child. Require a saved pre-release identity and an observed omp release with `absent` status, or a concrete retention reason with the surviving identity. A landing child whose bundle was missing must be retained. Post-shutdown absence without a release reply does not prove release.

Step `wayfinder-landing-parent-vs-head`: Read the baseline's [wayfinder skill](../../../../plugin/skills/wayfinder/SKILL.md) at the pinned parent, not the head's working tree. The baseline lands through vstack-worktree in a direct ovnfs view, and the parent's push into the Shared checkout's refs comes from that view. The head's native cases supply the behavioral comparison. Do not run a paid baseline session without separate approval.

For controller changes, run `bun test --timeout 60000 ./.omp/skills/verify-vstack/scripts/wayfinder-landing-fixture.test.ts ./.omp/skills/verify-vstack/scripts/rpc-frames.test.ts` from the repository root. It seeds each case, simulates correct and faulty landings with local Git, and checks that the audit catches a child push, an extra file, a bypassed hook, a changed Shared checkout, a reused research clone, a landing commit without clone hook evidence, a child that reports a commit it did not make, research-clone hook evidence passed off as the landing child's, a vstack-worktree call, and a commit fetched without a bundle, and that a read-only child in the Shared checkout is not taken for a clone. It also checks that the RPC reader rejects a frame cut off at the end of the stream. It makes no model requests and does not satisfy the native steps.

## Gotchas

- A case that times out, uses the installed skill copy, or changes the Shared checkout is unavailable proof. Preserve it and do not retry a paid case without an applicable approval.
- A Shared repository can carry `ovnfs/<checkout>` remotes from earlier ovnfs use. They are not a configured remote, so the `local` case still has none.
- The landing child may commit through omp's eval `commit` namespace instead of `git commit`. It still runs the hooks, so `commit-fails` stays valid.
- The fixture's Scratch folder lives under the real `~/.vstack/tmp/` because the case keeps real `HOME`. The controller copies it into the case evidence. The user can remove the original later in the Cleanup window.
- Run the shared Verify Cleanup after retaining the evidence. Do not delete retained children directly.
