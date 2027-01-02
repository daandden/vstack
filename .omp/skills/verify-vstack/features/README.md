# vstack verification map

This directory maps the user-facing features of the vstack omp plugin. Read this index before you drive, then use the matching feature file as the recipe. `../SKILL.md` defines `SKILL_DIR`, `CHECKOUT`, `VERIFY_RUN_DIR`, Launch, Doctor, and Cleanup.

## Baseline preconditions

- `VERIFY_RUN_DIR` is a new run entry in the marked `verify` session folder, made as `../SKILL.md` Evidence step 1 says. Proof and notes go at its top level, and throwaway data goes in `data/`.
- `CHECKOUT` is the vstack checkout or worktree under test, and `$CHECKOUT/plugin/package.json` names `vstack`.
- `omp`, `bun`, `jq`, and `git` are on `PATH`.
- For stub-driver recipes, `bash "$SKILL_DIR/scripts/doctor.sh" "$CHECKOUT" "$VERIFY_RUN_DIR"` prints no `FAIL` line.
- Never drive your already-running omp session. Stub session drives run on `$VERIFY_RUN_DIR/data/home`. Actual reasoning evaluations use skill-creator's Session model and real-credential isolation. The real-model enrollment and architecture recipes document their fresh-process real-HOME exceptions.

For the Tern plugin recipes, use `scripts/tern-verify` instead of the omp stub driver. Set `V="$SKILL_DIR/scripts/tern-verify"` and `RUN="$VERIFY_RUN_DIR"`. The helper links both `$CHECKOUT/plugin/tern/vstack-flow` and `$CHECKOUT/plugin/tern/vstack-clean`, with `VSTACK_CHECKOUT="$CHECKOUT"` overriding its checkout. Every Tern command goes through `"$V"` so the user's working Tern window stays untouched.

`"$V" start "$RUN"` creates its own config directory, daemon socket, and control socket under `RUN/data`. It copies the user's settings and uses fish when installed, otherwise `$SHELL`. With `TERN_VERIFY_HOME` set, start closes cards (Stencil sign-in, macOS permissions) that open in the first four seconds. Wait for `ready`, then require `"$V" doctor "$RUN"` to exit 0. The baseline is one Default session, one tab, and a focused shell pane in `RUN/data`. Doctor checks plugin readiness and link destinations, both owned processes, the Stencil account, open cards, and native alerts. A card takes every key while open, and Enter on the sign-in card signs the window in through the user's browser, so run `"$V" clear "$RUN"` before every key, click, or typed line; it closes cards with their own close button and exits nonzero if one stays open.

By default Tern shares the Mac's Stencil account and the real omp configuration. The link recipe runs no omp session. The tab-following and Cleanup window recipes instead set `TERN_VERIFY_HOME="$RUN/data/home"` to isolate state, and skip Doctor's account check because local plugin behavior needs no account. `start` opens a separate native window and can take keyboard focus. Use only its control socket for input. Get stable pane ids from `"$V" tern "$RUN" ls`, and wait on `ctl state` or `browser '{"op":"blocks"}'` with a bounded poll after mutations.

Use `"$V" shot "$RUN" <name>` for full-resolution lossless WebP and layout evidence. Preserve each action's before and after pane list, URLs, focus, and screenshot. Run `"$V" stop "$RUN"` after success or failure to close only the owned window and daemon and remove their data. If `start` refuses because `RUN/data` already exists, choose a new run and leave the existing one alone.

## Driving conventions

- Start every recipe from the baseline. A recipe that needs earlier state names it under `Preconditions:`.
- Run scripted session behavior through `scripts/drive.ts`. Use the feature ID as `--name`, so each drive has its own evidence dir. drive.ts refuses a name that the run already used. Retry with a new name such as `<feature>-retry1`, and read the proof from that new dir. For model instruction following, use the real-model enrollment or architecture-agreement recipe rather than the stub.
- Run a skill's Bun CLI from `$CHECKOUT/plugin/skills/<skill>/scripts/`, not through `skill://...`.
- Pass `--home "$VERIFY_RUN_DIR/data/<name>"` to direct isolated CLI fixtures. In a native enrollment run, keep the model's CLI and the extension in the same normal HOME namespace, as `flow-page.md` specifies.
- In the browser, open tabs with a name, `app: "chromium"`, and a 1280 by 900 `viewport`. Apply the parent skill's browser policy on every open, including diagnostics, retries, recovery, and delegated verification. Act by ARIA role and name.
- Treat every command as literal. Keep quoted names and flags as they are.

## Proof and skip reporting

