# vstack

A personal omp plugin built on Matt Pocock's skills, with selected additions from pstack, good-css, Emil Kowalski's UI guidance, Vercel Labs' UI SDK, and Cloudflare's platform skills.

`/skill:grill-with-docs` traces the systems each change touches and sketches two shapes at the level of owners, modules, and contracts. For a large or contested design, it starts `compare-attempts` automatically and brings the synthesis to the design question. If only one shape is viable, the second sketch shows why and is not offered as a choice.

After you explicitly agree, `grill-with-docs` records the direction and trade-offs in an Architecture brief on the Flow, then continues into `/skill:to-spec` in the same turn under [ADR 0067](docs/adr/0067-grill-with-docs-continues-into-to-spec.md). An unanswered question or automatic pick is not consent. The chain stops at the spec. Implementing agents retain signatures and coding details within the agreed guarantees.

## Install

You need omp, Bun, git, and working HTTPS credentials for github.com. This repo is private.

1. Clone the repo: `git clone https://github.com/daandden/vstack.git`.
2. In the clone, run `bun install --frozen-lockfile`.
3. Link the plugin: `omp plugin link <clone>/plugin`.
4. Start a new omp session.
5. Run `/skill:setup-vstack` to configure the machine and project.

The Flow reader ships prebuilt under `plugin/skills/flow-page/reader/`. Installation needs no reader build.

The package also ships the `vstack-flow` Tern window plugin at `plugin/tern/vstack-flow`. To link it, run `tern plugin link <clone>/plugin/tern/vstack-flow`. A Cmd-click on a local Flow link opens its page beside the opener pane or navigates the tab's open page of that Flow. Cmd+Option-click and other web links keep Tern's own behavior. The link points into vstack, so updates need no separate plugin copy.

Each Tern tab's existing Flow page follows its most recently focused omp session, switching to that session's bound Stage or newly asked question. Focusing the page or a non-omp pane keeps the selection. Following never opens a page or moves another tab's page. The plugin needs `bun` and `tern` on the login shell's PATH. Multiple conversations inside one ACP pane do not follow.

After vstack ships this plugin, remove the old `vstack-flow/` directory, README row, AGENTS.md section, and Verify recipe from `daandden/tern-plugins` in a separate change.

Setup handles existing Matt configurations through Migration. See the [setup guide](plugin/skills/setup-vstack/SKILL.md) for configuration, CI, and optional capabilities.

To update, run `git pull` and `bun install --frozen-lockfile` in the clone, then start a new omp session.

After the update, the running Local Flow host replaces itself. It keeps serving the last good version until the updated version starts, and Flow links stay the same. An incomplete or failing update leaves the last good version serving. An open Flow page says that a new version is ready. It loads the new version when you move to another entry or reload.

A host started by a vstack version from before this behavior cannot replace itself. If it reports an incompatible reader after the update, stop it with `bun plugin/skills/flow-page/scripts/flow-page.ts host stop`. The next Flow command starts the updated host on the same links.

## Use

Start a change with `/skill:grill-with-docs` if you want to agree a design and continue into a spec in the same turn. Use `/skill:grill-me` for an interview that stops at the summary. With `/skill:grill-me`, use your next prompt to confirm the summary or push back, then start the next skill yourself.

Choose how to proceed:

- One session: `/skill:implement`.
- Multiple sessions: start `/skill:to-spec` if you don't already have a spec, then run `/skill:to-tickets` and `/skill:implement-spec`.

The [Flow page](plugin/skills/flow-page/SKILL.md) shows one task across all its sessions. Every view starts with the goal and one line that says what you must do, or that nothing waits on you. An open question comes next, with its full explanation, its pictures, and the pros and cons of each option. Read there and answer in omp's picker. With the omp-tools Ask card, the page follows the question on screen in the picker. With any other picker, it stays on the question you opened and shows how many the round has. Earlier answers are rows that open in place. Press `m` for the Stages, `g` for the contents, and `n` for the next open question. The [reader guide](plugin/skills/flow-page/references/reading.md) covers the rest.

The page needs the Local Flow host. Tasks from older versions open in the same design, without the facts that nobody recorded. While a bound main-agent question picker is open in the interactive TUI, the extension shows a Flow panel above the composer with the clickable live link. If the host is unavailable, the panel shows the error and the picker still opens. Completion summaries do not repeat the link.

In Tern, type `/skill:vstack-clean [age]` to clean up beside omp. A window opens as a split and shows the progress of two scans. When the checkout scan ends, omp checkouts that are proven safe are deleted without a tick, and the window lists them. At most 5 agents then look at the checkouts with leftover work. Each one says remove or keep and why. A checkout to remove starts ticked, and one that no agent finished cannot be ticked. A task copy that lost its Git data in an interrupted deletion is compared with the repo that its agent finds. The confirm step names the files in it that nobody compared. The window also says why every other checkout stays. Expired Scratch and Flows are listed unticked as soon as their own scan ends. It stays open when you work elsewhere, and the tab dot turns yellow when it waits for you. Tick rows, press `d`, and confirm once. Each row is checked again right before it goes, and the window shows its result. Press `q` to finish.

