# Readiness probes

Run only the probes named by the selected recipe. Keep commands, exit codes, target observations, elapsed times, and cleanup in its Verify notes. Use a fresh Verify run for readiness and keep the journey evidence separate. Claim each use before it starts under [Costly use](../../../plugin/skills/tdd/references/costly-use.md). The probes below use disposable data and no real account unless a recipe says otherwise. An uncovered account route stays unrun. Run Doctor where possible before diagnosing a failure. A failed required Restore is a refusal. An incorrect app result is a finding. A broken Verify instruction or controller is Drift only with a passing Doctor.

## Checkout and fixture

Run `command -v omp bun jq git` and resolve the recipe's named scripts with `realpath`. Require repository-owned paths to resolve inside `CHECKOUT`, or inside the declared `SKILL_DIR` for Verify helpers. Use `test -r` on the scripts, and `test -x` on directly invoked executables. Report the resolved paths, not a successful `command -v` alone. vstack's ready-to-run plugin and local CLI probes have no Restore. Recipes that need build dependencies, Python, or another runtime name the separate locked Restore and its local input. Do not resolve a command via installed `skill://` in place of the checkout.

Run `bash "$SKILL_DIR/scripts/doctor.sh" "$CHECKOUT" "$VERIFY_RUN_DIR"`. In the Verify run, make `data/wrong-checkout/plugin/package.json` contain `{"name":"not-vstack","version":"0.0.1"}`. Run the same Doctor with `"$VERIFY_RUN_DIR/data/wrong-checkout"` in place of `CHECKOUT`. Require nonzero exit and the package identity refusal. Keep both outputs outside `data/`. The wrong checkout stays untouched by Doctor. This is a checkout identity guard, not proof of a browser, session, or app target.

Give each recipe probe its own disposable fixture directory inside `data/`. Capture the minimal setup and a readback before teardown. Use the recipe's cleanup if it starts anything, then [Cleanup](SKILL.md#cleanup) on this readiness run. Require `data/` and recorded owned process or service to be absent. Require the evidence to remain. Perform teardown after either outcome.

## omp RPC

Use the real `drive.ts` with a new evidence name and a stub provider on localhost. This probe starts one unsaved omp session with `--rpc-ui` and sends only a single form turn. The controller has eight seconds for discovery and the turn. It must discover the vstack setup command in `available_commands_update`, expose `ask` to the model, answer the actual `form` frame, and read the submitted value in the tool result. A successful `get_state` or `prompt_result` alone cannot pass.

```sh
	bun "$SKILL_DIR/scripts/drive.ts" --plugin "$CHECKOUT/plugin" --run "$VERIFY_RUN_DIR" --name readiness-rpc --readiness --rpc-ui
```

Require exit 0 and all three `readiness` fields to be true in `readiness-rpc/summary.json`. Preserve the matching `available_commands_update`, `extension_ui_request`, response ID and `data`, and `tool_execution_end` in the RPC and UI logs. Check the plugin link and process teardown with Doctor. For a wrong controller, omit `--rpc-ui` and use a new drive name. Require `form_answer: false` and no form reply. For a wrong target, run `--readiness --rpc-ui` with `--plugin "$VERIFY_RUN_DIR/data/wrong-checkout/plugin"` in a separate Verify run, using `--name readiness-wrong-target`. Require `command_discovered: false` before any prompt. Preserve both negatives and clean up each run. Stub replies prove the transport, not actual-model judgment or native UI interaction.

## Native omp discovery

Use the native process and the same fixture `cwd`, checkout plugin, and isolation overlay as the journey. For the real-model print recipes, run `omp skill list --json` and `omp read skill://<selected-skill>` with the journey's overlay before any model turn. Require the command and the checkout path, then read a deliberately absent skill name such as `skill://vstack-readiness-wrong-target` and require refusal. Save both reads. This route has no form in print mode and sends no provider requests. For a recipe with a native form, use that recipe's local-controller check as well. An RPC form result cannot stand in for it. Remove only this run's fixture discovery config and retain its readbacks.

## Browser controls

Use the browser backend required by the recipe. For a credential-free transport probe, serve a disposable loopback HTML page with a titled form, a named input, and a button that acknowledges the input locally. Open that page and an empty decoy page in fresh named tabs. Before the action, match both the page URL and the expected control by ARIA role and name. Require one target and no match on the decoy. Submit only in the correct tab and read the acknowledgment in a second ARIA snapshot. Keep both match results, action, resulting state, and backend. Close both tabs and stop the owned server. On a recipe that uses the browser only for readback, a page change and a second snapshot replace the form action. This probes browser events, not the shipped reader. Also check the recipe's app identity where it names one. Never use a user tab or install an app dependency implicitly.

## Tern controls

Use `TERN_VERIFY_HOME="$RUN/data/home"` and the isolated `tern-verify` baseline in [the feature index](features/README.md). Resolve `tern` and the helper, and require Doctor to report both plugin links inside `CHECKOUT`. Probe `"$V" ctl "$RUN" state`, select the baseline shell ID, and require the `focus` action's readback to name that ID. With a separate existing but empty `WRONG_RUN`, run `"$V" ctl "$WRONG_RUN" state` and require a missing-control-socket refusal. Never direct a click at an unrecognized pane. Save the command and pane identity before stopping only the readiness window with `"$V" stop "$RUN"`. Verify its window and daemon are gone. The isolated HOME exercises controls without Stencil credentials. Use the recipe's own form or link probe when it requires one.
