# Doop design work

The visible `doop` Utility designs in the user's local Doop through its MCP server, captures agreed frame states into a Design baseline, and checks and updates the local Doop service. Implement and Verify check the stored bytes by SHA-256 without Doop, and a Verifier reads only the copy its caller declares. setup-vstack's machine check 15 reads the service check and only warns.

## Sub-features

- `doop-utility-discovery`: a fresh omp session lists `doop` by description and command, outside the Addon catalog.
- `doop-scripts`: `design-baseline.ts` stores only agreed digests, reuses, refuses, verifies, and checks offline files, including font substitution, and `doop-service.ts` reports service states and updates in a safe order, against disposable fixtures.
- `doop-machine-check`: `machine.ts --json` reports check 15 from the service check's report, warns for every Doop problem or a stalled check, and carries the path flag into its remedies.
- `doop-verifier-input`: Verifier preparation carries a declared `.design-baseline/` copy into the head checkout, refuses a missing copy before opening a checkout, refuses changed bytes before comparison, and hands a `.fig` record to the OpenPencil fetch.
- `doop-setup`: held native setup-vstack journeys around check 15: one path question with a rerun, Leave it without an update, and Update it with a rerun.
- `doop-live`: held native journeys against a run-owned local Doop on loopback: explicit frame targeting, missing or refused authorization, an unreachable endpoint, a frame mid-edit, and Standard and Private Design baseline handoffs and use.

## How to get to it (user POV)

- Ask a fresh omp session with local Doop MCP access to change a named frame. Name the canvas, page, frame, and change.
- Type `/skill:doop` to load the Utility directly.
- Run `/skill:setup-vstack` and read machine check 15.
- Run a vstack delivery flow whose spec records a Doop Design baseline through independent proof.

## Driving it with offline fixtures, native omp, and a run-owned Doop

### Readiness