In Tern, run `/vstack-clean [age]` to open the Scratch cleanup popup over your pane. It lists expired Scratch entries, all unticked; Delete asks once more before anything goes. The default age is `15d`. Deletion handles read-only snapshot directories without following symlinks. A Flow is offered once it has been closed, or settled with every Stage finished and no work left open, for 15 days. A Flow with work in progress stays protected while its project repository exists. No command can close an open Flow whose repository was deleted or moved, so the popup lists that Flow as `project repository not found` once it has been idle longer than the age, at least 15 days. Outside Tern, or without the `vstack-clean` Tern plugin that `/skill:setup-vstack` links, the Command deletes nothing. The popup runs cleanup through the login shell, so `bun` must be on the login shell's PATH; a version manager activated only in `.zshrc` does not count. See the [Scratch guide](plugin/skills/vstack-tmp/SKILL.md).

Use `/skill:web-fullstack <task>` for frontend library choice or requested Vue and Nuxt setup and deployment, including fullstack Nuxt on Cloudflare Workers with Static Assets. It checks the target app and keeps suitable installed solutions. Advice is read-only. Frontend-only Vue with Vite stays supported. Fullstack uses Nuxt server routes and NuxtHub D1, with KV or R2 only when needed. Apps needing sign-in use Better Auth through `@nuxtjs/better-auth`; other apps get no auth library. Bun applies only without an existing or requested manager. Setup proves local D1 in Nuxt dev and built `wrangler dev`, including the requested sign-in flow, then writes a deploy checklist. It makes no Cloudflare account request. Deploys run only on explicit request, from your machine to one production Worker, with account and per-step confirmation. Auth apps require the live origin as Worker runtime `NUXT_PUBLIC_SITE_URL`, followed by a read-only live auth check. Secret values go directly into your private Wrangler terminal prompt, never chat or the Flow. Cloudflare is the only curated host. The [curated choices](plugin/skills/web-fullstack/references/choices.md), [auth recipe](plugin/skills/web-fullstack/references/auth.md), and [Cloudflare deploy procedure](plugin/skills/web-fullstack/references/cloudflare-deploy.md) describe the scope.

When native or installed controls are not enough, web-fullstack recommends UI SDK for keyboard, focus, and ARIA behavior. The [UnoCSS recipe](plugin/skills/web-fullstack/references/unocss-controls.md) styles those controls with the app's tokens and keeps its local icon artwork.

