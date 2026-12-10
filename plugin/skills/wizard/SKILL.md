---
name: wizard
description: Generate an interactive bash wizard that walks a human through steps only they can perform. Use when provisioning infrastructure, setting up credentials or CI secrets, walking an unfamiliar third-party dashboard, or running a one-off migration or cutover. Don't invoke this for steps the agent can perform itself.
---

# Wizard

A **wizard** is a bash script that walks a human, step by step, through a manual procedure that's tedious to do by hand and tedious to re-explain to an AI every time. It opens each URL, says exactly what to click and copy, captures the values, writes them where they belong (`.env`, secrets in the CI service), confirms at every stage, and shows how many stages are left. It might configure third-party services, run a one-off migration, or move the project from one state to another.

The UX is already solved by [template.sh](template.sh): stage-by-stage progress, confirmation gates, cross-platform URL opening (including WSL), hidden secret entry, Bun-only literal env-file upserts, CI secret and variable writes through the CI service's CLI, and a closing summary. **Your job is only to scope the procedure and author its stages.** The library above the `STAGES` marker is identical in every wizard; that consistency is the point: never hand-edit it.

A wizard is ephemeral by default: built for one run, saved to a scratch or `scripts/` path, deleted when the job's done. Commit it only when the user wants a repeatable setup path that should live in the repo.

## The Flow page

Write the Flow question so the title and each label stand alone. Explain what changes for the user, not the mechanism. Use at most 60 words across `title`, `description` and `example`. Keep file names, paths, ADR numbers and skill names out of those fields and the labels. Give one concrete example for a new idea.

Give each option one gain and one cost. Mark exactly one `as_today: true` or explain `brief.no_as_today`. Give the recommendation in one line. Say how hard the choice is to undo. Use a deciding figure only to distinguish the options: one captured Pele flowchart, at most six nodes, with each option letter on an arrow of the same style. Settle what you can check yourself. In `round.now`, say what is settled; leave counts and next actor to the reader. A rewrite asks the same decision.

Use `bigger: true` for a choice that takes real work to reverse. Use `clears` for the open or resolved blocker its answer clears. Write what the blocker waits for and how to clear it. A Result figure about a decision shows what was chosen.


Follow `skill://flow-page`'s "Stage entry/exit line" before the first question or Result. In a Flow, put scope and approval questions through `ask`, following its "Every ask in a Flow", including Flow CLI publication and separate answer recording. Outside a Flow, use plain `ask`. Page interactions grant no approval. The generated script's terminal confirmations remain separate.

In a Flow, publish the ordered procedure and each value's destination as a Document Result. Keep secret names and destinations, never their values, in chat, the Flow, attachments, and evidence. The real bash script remains the executable deliverable. In a Flow, capture its redacted source as a file attachment and publish a `prototype` Result naming an artifact with `runtime: "terminal"`, the actual `bash <absolute-script-path>` launch command, and its source revision. State that an interactive terminal and the named external services are required using `unavailable`. The page does not run the script, collect secrets, or claim the procedure has completed.

In a Flow, publish verification and any human-reported outcome beside the launch instructions. Return the script path without claiming the human executed it.

## Process

### 1. Scope the procedure

Work out every manual step the human must take and every value that gets captured along the way. Read the repo first, don't ask cold:

- For setup: `.env`, `.env.example`, `.env.*`, `README`, `docker-compose*`, framework config, and the CI config (`.github/workflows/*`, `.gitlab-ci.yml`, `bitbucket-pipelines.yml`, and so on; every secret or variable it references is a value the wizard must produce).
- For a migration or transition: the current state, the target state, and the irreversible actions between them.
- For an env-file destination, establish from the repo's runtime commands and configuration that Bun actually loads that file. Decline env-file writes for Node, generic dotenv, shell sourcing, or an unknown reader. This restriction does not apply to CI-secret or manual-only procedures. [ADR 0075](../../../docs/adr/0075-wizard-env-files-use-bun-literal-semantics.md) records the reader trade-off.

Show the ordered stages and the values each produces. Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md) to the scope and order. Use one complete round for the remaining choices, not an approval of discovered steps. Preserve any separate consent for production actions. The user can add, drop, or reorder stages through Other. A timeout is not the user's answer. Re-ask a required gate once, using `again` in a Flow. If it times out again, stop without writing the affected wizard and say why.

**Done when:** every stage is named in order, and for each captured value you know (a) where the human gets it, (b) where it's written (`.env`, a CI service secret or variable, both, or nowhere; some stages are pure actions), and (c) whether it's secret (hidden entry) or public.

### 2. Map each stage's journey

For each stage, write the precise path a human follows: which URL to open, what to do, where the value appears, and which variable it fills. Check current docs for missing commands or dashboard steps. Apply the shared test before using `ask` for an account-specific fact only the user can supply. Never invent a step.

**Done when:** every stage traces to concrete instructions a stranger could follow.

### 3. Author the wizard

Copy `template.sh` to the target path. At the top of the stages section, set `TOTAL_STAGES` to the number of stages you wrote, and set `CI_SERVICE`, `SECRET_CMD`, and `VAR_CMD` from the repo's `ci.md` (`<vstack root>/docs/vstack/ci.md` in Standard mode, `<vstack root>/config/ci.md` in Private mode). Each command is the CLI command of its `set-secret` or `set-variable` row without `<NAME>`. The library appends the name and passes the value on standard input. Leave a command as `()` when its row is an MCP tool, is unsupported, or `ci.md` is missing. Tell the human to add that value by hand in the named CI service, such as Jenkins credentials, and put its URL and instructions in the stage. The wizard lists the value as a hand step in that service's web page. Replace the example stage with one `stage` per step, in dependency order. Use the library helpers: `stage`, `say`, `step`, `open_url`, `ask`, `ask_secret`, `write_env`, `set_secret`, `set_var`, `pause`, and `confirm`.

Hold the bar the template sets: open the URL before asking for its value, use `ask_secret` for anything secret, use `write_env` for Bun env-file values, `set_secret` only the values CI actually needs, and `confirm` before any irreversible action. Each `stage` clears the screen so only the current step is visible: keep a stage to one focused task so nothing the human needs scrolls away. Don't touch the library above the marker.

Env-file reads and writes require Bun on the human's PATH. State that requirement in the launch instructions. The library uses Bun's real dotenv reader for defaults and checks each literal representation before touching the destination. It refuses multiline values and single-line values that Bun cannot represent literally, without logging their contents. Do not change, truncate, or evaluate a rejected value. Use an agreed manual destination instead. For a procedure with no env-file destination, set `ENV_FILE=""` in the stages section to disable env-file defaults; Bun is not required.

### 4. Verify and hand off

- `bash -n <script>`; run `shellcheck` if available.
- `chmod +x <script>`.
- Don't run it end-to-end yourself: it opens browsers and blocks on human input. Trace it statically instead: every value from step 1 is captured and lands where step 1 said, and every `set_secret` name exactly matches a secret reference in the CI config.
- For env-file procedures, verify with synthetic values through the project's actual Bun consumer and through an Enter-keeps-current rerun. Include dollar signs, quote delimiters, backslashes, and whitespace. Check that rejected values leave both absent and existing destinations unchanged. Bash sourcing is not a dotenv compatibility check. Never use real credentials in verification or print their values on failure.
- In a Flow, publish the launch instructions on the Flow page as above. In either delivery mode, tell the user how to run the script. If it's a repeatable setup path, commit it only when the user requested that durable deliverable, and link it from the README.