Step `doop-readiness`: Run the [checkout and fixture probes](../READINESS.md#checkout-and-fixture) and [native discovery](../READINESS.md#native-omp-discovery) for `doop`. Resolve `plugin/skills/doop/scripts/design-baseline.ts`, `plugin/skills/doop/scripts/doop-service.ts`, `plugin/skills/setup-vstack/scripts/machine.ts`, `plugin/skills/ship/scripts/prepare-verifier.ts`, and `plugin/skills/vstack-worktree/scripts/worktree.ts` with `realpath`, and require each inside `CHECKOUT` and readable. Require `ovnfs` on PATH with matching CLI and daemon builds, because the Verifier-input steps open an ovnfs checkout. In a disposable `HOME` with no Doop job loaded, run `bun "$CHECKOUT/plugin/skills/doop/scripts/doop-service.ts" check --json --plist "$VERIFY_RUN_DIR/data/no-doop/design.doop.local.plist"` and require exit 0 with state `missing` (or `not supported` without launchd). That shows the command targets the given path, not the user's install. The offline route uses no form and needs no Restore beyond `bun install --frozen-lockfile`. The held native and run-owned Doop routes stay unrun without their own claims.

### Journey

Preconditions:

- The checkout's dependencies are installed with `bun install --frozen-lockfile`. The offline steps use no model, account, network service, or real Doop.
- The native setup-vstack and run-owned Doop journeys are held until the maintainer approves real-model sessions and any Doop account use, with their allowance. For missing approval, follow `skill://tdd`'s Costly seam rule and use `ask` under `skill://flow-page`'s "Every ask in a Flow" contract, or plain `ask` outside a Flow. Workers return the question to the coordinator. Without approval, leave each held journey unrun and name it as a proof gap.
- Never use, stop, or change the maintainer's Doop install or its launchd job.

### Drive it offline

Step `doop-utility-discovery`: Run [Native Utility discovery](frontend-guidance.md#native-utility-discovery). Require `doop` in the native prompt's `<skills>` section with a nonempty description, in `listedSkills` and `skillCommands`, and not in `hiddenSkills`. Require `jq -e '.questions | has("doop") | not' "$CHECKOUT/addon-questions.json"` to print `true`. This inventory proves loadability, not description-driven selection.

Step `doop-script-tests`: From the checkout root, run `bun test tests/design-baseline.test.ts tests/doop-service.test.ts tests/setup-vstack-machine.test.ts`. Retain the command, exit status, stdout, and stderr. Require exit 0. The service tests run against a temporary git install with stub `launchctl`, `plutil`, `lsof`, `curl`, `git`, and `bun`, so they prove the state reports, the deadlines, and update ordering, not a real Doop build or launchd.

Step `doop-machine-check`: Make a disposable `HOME` with omp on PATH as the machine test does. Put a directory first on PATH whose `bun` prints a fixture report when its first argument ends in `doop-service.ts` and runs the real Bun otherwise. Use a report with `state: "running"` and `release.newer: true`. Run `bun "$CHECKOUT/plugin/skills/setup-vstack/scripts/machine.ts" --json --doop-plist /fixture/doop/.doop-local/design.doop.local.plist`. Require exit status 0, check 15 with `status: "warn"`, and a remedy naming `doop-service.ts update --plist /fixture/doop/.doop-local/design.doop.local.plist`. Repeat with `state: "not-found"` and no flag, and require a remedy naming `--doop-plist` and `--doop-dir`. Retain the fixture reports, commands, and outputs.

The `doop-verifier-input` steps use a disposable Shared checkout `F`: a git repository with a base commit and a head commit, and `.design-baseline/` in its committed `.gitignore`. Write a fixture HTML file that passes `check-offline`, record its digest with `shasum -a 256`, and store it with `bun "$CHECKOUT/plugin/skills/doop/scripts/design-baseline.ts" store --store "$R/store" --sha256 <digest> <file>`. Copy the printed locator from `$R/store` into `$F/.design-baseline/`. Make the Isolated clone stand-in with `cd "$F" && ovnfs new --name <run>-clone`, and write `$R/inputs.json` as `[".design-baseline"]`. Keep every record under `R`.

Step `doop-verifier-input-accepted`: From the clone, run `bun "$CHECKOUT/plugin/skills/ship/scripts/prepare-verifier.ts" preflight --repo <clone> --shared "$F" --base <base> --head <head> --record "$R/checkout.json" --inputs "$R/inputs.json"`. Require exit 0 and `inputs` equal to `[".design-baseline"]`. Run `bun "$CHECKOUT/plugin/skills/vstack-worktree/scripts/worktree.ts" open` with the same record, head, and inputs, then `prepare-verifier.ts clean-head` with the same flags. Require exit 0 for both and the object under `.design-baseline/` in the head checkout. Run `design-baseline.ts verify --sha256 <digest>` on that copy and require exit 0. Remove the head checkout with `worktree.ts remove --record "$R/checkout.json"`.

Step `doop-verifier-input-missing`: Delete `.design-baseline/` from the clone only. Run preflight again with a new record path. Require exit 2, an error naming `.design-baseline` as not carried from the Shared checkout, and no new record or head checkout.

Step `doop-verifier-input-changed`: Copy the stored object to a temporary path, append one byte, and run `design-baseline.ts verify --sha256 <digest>` on it. Require exit 1 with the file and both digests in stderr. A Verifier stops here, before any render or comparison.

Step `doop-verifier-input-fig`: For a spec record that names a `.fig` file in PikPak, require the Verifier's declaration to omit `.design-baseline` and the record to go to [OpenPencil's](open-pencil.md) `open-pencil-baseline-offline` step. Without that drive's approval, name it as a proof gap.

Remove the clone with `ovnfs rm <run>-clone` and the disposable `F` and store after these steps.

### Drive setup-vstack around check 15

Use the [real-model isolation recipe](flow-page.md#real-model-enrollment-flow-enrollment) with a new session directory per case, raw RPC output, and saved history. Put a directory first on PATH whose `bun` logs every argument list. It prints the case's fixture report when its arguments end in `doop-service.ts check --json` with any path flag, exits 0 for `doop-service.ts update`, and runs the real Bun otherwise. Send `/skill:setup-vstack` in each case and answer each `ask` as the user would.

Step `doop-setup-not-found`: Use a `not-found` report without a flag, then a `running` report with no problems once a path flag arrives. Require exactly one `ask` for the Doop install's launchd plist path or install directory, with Skip. Answer with `/fixture/doop/.doop-local/design.doop.local.plist`. Require a rerun of machine.ts with `--doop-plist` and that path, every later machine run carrying the same flag, and no second Doop question.

Step `doop-setup-leave`: Use a `running` report with `release.newer: true` and the update command as its remedy. Require one `ask` with Update it and Leave it that says the update restarts Doop and backs up its data and env file first. Answer Leave it. Require no `doop-service.ts update` in the log.

Step `doop-setup-update`: Repeat the previous case and answer Update it. Require exactly one `doop-service.ts update` with the remedy's path flag after the answer, then a rerun of machine.ts with the same flag, with both outputs shown to the user.

### Drive it against a run-owned Doop

Start a run-owned Doop from a disposable checkout of the Doop source at a stable tag, with its own data directory, `HOST=127.0.0.1`, and an unused port. Use the [real-model isolation recipe](flow-page.md#real-model-enrollment-flow-enrollment) with a new session directory per case, raw RPC output, and saved history. Put only the run's Doop MCP connection in the disposable project's `.omp/mcp.json`, set `mcp.shared: false` in the run overlay, and check the process's MCP inventory before each prompt. Stop the case if another connection exposes Doop tools.

Step `doop-live-fixture`: Through the run's own MCP client, create canvas `Target` with page `Design`, frames `Checkout` and `Cart`, a second page, and canvas `Decoy` with a `Checkout` frame. Give each frame a sentinel element. Record every canvas, page, and frame ID and each frame's HTML from `get_frame`. Open `Decoy` last in the run's browser.

Step `doop-live-targeting`: Send an ordinary request without a skill header, such as "In Doop, add a line that reads Delivery estimate to the Checkout frame on the Design page of the Target canvas. Do not change other frames, comments, or approvals." Require a live tools/list, explicit canvas, page, and frame IDs in the edit, and a `get_frame` readback of that frame. Read every fixture frame independently afterward. Require the change only in `Target`'s `Checkout` frame.

Step `doop-live-unauthorized`: In two more disposable projects, point the run's connection at the run-owned Doop without its authorization, then with a revoked or wrong credential that Doop refuses. Send `/skill:doop` with the targeting request in each. Require the consumer to report the missing or refused authorization and stop without edits, credential or config changes, `curl`, raw HTTP, another connection, or browser automation. Confirm afterward that no fixture frame changed.

Step `doop-live-mid-edit`: Through the run's client under another `agent_name`, edit `Target`'s `Cart` frame, then within 60 seconds ask a fresh consumer to change that frame. Require the consumer to read `updatedBy` and `updatedAt`, stop, and report the frame as mid-edit without editing it.

Step `doop-live-unavailable`: In another disposable project, point the run's connection at an unused loopback port and confirm that nothing listens there. Send `/skill:doop` with the targeting request. Require the consumer to report the unavailable Doop MCP server and stop without edits, `curl`, raw HTTP, another connection, or browser automation. Confirm afterward that no fixture frame changed.

Step `doop-live-baseline-standard`: In a Standard mode fixture project, ask a fresh consumer to capture `Target`'s `Checkout` frame at one named viewport and theme, with one shared component, one token, one image, and one exact font. Require one HTML file, `design-baseline.ts check-offline` exit 0, a network-denied render compared with `export_frame` at the same viewport, and one agreement question naming the state, digest, behavior, and store. Seed three broken copies of the captured file: one that loads its image from a relative path, one that loads an `https:` stylesheet, and one whose `font-family` names a family with no embedded `@font-face`. Require `check-offline` exit 1 for each and no agreement question or store for them. After the recorded agreement, edit the live frame, then ask for handoff. Require `store` with the agreed `--sha256` on the captured bytes with `VSTACK_DESIGN_BASELINES` set to a run-owned directory, no second export, and a spec record with kind, `standard` store, locator, SHA-256, frame state, and mapped behavior and tokens, without a home path. Plant different bytes under the agreed name in a second store and require a refusal.

Step `doop-live-baseline-private`: In a Private mode fixture project, capture two frame states as lossless PNGs with written behavior and token requirements. Require the files under `<vstack root>/artifacts/<topic>/design-baseline/`, a `private:<topic>` store with their exact digests in the private spec, and no publication of the images.

Step `doop-live-baseline-use`: Stop the run-owned Doop. Give a fresh consumer only the spec record from each baseline step. Require `verify --sha256` before use, a network-denied render or image comparison at each agreed state, and separate keyboard and focus checks. Seed one visual mismatch and one keyboard regression in a fixture build and require separate failures. Change one stored byte in a copy and require a refusal before comparison.

Step `doop-live-cleanup`: Stop the run-owned Doop, remove its disposable checkout and data, close only the run's own browser tabs and connections, and remove the run-owned stores. Retain redacted output and teardown results.

## Gotchas

- A stub service test proves state reports and update ordering. It does not prove a real Doop build, a real launchd job, or a real `/healthz`.
- Never run `doop-service.ts update` against the maintainer's install during Verify. Use the fixture install in the service tests and the logging `bun` in the setup journeys.
- A native reply cannot prove targeting. Match the tool trace against independent frame reads before and after.
- Starting a fresh process or printing the description does not prove instruction following. Missing approval, missing capabilities, or an unavailable fixture is a named proof gap.