Sixteen [Cloudflare platform skills](docs/maintainer.md#cloudflare-upstream) are visible Utility skills. They load by description in any session or by name, for example `/skill:cloudflare`, `/skill:wrangler`, or `/skill:durable-objects`. `web-fullstack` still owns the curated Nuxt setup and confirmed deploy procedure.

The nine Emil-derived skills are visible Utility skills. They load by description in any session or by name, without Addon judge selection. Their guidance takes precedence over good-css for CSS and animation under [ADR 0074-emil-derived-skills-are-visible-utility-skills-and-hold-over-good-css](docs/adr/0074-emil-derived-skills-are-visible-utility-skills-and-hold-over-good-css.md). [Choreograph](plugin/skills/choreograph/SKILL.md) coordinates several moving elements. [Gestures](plugin/skills/gestures/SKILL.md) covers direct manipulation and suggests Base UI Drawer or Vaul only when the project already depends on one.

Use the [ui-sdk Utility skill](plugin/skills/ui-sdk/SKILL.md) when a project has `@ui-sdk/*` installed or the task names UI SDK. You can also start it with `/skill:ui-sdk`. It covers composing UI SDK controls, building missing components from core behaviors, and making each interface usable by agents. It uses the installed package docs for API details and leaves general test and proof decisions to the running workflow.

For an ordinary UI SDK bug, the skill can offer to file a report. It posts only after you approve the exact text and destination.

Use the [doop Utility skill](plugin/skills/doop/SKILL.md) for new design work in your local Doop instance. Start it with `/skill:doop` or name Doop in your request. omp targets named canvases, pages, and frames through your existing Doop MCP server and reads each changed frame back. Doop Cloud and the built-in Doop Agent are not part of this workflow. Before you agree to a design, the skill freezes it: a self-contained HTML file per frame state in Standard mode, or lossless PNGs in Private mode. After you agree, it stores those exact bytes by SHA-256 outside Doop. The spec records the locator, the digests, the frame states, and the required behaviors and tokens. Implementation and verification check the digests and need neither Doop nor its credentials. The skill also checks and updates the local Doop service; setup-vstack runs that check as an optional machine check.

If an old spec records a `.fig` Design baseline, leave the spec unchanged. `doop` does not read `.fig` files. Before you build or verify against that spec again, use `doop` to create a new Design baseline and approve it.

Use [emil-design-eng](plugin/skills/emil-design-eng/SKILL.md) to build or polish one interaction. [Apple-design](plugin/skills/apple-design/SKILL.md) and [mobile-native](plugin/skills/mobile-native/SKILL.md) cover web interactions, not Expo or Swift. [Break-ui](plugin/skills/break-ui/SKILL.md) tests realistic adverse content. [Fix-layout-shift](plugin/skills/fix-layout-shift/SKILL.md) measures jumps during load and after input, fixes their causes, and compares the results. [UI-research](plugin/skills/ui-research/SKILL.md) compares how existing products solve an interface problem and recommends one design.

For existing motion, describe the problem or name a guide, such as `/skill:improve-animations interrupt`. The [review, audit, and find guides](plugin/skills/improve-animations/SKILL.md) leave source unchanged. The remove, interrupt, and performance guides change only authorized behavior. Removal preserves visibility, callbacks, unmount, and focus. Removing a dependency needs separate approval. Bug diagnosis uses the performance guide for stutter. Code review and delegated Standards reviewers use the review guide. Motion defects can block approval when a rule and evidence support the finding. A blanket property preference alone cannot block a browser-supported exception. See the [maintainer guide](docs/maintainer.md#ui-upstream) for the inventory.

[Interrogate](plugin/skills/interrogate/SKILL.md) runs adversaries in isolated clones on the Session model and keeps only failures the coordinator independently reproduces. It reports findings without fixes and does not replace code-review or the final Verifier.

Use [`/skill:in-your-own-words`](plugin/skills/in-your-own-words/SKILL.md) to clarify a request without starting the task. It restates your intent, teaches expert terms with checked sources, and uses those terms to rewrite your description without widening its scope. The rewrite stays separate from the restatement.

## Subagent models

vstack's agents set no model. Each subagent runs on the model of the session that starts it, the Session model, unless `task.agentModelOverrides` in your omp settings has a key for its agent name. An agent with a key passes that model on to the subagents it starts that have no key of their own. `/skill:setup-vstack` prints every `vstack-` key as a note in its check 3.

| Agent | Work |
| --- | --- |
| `vstack-explorer` | Routine fact-finding: grilling facts, how and explain, forensics parsing, implement-spec exploration notes, maintain-app-verification feature reads, and improve-codebase-architecture and improve-animations audits. It also runs Design It Twice designs, compare-attempts' cross-judge, skill-creator's blind-comparison analysis, figure eval judges, the draft checks of to-spec, to-tickets, and wayfinder, tune-llm-flow hypothesis analysis, and interrogate replays. |
| `vstack-reviewer` | Each code-review axis: Standards, Spec, and Blast radius. code-review starts one fresh reviewer per axis, and starts two or more in one batch. On a PR, the Blast radius reviewer instead runs first and alone in its own Isolated clone, which it may prepare at the PR head to run its proof. The remaining axes start after it. |
| `vstack-worker` | Writing in its own tree: implementation, review fixes, Hand edit drafts, compare-attempts and hillclimb runs, research, wayfinder research, forensics live runs, figure eval drawings, and interrogate adversaries. |
| `vstack-verifier` | Final proof of a committed head through the project's Verify skill. |
| `vstack-merger` | Landing implement-spec patches on the integration branch. |
| `vstack-scout` | clean-wt, vstack-clean, and clean-adr investigations. |
| `vstack-comment-critic` | prune-comments. |

One key still sets one model for every kind of work its agent does. A `vstack-explorer` key moves routine fact-finding together with designs, judging, and draft checks. That key also sets the model of each `vstack-explorer` that a `vstack-worker`, `vstack-verifier`, or `vstack-comment-critic` starts, because a subagent's own key wins over the model its parent passes on. A `vstack-worker` key moves implementation together with research and adversaries. The figure eval procedure sets a session-only `vstack-explorer` key for its judges, which also moves that session's fact-finding.

### Give code review its own model

Before `vstack-reviewer`, code-review's reviewers ran as `vstack-explorer`, so one `vstack-explorer` key set both models. Now, when only `vstack-explorer` has a key, code review runs on the Session model of the session that runs code-review. vstack never changes your settings.

To keep your current review model and move exploration to `@smol`:

1. Read your keys with `omp config get task.agentModelOverrides`. `omp config set` replaces the whole map, so keep every key you see in the commands below.
2. Copy the `vstack-explorer` value to `vstack-reviewer`. For a `vstack-explorer` value of `@task`, run `omp config set task.agentModelOverrides '{"vstack-explorer":"@task","vstack-reviewer":"@task"}'`.
3. Change `vstack-explorer` to `@smol` with `omp config set task.agentModelOverrides '{"vstack-explorer":"@smol","vstack-reviewer":"@task"}'`.
4. Start a new omp session and run `/skill:setup-vstack`. Its check 3 note names `vstack-explorer (@smol)` and `vstack-reviewer (@task)`.

To return code review to the Session model, remove the `vstack-reviewer` key.

## Documentation

- [Maintainer guide](docs/maintainer.md): layout, checks, Upstreams, Updates, and versioning.
- [Glossary](GLOSSARY.md): skill kinds and project terminology.
- [Architecture decisions](docs/adr/).
- [LLM-flow improvement](plugin/skills/tune-llm-flow/SKILL.md).
- [Changelog](CHANGELOG.md).
