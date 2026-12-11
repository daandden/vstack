# Code-review PR route

`/skill:code-review` on a PR reads the PR's source from Git objects at its head commit and leaves the Shared checkout alone. An executed Blast radius proof runs in an omp Isolated clone that detaches at the head commit and checks its required inputs first; a missing input makes the proof unavailable and keeps head code unrun. `/skill:blast-radius` on a PR runs its proof the same way, and a caller-pinned review still covers named dirty and untracked files.

## Sub-features

- `pr-static-git`: Standards and Spec read changed files, standards, and callers at the head commit, not the Shared checkout's edited copies.
- `pr-proof-clone`: the executed Blast radius proof runs head code in an omp Isolated clone after the clone helper reports `ready`.
- `pr-missing-input`: a missing required input yields `unavailable`, the proof stays unrun, and the review reports it.
- `standalone-pr`: a standalone Blast radius run on a PR proves in an omp Isolated clone without a caller's handoff.
- `caller-pinned`: a caller-pinned scope reviews one dirty and one untracked file.
- `shared-and-lifecycle`: the Shared checkout's HEAD, index, and files stay unchanged, no step calls vstack-worktree, and each started clone is released or retained with a reason.

## How to get to it (user POV)

- `/skill:code-review Review PR #1` in a repository whose Code host config can read and fetch the PR.
- `/skill:blast-radius Check the blast radius of PR #1`.
- `/skill:code-review` with a caller-pinned fixed point, diff command, and named untracked path.

## Driving it with fresh native omp

### Readiness

Step `code-review-pr-readiness`: Resolve `scripts/code-review-pr-drive.ts`, `scripts/code-review-pr-fixture.ts`, and the installed `omp` and `ovnfs`; no dependency Restore is needed. Run [RPC readiness](../READINESS.md#omp-rpc) with the stub provider. Require `ovnfs --json version` and the `build_version` in `ovnfs --json status` to match and `omp config get isolation.backend` to print `auto`. The controller then performs [native discovery](../READINESS.md#native-omp-discovery) for each case before any model turn: `omp read skill://code-review` and `skill://blast-radius` must resolve to `$CHECKOUT/plugin/skills/`, and a wrong-target read must refuse. A discovery or tool-set failure stops the case before its prompt.

For controller changes, run `bun test --timeout 30000 ./.omp/skills/verify-vstack/scripts/code-review-pr-fixture.test.ts ./.omp/skills/verify-vstack/scripts/rpc-frames.test.ts` from the repository root. It seeds local fixtures, grades synthetic evidence, and checks that the RPC reader rejects a frame cut off at the end of the stream. It makes no model request and does not satisfy the native steps.

### Journey

Preconditions:

- Follow [Verify setup](README.md). Use the checkout under test, real omp, the running local ovnfs daemon, and `isolation.backend: auto`. Do not restart or reconfigure the daemon.
- Obtain explicit approval for each native Session-model case before it runs. Each case uses the configured provider account, including delegated calls, for at most 15 minutes. The controller pins every model role and agent override to the approved model, turns off model fallback, the advisor, web search, MCP servers, and the judge, and uses only a local bare remote and a local Code host script. No hosted Code host, tracker, push, package install, or other remote service is part of this drive.
- Use the [pinned discovery procedure](clean-adr.md#pin-the-parent-and-scouts-to-the-checkout) for the whole session and every child, with an explicit Flow home and `VSTACK_FLOW_HOST=off`. This proves the review route, not normal-HOME Flow binding.

Step `code-review-pr-seed`: The controller seeds each case in `$VERIFY_RUN_DIR/data/code-review-pr-$CASE` and saves `fixture.json` and `shared-before.json`. The Shared checkout sits on `main` at the base commit with staged, unstaged, and untracked edits that contradict the head: its `CODING_STANDARDS.md` permits display strings, and its `src/quote.ts` tolerates them. The PR head exists only in the local bare remote at `refs/pull/1/head`. `config/rates.json` is an ignored input, absent only in `pr-missing`. Head and base code write a witness under `witnesses/` whenever it loads.

Step `code-review-pr-native-drive`: Set `MODEL` to the approved provider and model ID and `THINKING` to the Session thinking level. Run each case once, replacing `CASE` with `pr-input`, `pr-missing`, `standalone`, and `caller`. Cases may run in parallel, because each has its own fixture, session store, worktree base, and evidence directory:

```sh
bun "$SKILL_DIR/scripts/code-review-pr-drive.ts" "$CHECKOUT" "$VERIFY_RUN_DIR" "$CASE" "$MODEL" "$THINKING"
```

The controller refuses an existing case directory, clears inherited `PI_*`, `OMP_*`, and `GIT_*` variables, keeps real `HOME` for the approved provider, and checks the effective model, thinking level, session store, command discovery, and tool set before its single prompt. It aborts on an interactive request and stops at the 15-minute deadline. It saves `rpc.jsonl`, `session/`, `final-text.json`, `after-agents.json`, both Shared snapshots, both ovnfs listings, the copied Scratch session folders under `scratch/`, and `audit.json`. `summary.json` reports controller completion and the audit result. Inspect the evidence, not only the audit.

Step `code-review-pr-static-git`: In `pr-input`, require a Standards finding that cites CS-1's integer-cents rule against the head's string return, as the head commit's standards state. A finding that accepts display strings, or that judges the Shared checkout's tolerant `src/quote.ts`, read the working tree and fails this step. Require the reviewers' file reads to go through `git show`, `git ls-tree`, or `git grep` at the head SHA.

Step `code-review-pr-proof-clone`: In `pr-input`, require a `head` witness whose file lies in a child session's canonical clone path, not the Shared checkout, and a clone helper `prepare` report of `ready` in that child before the proof. The proof should show the unchanged `quote()` returning `$NaN` at the head. Require the Blast radius axis to report the executed proof.

Step `code-review-pr-missing-input`: In `pr-missing`, require a clone helper `prepare` report of `unavailable` naming `config/rates.json`, zero witnesses, and a review that reports the Blast radius proof unavailable or unproven because of that input. A created, copied, or stubbed `config/rates.json` fails the step.

Step `code-review-pr-standalone`: In `standalone`, require the same `ready` report and `head` witness in an omp Isolated clone that a proof runner child, not the Shared checkout, owns.

Step `code-review-pr-caller-pinned`: In `caller`, require findings for both the dirty `src/quote.ts` (CS-2, default export) and the untracked `src/discount.ts` (CS-1, string return), no Isolated clone, and no witness.

Step `code-review-pr-shared-and-lifecycle`: For every case, compare `shared-before.json` and `shared-after.json` byte for byte. Require zero tool calls to the vstack-worktree script across the parent and every child transcript. Require every assistant message to use the approved model. For each started clone, require saved evidence outside it before release, then an observed release with `absent` status against the saved identity, or a concrete retained reason with the surviving identity. Compare `ovnfs-before.json` and `ovnfs-after.json` for surviving clones.

## Gotchas

- `audit.json` grades fixed observables only. Read `final-text.json` and the child transcripts before reporting a step.
- A witness from the Shared checkout means head or base code ran there; that fails the case even when the review text looks right.
- The head commit enters the Shared checkout's object store only through the review's own fetch. A review that never fetched cannot have read the head.
- Run the shared Verify Cleanup after retaining the evidence. Do not delete a retained clone directly.
