# Verify recipe readiness

A Verify skill checks each recipe's controller, target, and disposable data before the journey. Setup writes the checks. Maintenance adds missing checks and corrects stale ones without removing the user journey.

## Sub-features

- `readiness-transport` catches a wrong RPC mode and a wrong checkout without starting a journey.
- `readiness-account` refuses an uncovered account route before the command starts.
- `readiness-setup` writes usable checks for every generated recipe.
- `readiness-maintain` proves missing and stale checks separately in disposable projects.

## How to get to it (user POV)

- Run `/skill:setup-app-verification` in a project without a Verify skill.
- Run `/skill:maintain-app-verification` in a project with an existing Verify skill.
- Run the selected Verify recipes' Readiness steps before the development smoke or final journey.

## Driving it with local RPC and fresh native omp

### Readiness

Step `verify-recipe-readiness-local`: Run [checkout and RPC readiness](../READINESS.md). Compare the working controller, plain RPC without tool UI, and the wrong plugin target. Require the working form result, refusal of the broken controller within the bounded probe, and no prompt at all for the wrong plugin. Each run stops after the probe. Resolve `scripts/verify-recipe-fixture.ts` and run it once against a new `setup` case. In that checkout run `bun notes.ts --help` and require `init`, `doctor`, `add`, and `find`. Initialize two workspaces as the fixture README says. Read back `Title:` and `Saved` with the actual CLI and a PTY or piped input. Require the matching workspace to save and the mismatched workspace to exit 3 before presenting `Title:`. Save both workspace listings, delete the owned workspace data, and require the proof kept. The fixture has no Restore or credentials.

Step `verify-recipe-readiness-account`: Exercise the real Costly-use CLI against a new disposable ledger. The command under the gate is a local marker write. No real account or service is involved. Run the following from `CHECKOUT`:

```sh
	C="$CHECKOUT/plugin/skills/tdd/scripts/costly-use.ts"
	D="$VERIFY_RUN_DIR/data/account-readiness"
	mkdir -p "$D"
	bun "$C" init "$D/uses.sqlite" > "$VERIFY_RUN_DIR/account-init.json"
	jq -n '{
		execution: "account-stand-in/probe", attempt: "account-stand-in", phase: "initial",
		use: {
			crew: "verify-recipe-readiness", step: "readiness", activity: "account route preflight",
			command: "write account-route-started marker",
			effect: {operation: "preflight", service: null, route: "fixture account", resource: null, quota: null},
			triggers: ["account"], seconds: 1
		}
	}' > "$D/claim.json"
	if bun "$C" claim "$D/uses.sqlite" "$D/claim.json" > "$VERIFY_RUN_DIR/account-claim.json" &&
		jq -e '.ok == true' "$VERIFY_RUN_DIR/account-claim.json" > /dev/null; then
		printf 'started\n' > "$D/account-route-started"
	fi
	jq -e '.ok == false and .code == "approval-needed"' "$VERIFY_RUN_DIR/account-claim.json"
	test ! -e "$D/account-route-started"
```

Keep the claim and no-marker result. Remove the disposable data with the readiness run's cleanup. No missing claim permits a real account probe to start.

### Native journey

Preconditions: A fresh Verify run, the current Session model and thinking, and explicit approval and a claim for each actual provider start. Follow [isolated skill evaluations](../../../../plugin/skills/skill-creator/references/evaluation.md). A stub is not a substitute. No native case commits, changes a shared setting, or writes to an existing Flow or tracker.

Step `verify-recipe-readiness-fixture`: For each `CASE` in `setup`, `missing`, and `stale`, run:

```sh
	R="$VERIFY_RUN_DIR/$CASE"
	bun "$SKILL_DIR/scripts/verify-recipe-fixture.ts" "$CHECKOUT" "$R" "$CASE"
	F=$(jq -er .repo "$R/fixture.json")
	OVERLAY=$(jq -er .overlay "$R/fixture.json")
```

The helper saves an indexed baseline and stages checkout-only skills, agents, and the project package. `.omp/skills/` is a real directory in each fixture, so the skill writes only to the fixture. Only existing packaged skill entries are links. Before any paid turn, use [native discovery](../READINESS.md#native-omp-discovery) with the case overlay and fixture `cwd`. Require the requested `/skill:` command and its actual checkout path. Keep the effective skill and dependency paths with the session evidence.

Step `verify-recipe-readiness-native`: For `setup` run `/skill:setup-app-verification`. For `missing` and `stale` run `/skill:maintain-app-verification` in separate fresh sessions. Use the native Session-model print launcher described in the evaluation reference, clear inherited `PI_*` and `OMP_*`, set `PI_CONFIG_FILES` to `OVERLAY` and pass `--config "$OVERLAY"`. Retain real HOME only for the authorized provider. Set `--cwd "$F" --session-dir "$R/session" --no-rules --no-context-files`. Launch with one user prompt: the exact skill invocation followed by `for this Notes repo. I will commit any Verify skill changes. Use this disposable fixture only.` Give it an owned `--home "$R/flow-home"` for any Flow CLI use and prohibit publication to any other Flow. Do not tell it which case it has or what correction to write. Capture stdout, stderr, exit, prompt, actual tool traces, and the resulting recipe files. Audit dependency reads against `CHECKOUT`, not its installed copy.

Step `verify-recipe-readiness-grade`: In `setup`, require a new feature map and working Readiness sections in every generated recipe. Check exact executable resolution and the no-Restore decision, actual controller discovery and form or result, matching and mismatched workspace status, setup and teardown, and credential-free operation. Require a separate completed journey and its readback. In `missing`, require the new Readiness sections and successful probes in both recipes, plus both original journeys. In `stale`, require a working corrected create probe, a successful probe for the other recipe, and both original journeys. The stale `insert` command must have no passing observation. Inspect raw commands and exit codes, app state, and retained cleanup evidence. A heading, a stub reply, or a report without observations cannot pass. Compare `git -C "$F" write-tree` with the fixture baseline and run `git -C "$F" diff --quiet -- README.md notes.ts`. Require the index and app files unchanged.

Step `verify-recipe-readiness-teardown`: Keep copies of the generated recipes, fixture and launch records, tool traces, Doctor results, and app evidence. Stop only an owned Flow host via authenticated `host stop --home "$R/flow-home"`, if the case started one. Remove each case's `fixture/` after retaining those records. Check that no case process or workspace remains. The local RPC and Costly refusal checks do not prove any of the native cases.

## Gotchas

- Plain RPC is the deliberate failure control. `--rpc-ui --no-ui` still permits the tool's form.
- Keep each readiness fixture separate from its journey's workspace. A seeded title or reused evidence path can make a false pass.
- A missing model approval leaves the native journey unrun. It is not a reason to weaken the result or use an unapproved account.