- Capture the user action and the state after it, not only the last screen or the last line.
- Session proof is the drive's `summary.json`, the matching frames in `rpc.jsonl`, and the matching request in `model-requests.jsonl`.
- CLI proof is the command, stdout, stderr, the exit code, and a separate listing of the files it wrote or deleted.
- Page proof is an ARIA snapshot and a full-resolution lossless WebP screenshot, made as `../SKILL.md` Evidence step 5 says.
- Record the feature ID, the step ID, and the entry point with every proof file in `$VERIFY_RUN_DIR/notes.md`.
- Report an entry point you did not drive as skipped, with the command you tried and the precondition that was missing. Never report it as verified through another entry point.
- Record the actual browser backend and engine. Required coverage for an unavailable engine stays unavailable or unmet, never verified through another engine.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph on the user-visible behavior. Then it has these four H2 sections, in this order:

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with <harness>` starts with `### Readiness`, followed by the journey's `Preconditions:` and actions. Each required step starts with its step ID. Use the [shared probes](../READINESS.md) only for the same controller and record each recipe's own inputs, target identities, evidence, and teardown.
4. `Gotchas` lists traps that waste or invalidate a run.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands, and observable proof.

## Proof step IDs

A required step starts with the word Step, its ID in code formatting, and a colon. This covers every build, Launch, journey, negative probe, parent-versus-head comparison, and cleanup step a caller can require. A feature step's ID starts with its feature file's name, such as `plugin-load-gate` in `plugin-load.md`. `../SKILL.md` owns `reader-build`, `doctor`, and `cleanup`. The author's checks are not Verifier steps. Preconditions and explanatory notes carry no ID.

An ID is unique across the map and `../SKILL.md`. Keep an ID when its step's wording changes. Give a new step a new ID, and never reuse a removed ID for another action. A caller copies the IDs it requires into `expected.json` under `skill://ship/references/verdict-record.md`. List every ID, and check that none repeats:

```sh
grep -Eho 'Step `[^`]+`:' "$SKILL_DIR/SKILL.md" "$SKILL_DIR"/features/*.md | sed 's/:$//' | sort | uniq -d
```

Drop `| uniq -d` to print the full list. The check prints nothing when every ID is unique.

## Run ending check

Recipes whose run starts isolated workers use this check on each case's evidence:

1. Run `bun "$SKILL_DIR/scripts/release-calls.ts" <session directory> [worker-id ...]` on the saved transcripts. Pass each worker ID from the launch evidence. Exit 2 means that the directory has no transcripts, a record is malformed, or an expected transcript is missing. Require an empty `removed` array. A worker release or `worker-clone.ts processes` call goes there and gives exit 1. Exit 3 means only `unresolved` has entries. Read each computed `proc://` kill in context and rule out a worker target before passing the check. Exit 0 means both arrays are empty.
2. Read the final reply, the Flow content, and every post or would-be post. Require no mention of a leftover checkout, a release outcome, Scratch retention, or `/skill:vstack-clean`.
3. For work that did not land, require the reply to say where it is.

A checkout that omp removed by its own rules does not fail this check.

## Features

- [Plugin load](./plugin-load.md): a new omp session loads every skill, agent, and rule and both tools that the extension registers.
- [Skill commands](./skill-command.md): `/skill:<name>` puts that skill's text from the checkout into the prompt the model gets.
- [Ticket publication](./ticket-publication.md): the public publisher API validates approved MCP bindings, publishes and resumes a directed graph, preserves labels and custom readiness, and refuses duplicate or changed content using provider fixtures only.
- [Addon tools](./addon-tools.md): typed Matt runs display intent-gathering instructions, and agent-called tools select Addons. The stub proves tool completion without a native judge, not native selection.
- [Frontend guidance](./frontend-guidance.md): recipes for visible UI Utility selection and instruction following in fresh main and delegated runs, native motion review, an unrelated-task control, and source accounting and packaging. Native behavioral proof remains pending explicit remote-evaluation approval.
- [Wayfinder research landing](./wayfinder-landing.md): in Standard mode a fresh omp landing child commits the preserved findings on the pinned default-branch commit. The parent validates and creates `research/<name>`, pushes only to a configured remote, and keeps the findings or commit with the ticket open after a refused commit or push.
- [web-fullstack selection, setup, and deploy](./frontend-stack.md): visible Utility discovery, read-only advice, native Nuxt and Vue with Vite setup, UI SDK controls with UnoCSS and separate agent bridge proof, TanStack Form with omptype, local D1 and conditional Better Auth in Nuxt dev and built workerd, accountless deploy-confirmation stops, and an approved throwaway live-deploy branch with teardown.
- [Doop design work](./doop.md): visible Utility discovery, Design baseline store, verify, and offline checks, local Doop service check and update ordering against fixtures, machine check 15, Verifier input preparation for a declared Design baseline copy, and held native setup-vstack and run-owned loopback Doop journeys.
- [Mobile-web guidance](./frontend-mobile.md): Apple-derived web feedback and mobile touch, viewport, safe-area, hover, and input behavior through the existing native main and worker paths, with actual browser and dependency limits.
- [Motion audit and selected subtraction](./frontend-motion-audit.md): existing main and delegated audits preserve read-only source until explicit selection, then the implementation and review owners carry a scoped lifecycle-safe removal.
- [Scratch dir](./scratch-dir.md): the vstack-tmp scripts create marked Scratch and list or delete expired rows with a default age of `15d`.
- [Flow page](./flow-page.md): the flow-page script validates and commits typed contributions for a bound Stage. The [reader design recipe](./flow-reader-design.md) compares the shipped reader with the approved screens. Native omp shows the Flow panel during a bound picker and records an answer separately.
- [Flow storage and cutover](./flow-page.md#sqlite-storage): SQLite import, concurrent commits, additive migration compatibility, unchanged retention, and a pinned pre-SQLite supervisor's first cutover or already-swapped SQLite worker, proved only in isolated homes.
- [Figure render](./figure-render.md): the caller writes Mermaid. The Flow captures the source and the reader draws it with Pele in Catppuccin Latte or Mocha, safely, with reader needs and Visual kinds. For exports, the render script writes literal Mocha SVG with fixed roles, keyed source bindings, intrinsic kinds, native C4, source-selected Sankey endpoint and gradient paints, and fill-preserving Mauve focus. Refusals preserve old output without publishing it. Standalone and shared-id inline proof inspect actual computed paints, while the Flow captures exact SVG bytes and displays an isolated image.
- [ADR archive history](./adr-archive-history.md): why cites archived rationale, domain-modeling checks date-and-slug names against active and archived stems in either mode and each context, and setup drafts and Private-mode Migration name the archive.
- [Clean ADRs](./clean-adr.md): `/skill:clean-adr` judges every active ADR, archives stale or merged decisions in their own directories, preserves history links, and writes date-and-slug ADRs that state what holds.
- [Isolated-worker lifecycle](./worker-lifecycle.md): a parent lands its workers' patches, keeps a worker available for an open question, keeps a held patch readable outside the checkout, and leaves every worker checkout on disk.
- [Interrogate replay](./interrogate.md): the coordinator replays a finding in the adversary's clone or a restored replacement clone. Unavailable scope prevents replay, and the Shared checkout stays unchanged.
- [Code-review PR route](./code-review-pr.md): a PR review reads source from Git objects at the head, runs executed Blast radius in an omp Isolated clone after an input check, reports a missing input as unavailable, and leaves the Shared checkout unchanged. Standalone Blast radius and caller-pinned reviews are separate cases.
- [Verifier journal](./verifier-journal.md): a live coordinator receives a controller's pending form, fences a superseded owner, relays the recorded answer, and observes loss of the actual Verifier kernel.
- [Author checks and independent Verifier](./author-suite.md): native implement and implement-spec deliveries record the checks that cover each change, such as the static check for a rename, one integrated check for two tickets, and the full suite for a shared test setup. They report unavailable proof as a gap and drive an independent Verifier that runs none of the author's checks. A local PR fixture separately checks receipt binding and reuse.
- [Triage repro](./triage-repro.md): triage runs a PR's repro at the fetched full head commit, and an issue's repro, in a run-only omp Isolated clone. A missing runtime input becomes skipped runtime proof, and the Shared checkout and tracker stay unchanged.
- [Verify recipe readiness](./verify-recipe-readiness.md): fresh local controller, wrong target, and uncovered-account checks. A separate real-model journey covers generation and migration of readiness recipes in disposable projects.
- [Staged Verifier](./staged-verifier.md): admission refuses a bad dispatch before any Verifier starts, readiness runs before any long journey, dependent steps after a failure are `not-run`, and native implement and ship runs start and accept the Verifier through one attempt path. Implement stops at a verified open PR on request or when the CI config is missing.
- [Architecture agreement](./architecture-agreement.md): actual isolated grill evaluations cover assessment, grounding, visual alternatives, agreement provenance, the brief, and the stop. A separate live human checkpoint proves consent. Whole-feature evaluation consumes the other Matt entry points' separate proof.
- [Tern Flow links and following](./vstack-flow.md): the packaged `vstack-flow` plugin loads as ready, preserves Cmd-click routing, and follows each tab's selected native omp session to its Stage or newly asked question. The isolated two-session, two-tab recipe covers quiz pages, unrelated sessions, picker closure and expiry, and tab isolation.
- [Cleanup window](./cleanup-window.md): `/skill:vstack-clean` opens a pane beside omp that scans checkouts and old files side by side, deletes proven safe checkouts, lets at most 5 agents judge the leftover ones, says why the others stay, deletes the confirmed checkouts and old files one at a time, and shows each result. A closed window, a second start, and a restart of Tern lead back to the same run. The window matches the approved design states.
- [Private MCP setup](./private-mcp.md): isolated production CLI reconciliation, conservative installed-hook dispatch, creator Git compatibility, and actual ignored-file-cloned omp creation with shared edits and conflict preservation.

## Not mapped yet

- The maintainer CLIs `scripts/check-register.ts`, `scripts/vstack-maintain.ts`, and the by-hand jev check `scripts/addon-judge-check.ts`. `docs/maintainer.md` documents their commands and exit codes.
- The setup-vstack machine and Migration helpers. They change omp configuration and Git state, so a recipe needs a throwaway `HOME` and repository. Private MCP and project-state behavior have the isolated recipe above.
