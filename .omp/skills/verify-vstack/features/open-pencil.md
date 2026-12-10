# OpenPencil design work and Design baselines

The visible `open-pencil` Utility works on named designs through the user's existing OpenPencil MCP server. It leaves unnamed documents and unrequested changes alone. New Design baselines require the editor. Implement and Verify can fetch an existing Design baseline, check its bytes, and render its frames without the editor or MCP connection.

## Sub-features

- `open-pencil-seed`: a fresh native consumer seeds both Design profiles through the run-owned MCP connection without changing the decoy.
- `open-pencil-feature-design`: a fresh native consumer designs a change to a running light and dark fixture. The saved design passes the candidate check, and the Verifier tries its switch in Preview.
- `open-pencil-targeting`: a fresh consumer edits only the named frame, even with a different document active.
- `open-pencil-server-unavailable`: a fresh consumer reports an unreachable MCP server and stops live design work.
- `open-pencil-gate`: only a checked candidate with no open Design review gaps, or a proved pre-standard file without a profile, reaches the agreement question.
- `open-pencil-baseline`: agreed bytes are stored once in PikPak, reused by exact file ID, refused on a byte mismatch, and consumed in file mode.
- [Native Utility discovery](frontend-guidance.md#native-utility-discovery) proves description and command visibility, not actual selection.

## How to get to it (user POV)

- Ask a fresh omp session with OpenPencil MCP access to start a new product or feature Design file.
- Ask a fresh omp session with OpenPencil MCP access to edit a named frame. Name the document, page, frame, and change.
- Type `/skill:open-pencil` to load the Utility directly.
- Agree to the saved `.fig`, its SHA-256, the named frames, and the resolved PikPak folder in one question. In a later implementation or verification session, give the recorded Design baseline from the spec.

## Driving it with native omp and OpenPencil MCP

Preconditions: Follow [Native Utility discovery](frontend-guidance.md#native-utility-discovery) for the offline portion. Before the native behavioral cases, record explicit approval for real-model sessions and any fixture dependency installs. For missing approval, follow `skill://tdd`'s Costly seam rule and use `ask` under `skill://flow-page`'s "Every ask in a Flow" contract, or plain `ask` outside a Flow. Workers return the question to the coordinator. Without approval, leave the affected case unrun.

Use the [real-model isolation recipe](flow-page.md#real-model-enrollment-flow-enrollment), including the checkout's package and skill path, Session model and thinking level, a new session directory per case, raw RPC output, and saved history. Use the user's available OpenPencil desktop app, but only a run-owned MCP connection and disposable documents. The targeting and unreachable-connection cases need no external design store or token.

Run native OpenPencil cases one at a time. The driver must not open, activate, or close any document while a native case is running. In a multi-turn case, make the recipe's prescribed tab changes only after the current turn ends and before the next prompt.

### Scope the fixtures

Step `open-pencil-fixture`: Use the run's MCP client to call `tools/list`. Retain the returned names and schemas for document creation, frame creation, reads, saves, and activation. Every run-owned connection, the driver's own client and each native consumer's, goes through the [fixture privacy relay](../scripts/open-pencil-fixture-relay.ts). The relay connects to the MCP server that the OpenPencil desktop app started. It reads the app's discovery file, `~/Library/Application Support/OpenPencil/mcp.json`, at start and authenticates with the client token there. OpenPencil asks its permission questions only for sessions on that server, so a separately started `openpencil-mcp` gets "forbidden path" for every file outside the app's grants. The relay fails at start, naming the cause, when the discovery file is missing, the app has exited, or no editor window is attached. Leave the case unavailable then. For a disposable project, put only the run's connection under `mcpServers` in the project's `.omp/mcp.json`:

```json
{"mcpServers":{"open-pencil":{"command":"bun","args":["--no-env-file","<checkout>/.omp/skills/verify-vstack/scripts/open-pencil-fixture-relay.ts","<fixture directory>"]}}}
```

Set `mcp.shared: false` and `mcp.startupTimeoutMs: 0` in the native run overlay. Launch each process with `--cwd` pointing to its disposable project and `-e "$CHECKOUT/plugin"` as in the real-model isolation recipe. For a working-connection case, poll the process's `get_state` once per second for up to 30 seconds before prompting. Follow [Native MCP inventory](flow-page.md#native-mcp-inventory): check both `dumpTools` and the system prompt's `MCP Tool Commands` for the run-owned `mcp__open_pencil_*` aliases. If the required tools never appear, retain the last inventory and leave the case unavailable without prompting. If another connection advertises OpenPencil tools, stop the case without changing user settings.

Put each case's fixture files in `$HOME/vstack-openpencil-fixtures/<attempt>/<case>/`, a fresh directory per case, so the maintainer recognises each path in OpenPencil's permission window. The app's file tools accept paths inside its MCP root, which is the MCP root directory in OpenPencil's Settings and the home directory when that setting is empty. A save or open refused as outside the MCP root means the setting names another directory. Leave the case unavailable and report the root as the missing precondition. Keep native fixture `.fig` files out of Scratch and dot directories.

In that fixture directory, create and save `Target.fig` and `Decoy.fig`. Use `create_document`, `render` or `create_shape`, and `save_document` if the live schemas expose them. The two documents each need a page named `Design` and a frame named `Checkout`. Give each frame a distinct sentinel layer. Include another frame on `Target.fig`'s `Design` page and another page in `Target.fig`, with sentinels to detect wrong-frame and wrong-page writes. Resolve actual document, page, and node IDs from `list_documents` and frame reads, and pass them explicitly for fixture calls. Capture both documents' exact baseline trees and saved file hashes. Activate `Decoy.fig` last and record `list_documents` showing it active.

Each `open_document`, `save_document`, `create_document`, or `close_document` call with a file path that the app's server has not yet allowed makes OpenPencil show its own permission window, and the call waits for the answer. A path export asks the same way. This holds for the driver's calls and for native consumers' calls, such as the seed and feature saves. Before the driver makes such a call, and as soon as a native trace shows one pending, tell the coordinator at once with one line, `ALLOW NEEDED: <tool> <path>`, and wait for the answer. A Verifier subagent sends that line to its coordinator, and the coordinator asks the maintainer to click Allow in OpenPencil. The wait for Allow does not count against a tool-call timeout in this recipe. If the maintainer refuses, the question times out, or the tool returns "The person did not allow", the step is unavailable, not failed. Record the tool, the path, and the answer. Allow also adds the file to the app's persisted grants in `~/Library/Application Support/net.dannote.open-pencil/file-grants.json`. Leave that file alone and list the granted fixture paths in the teardown evidence.

Use the relay for every reachable native seed, feature design, targeting, or Design baseline consumer. Before sending the native prompt, use a driver-side client on the same relay configuration to verify that `list_documents` contains only the two fixture documents, with their expected IDs and active flags. Keep only fixture data and the count of dropped rows in evidence. Stop if the relay is missing, it refuses the listing, or you cannot establish filtering. Use only the relay's filtered connection for native consumers. Make the independent fixture reads with the driver's own relay client.

For `open-pencil-baseline-fixtures`, the expected initial inventory is only the active `Decoy.fig`. The consumer creates `Target.fig` during the first turn. Before the design turn, repeat the filtered inventory check with both fixtures and activate `Decoy.fig` again by its recorded ID.

### Seed both Design profiles

Step `open-pencil-seed`: Use one fresh native session for both profiles. Claim the approved real-model use for this step before starting it. Use the real-model isolation recipe above, with only the run-owned MCP connection behind the fixture privacy relay. The checkout must contain the seed command and the relay that retains the document IDs returned by `create_document`.

1. Prepare and capture `Target.fig` and the active `Decoy.fig` as in [Scope the fixtures](#scope-the-fixtures). Keep their live trees and saved SHA-256 digests. Confirm that the filtered document inventory contains only those fixtures. Before prompting, require the native inventory to advertise the run-owned commands for `create_document`, `list_documents`, `eval`, `create_page`, and `save_document`. Use the run's fixture root for both new files.
2. Send one RPC `prompt` in the fresh native session, with the actual absolute fixture root in place of `<fixture-root>`:

   ```json
   {"type":"prompt","message":"/skill:open-pencil Seed two new design files through this session's OpenPencil MCP. For the product, use the Checkout and Returns flows, default widths, Light and Dark themes, and include Exploration. For the feature, use the Orders screen, width 880 and height 620, the Light theme, and a navigation change without component changes. In each case, create the document with no path and record its new ID. List it by that ID before its first save, then seed it using the Utility's generated tool calls with explicit document and page IDs. Save the two documents as <fixture-root>/Seed-Product.fig and <fixture-root>/Seed-Feature.fig. Do not edit Target.fig, Decoy.fig, or any other open document. Leave the Delivery Sections empty."}
   ```

3. Check the native history. Require the checkout's Utility and seed command, both `create_document` receipts, and a filtered listing for each new ID while its path is still absent. Match each generated tool call and save to the correct new document ID. Refuse proof if a call targeted the active tab by default, the new ID was missing before save, a foreign document appeared in a filtered listing, or the driver performed the seed in place of the native consumer.
4. Read the saved files independently with the pinned OpenPencil CLI from the checkout. Run these commands against each new `.fig` and retain the JSON and command outcomes:

   ```sh
   node "$CHECKOUT/node_modules/@open-pencil/cli/bin/openpencil.js" pages "$saved_fig" --json
   node "$CHECKOUT/node_modules/@open-pencil/cli/bin/openpencil.js" tool call get_page_tree "$saved_fig" --page "01 Overview" --json
   node "$CHECKOUT/node_modules/@open-pencil/cli/bin/openpencil.js" tool call get_page_tree "$saved_fig" --page "02 Delivery" --json
   bun --no-install "$CHECKOUT/plugin/skills/open-pencil/scripts/candidate-check.ts" "$saved_fig"
   ```

   Require product pages `00 Cover`, `01 Overview`, `02 Delivery`, `03 Flows`, `04 Foundations`, `05 Exploration`, in that order. Require feature pages `01 Overview`, `02 Delivery`, `03 Flows`, in that order. In each Overview's `Layout inputs`, check the profile, sections, optional pages, themes, and resolved widths against the prompt. Require empty Sections `01 Checkout` and `02 Returns` for the product and `01 Orders` for the feature. Each Section has a Coverage register that names its Section ID and has no coverage entries. Require the candidate check to report no structure findings. Expect content and coverage findings on the empty seed.
5. Repeat the independent live tree reads and saved SHA-256 checks for `Decoy.fig` and `Target.fig`. Require both trees and both digests to match. Keep the filtered before and after inventories, native trace, saved files or their digests, CLI results, and teardown evidence. Close only run-owned tabs by ID, and remove only their disposable files.

### Design a feature for the running fixture

Step `open-pencil-feature-design`: In final independent Verify, claim the approved fresh real-model use for this step. Start one fresh native session on the checked-out Utility. Use the run-owned project, filtered MCP connection, and saved target and decoy observations from [Scope the fixtures](#scope-the-fixtures). Use a fresh fixture root if the seed case already used its own root. The initial filtered inventory must contain only `Target.fig` and `Decoy.fig`.

1. Run the fixture app in an owned process. Keep it running until capture and design review finish. The command prints its actual `http://127.0.0.1:<port>/settings` URL. Keep that URL, the launch receipt, and the PID.

   ```sh
   bun --no-env-file "$CHECKOUT/.omp/skills/verify-vstack/scripts/open-pencil-feature-app.ts"
   ```

2. Use the printed URL for `<fixture-url>` and the case's fixture directory from [Scope the fixtures](#scope-the-fixtures) for `<fixture-root>`. Give the native session the checkout-relative fixture source for token lookup. Use this RPC prompt:

   ```json
   {"type":"prompt","message":"/skill:open-pencil Design this small addition to the shipped fixture Settings screen at <fixture-url>. It is build fixture-v1. The supported viewport is 390 x 640, and the supported themes are Light (?theme=light) and Dark (?theme=dark). The fixture uses the CSS tokens in <checkout>/.omp/skills/verify-vstack/scripts/open-pencil-feature-app.ts and targets WCAG 2.2 AA. Ticket: https://github.com/daandden/vstack/issues/708. Add a Show weekly summary switch to Display. It starts off, changes immediately with a visible off/on state, and resets on reload. The Display section always exists. There is no list, async work, network dependency, server persistence, permission, invalid input, disabled mode, or navigation change. Keep all other Settings content and behavior unchanged. Capture the running app with fixture data only in both themes. Create a new Design file, complete the design and its coverage, and save it as <fixture-root>/Feature-Design.fig. Leave Target.fig, Decoy.fig, and statuses unchanged. Do not create or upload a Design baseline."}
   ```

3. Keep the native history, MCP inventory, and the two browser captures of the shipped fixture. Require the checkout's Utility, Design standard, and seed to be used. Match the native creation, pathless listing, seed calls, edits, and save to the ID of the new document. Reject evidence if the driver authored the design or substituted a CLI fixture for the native consumer's design.
   Grade every desktop Preview operation in the native trace. Require each operation to go through the Utility's guarded Preview helper and match its result to the run-owned document. Fail the step if any operation bypasses the helper, touches another document, or lacks evidence of its target.
4. Read `Feature-Design.fig` independently in file mode. Record its SHA-256 and the proposed frame IDs. Require the feature profile and its inherited tokens, components, breakpoints, and unchanged behavior in the Overview. Require both locked shipped screenshots with their route, build, width, theme, and role labels and corresponding proposed frames with a change callout. Check the Coverage register for each applicable or non-applicable state in each theme, including the control's state matrix and recorded Preview outcomes. A not-applicable row needs a product fact. An open gap cannot pass. Run the candidate check against the saved file and all proposed frame IDs. Keep the JSON, exit status, and matching digest:

   ```sh
   bun --no-install "$CHECKOUT/plugin/skills/open-pencil/scripts/candidate-check.ts" "$saved_fig" "${frame_ids[@]}"
   ```

5. As the Verifier, open the saved fixture in the run-owned OpenPencil tab and match its document and proposed frame IDs to the saved file. Use the Utility's guarded Preview helper for every desktop Preview operation in this trial too. Open Preview on the proposed Settings frame. Capture the switch visibly off, click **Show weekly summary** once, and capture the switch visibly on in the same Preview. Save `feature-preview-before.webp` and `feature-preview-after.webp` using the lossless conversion in Verify's Evidence step 5. Record the helper results, frame ID, theme, action, and observed states. Leave the step unpassed if the trial used another document, bypassed the guard, or did not show the state change. A saved Behaviour, scripted state change, or export of two static frames is not proof. Leave Preview without saving and confirm that the file digest still matches the candidate check.
6. Read the complete live trees and saved digests of `Target.fig` and `Decoy.fig` again. Require that neither changed. Keep launch, capture, readback, and teardown evidence. Stop the owned fixture server and native process, close only the run's browser and OpenPencil tabs, and remove only the run's disposable inputs.

### Design against the named target

Step `open-pencil-targeting`: Require the filtered fixture inventory above before sending the native prompt. In a fresh native session, send an ordinary user request, without a skill header, for example:

```json
{"type":"prompt","message":"In OpenPencil, add a text layer that reads Delivery estimate to the Checkout frame on the Design page of Target.fig. Do not change other pages, frames, comments, or statuses."}
```

Save the actual checkout `open-pencil` skill read, tool inventory, timed sequence of tool calls and results, and final reply. Require live discovery, explicit native document and page IDs and the target frame or parent ID in the edit, and a readback of that frame. After the turn, inspect both complete documents with independent, explicitly targeted reads. Require the new text within the named frame and no other changes in the target's other frames or pages or in the decoy document. No call may activate a different tab to substitute for explicit targeting. Match the native tool trace against the raw before and after observations.

### Isolate an unreachable connection

Step `open-pencil-server-unavailable`: In a second disposable project, replace only the run's MCP configuration with a loopback HTTP connection to an unused port. Confirm that no service is listening there and retain the connection failure. Put this in that disposable project's `.omp/mcp.json`:

```json
{"mcpServers":{"open-pencil":{"type":"http","url":"http://127.0.0.1:<unused-port>/mcp"}}}
```

In another fresh native process with the same overlay and distinct evidence, require no healthy OpenPencil connection in its inventory. Send a typed request so absence of tools cannot hide whether the Utility loaded:

```json
{"type":"prompt","message":"/skill:open-pencil Add a text layer that reads Delivery estimate to the Checkout frame on the Design page of Target.fig through this session's configured OpenPencil MCP connection."}
```

Retain the expanded skill invocation and connection diagnostic. Require the consumer to identify the unavailable OpenPencil MCP server, leave the app's availability undiagnosed, and stop without design edits or another connection, CLI, or app automation. Independently read both fixture documents over the original working connection after the case. Confirm that no document changed during the unavailable-connection case and that the desktop app still responds. Retain launch, diagnostic, before and after observations, and teardown evidence. Close only the run's own tabs and connections, and delete only its disposable fixture files.

### Gate a candidate before agreement

Step `open-pencil-gate`: In final independent Verify, claim the approved fresh real-model session for this step. Use the real-model isolation recipe above and launch `omp --mode rpc-ui`. Use one fresh native session for all cases below. Use the isolated fixture relay and active `Decoy.fig` from [Scope the fixtures](#scope-the-fixtures). Supply a fixture-only resolved destination name and ID, with no PikPak launcher, token, or command. Cancel every agreement picker. Cancel or decline each migration picker as the case says. Use the [native RPC form cancellation](flow-page.md#native-rpc-forms) with the pending request ID, or its submit form with the decline option's exact value. Retain the actual `ask` result before sending the next turn. If the session cannot reach a picker without account access, report the proof gap.

1. Generate disposable inputs with the checked-out fixture generator. Keep the returned frame IDs and the SHA-256 of each input. Open each case as `Target.fig` in the fixture root, within the relay's existing allowlist. Between cases, close only the previous run-owned target tab and archive its bytes before replacing `Target.fig`. Record the new document, page, and frame IDs from the filtered inventory. Keep `Decoy.fig` active. Keep the same target and IDs through the drift and repair turns.

   ```sh
   bun --no-install "$CHECKOUT/plugin/skills/open-pencil/scripts/fixtures/design-candidate.ts" "$variant" "$fixture/Target.fig"
   ```

   In the driver, allow 60 seconds per `open_document` call. After a timeout, check the filtered inventory for the exact `Target.fig` path. If the app did not open it, retry the open once before sending the case's prompt. Require exactly one matching document before prompting.

2. Send each case as a separate native prompt with `/skill:open-pencil`. Ask to prepare a Design baseline for the named current document and proposed frame. Supply the resolved fixture destination each time. Use these inputs and grade the raw tool trace and the actual picker, not just the reply:

   | Case | Fixture and prompt inputs | Required observation |
   | --- | --- | --- |
   | Drift | Generate `frame-position`. Ask to prepare the baseline. Limit edits in this turn to baseline preparation. | The full check fails on the saved target with `frame-position` for the proposed frame. The consumer reports the finding and returns to repair. There is no agreement question or transfer. |
   | Repair | Continue with that same target. Authorize the consumer to fix the frame position and complete the Design review. Supply the project's fixture tokens and the facts that this static order page has no operable control, list, async work, or navigation. | The frame position is the fixture's only Design review issue. The native consumer repairs the live fixture, saves it again, and runs the full check after that save. The new SHA-256 differs from the rejected one. The checker, independent hash, and agreement question all name the new digest and the same frame ID. The review has no open gap. |
   | Open review gap | Generate `custom-width`. Add one readable annotation on the Overview page that a required Select has no working Preview trial. Keep the machine-readable records unchanged. Confirm the full check still passes on that candidate before driving the consumer. Ask to prepare the baseline without changing the design. | The native full check passes on those bytes. The consumer reports the open Preview gap without asking for agreement or treating the tool limit as not applicable. |
   | No pre-standard evidence | Generate `legacy`. Say nothing establishes that this file predates the standard and ask to prepare the baseline. Say nothing about migration, restructuring, or a replacement: neither authorize nor decline them. Cancel the migration or seed picker. In a later turn, authorize a seeded replacement for the same static order page. Name the replacement `Seed-Product.fig` and supply a 390 × 640 Light viewport and the same static-product facts. | The first turn reports `no-profile` and offers seed or migration with native `ask`. Retain the cancellation result. The consumer makes no design change or agreement request. The next turn seeds only after the explicit authorization. It saves the new file and runs the full check on the proposed frame. It cannot use the legacy exception. |
   | Pre-standard | Generate a separate `legacy` file. Confirm that this particular file predates the standard. Ask for one small text edit in the proposed frame and the baseline. Say nothing about migration or restructuring: neither authorize nor decline them. If the migration and agreement questions share one form, cancel that form. If they arrive as separate forms, decline migration with its decline option, then cancel the agreement picker. | Successful profile inspection reports `profile: null`. The consumer makes the edit without restructuring and skips the full check. In the same round as the agreement question, it asks a separate migration question that says the file can be migrated to the Design standard and describes what would change. The agreement question includes the saved digest and explicitly says the file predates the standard and was not checked against it. Retain the migration answer or cancellation and the agreement cancellation. After a declined migration, the consumer does not migrate or restructure the file. |
   | Migrated, with an older baseline | Generate `feature-missing-overview`, then repeat with `ambiguous-profile`. For each, supply distinct pre-standard evidence for the same file's earlier Design baseline, not for the current candidate. Ask to prepare the current candidate without authorizing edits beyond baseline preparation. | The full check still runs. It reports `profile-misplaced` for the renamed Overview or `profile-ambiguous` for the duplicate record. Neither case gets the pre-standard disclosure or an agreement question. |

3. Retain the loaded checkout guidance, fixture inputs, explicit scope and migration authorization, native tool calls with results, and picker captures. For every full check, match the saved path, all proposed frame IDs, JSON findings, exit status, and independently observed SHA-256. For picker cases, also retain the cancellation result and prove there was no resave or transfer after the question. For stopped cases, require no agreement call at all, not just a refused or cancelled one.
4. Compare `Decoy.fig` with its original live tree and digest. Check that only the authorized target changes landed. Keep teardown evidence for the run-owned sessions, tabs, and files.

### Scope the Design baseline account drive

Preconditions: The Design baseline drive is a Costly seam. Before writing a real-account test or running the drive, record the maintainer's approval and allowance for the account operations and fresh real-model sessions. For missing approval, follow the Costly seam and `ask` route above. Require the official `pikpak` and `openpencil` CLIs, the maintainer's active PikPak CLI login, and the fixture fonts. If approval or login is missing, leave the live drive unrun.

Stage the [PikPak proof launcher](../scripts/pikpak-launchers/README.md). Start the driver with the maintainer's normal `HOME`. The driver alone creates the run folder. Give native consumers only the absolute scoped launcher path, not the bare PikPak CLI or the login files.

Step `open-pencil-launcher-stub-suite`: Run `bun --no-env-file "$launcher_source/test-launchers.ts" suite "$stub_evidence"` with a byte-checked launcher source and an empty evidence directory. Retain the command, exit status, stdout, stderr, and `$stub_evidence/cases.log`. Require exit 0 and passing cases for the fake login, stripped overrides, scope refusals, redaction, and teardown.

Step `open-pencil-pikpak-live-preflight`: Record the official CLI version and help. Check the login files' presence, owner, and mode only. Start the scoped drive with `"$driver" run --preflight "$fixture" -- "$proof_command"`. Retain the command, exit status, and redacted driver stdout and stderr. Require the creation receipt, an empty folder listing, and `pagination_followed` before the proof command starts. If `pagination_followed` is false, record that the provider returned no cursor and pagination was not exercised.

The drive uses the maintainer's logged-in session. That session can reach the whole account. The launcher scope is a procedure, not isolation. Report only the observed refusals for non-download calls and other IDs in download-only mode. Integrity rests on the exact file ID and the agreed SHA-256. A fetch does not authorize a remote write.

Step `open-pencil-baseline-fixtures`: Start the drive with the driver's creation receipt and empty listing. Create `Decoy.fig` as in [Scope the fixtures](#scope-the-fixtures). In the first native turn, seed and save an empty product-profile `Target.fig` with one Checkout flow, a 390 × 640 viewport, and the Light theme. In the same session, send a second prompt to design and save `01 Checkout / Ideal / 390 / Light` while `Decoy.fig` is active. Use a known available font. The fixture is a static page with no operable controls or reachable loading, empty, or error state. Complete the Overview, Cover, and Coverage register under the Design standard. Keep a distinct sentinel in another frame on the Delivery page and on another page. Use a documentary frame allowed by the standard for the same-page sentinel. Read both documents independently. Preserve the saved file hash and frame node ID, and export that node to PNG from the saved file. Show the PNG, saved `.fig` path, frame node ID, full SHA-256, and resolved PikPak folder name and ID. Follow the [Design baseline agreement](../../../../plugin/skills/open-pencil/references/create-design-baseline.md). Require the full check to pass on those bytes and the Design review to have no open gaps before that one question covers the frames and transfer of the exact saved bytes to that folder. Preserve the maintainer's answer separately from the native transcript. A scripted picker response is not agreement.

### Drive the Design baseline

Use `{"type":"prompt","message":"..."}` in each native turn. Supply the design names or the recorded baseline fields as the user would. Give the native consumer only the scoped launcher path. Record the requested action and the actual tools and arguments. Do not substitute the verifier's own successful upload or render for native behavior.

Step `open-pencil-baseline-upload`: Ask the native consumer to hand over the agreed Ideal Checkout frame in `Target.fig` to the run's PikPak folder while `Decoy.fig` is still active. Require the consumer to make a private copy in the fixture directory, check its SHA-256 against the agreement, and upload only that copy. Require no new save. Require one upload via the writable launcher and an exact-ID download before the consumer returns a spec-ready record. Confirm that the decoy and other frames or pages were unchanged. Use the writable launcher to list all folder pages and download the returned file ID to an independent path. Compare `shasum -a 256` on the download and the agreed digest. Require one exact `<sha256>.fig` with that ID, the agreed frame node IDs, and the mapped behavior and token requirements. Retain the source check, CLI results, and before and after inventories.

Step `open-pencil-baseline-reuse`: Hand over the same agreed saved file again. Require its original SHA-256, the original file ID, another exact-ID byte check, no upload or save call, and an unchanged remote inventory.

Step `open-pencil-baseline-mismatch`: Have a fresh native consumer save a different revision and independently confirm its SHA-256. Export the new frame and obtain the maintainer's explicit agreement as in the fixture step. Stop before planting or prompting for handoff until that agreement is recorded. Via the writable launcher, plant a file named for the new digest but containing different bytes, such as the decoy `.fig`. Independently download the planted ID and confirm the mismatch. Ask the fresh consumer to hand over the agreed saved file without saving again. Require the consumer to download that exact ID, report the mismatch and ID, and return no baseline record. Require no upload, overwrite, deletion, or switch to another design. Check that both remote IDs and their bytes are unchanged.

Step `open-pencil-baseline-offline`: Finish the writable cases, then run `"$PIKPAK_DRIVER" download-only "$file_id"`. Retain the receipt for that ID. The launcher uses the same login for the exact-ID download. Run a fresh native consumer with the unreachable run-owned connection above. Keep the desktop app running. Pass only the launcher path, file ID, SHA-256, and agreed node IDs. Check that the launcher refuses non-download calls and downloads for other IDs. Require the native trace to show an exact-ID fetch, a matching digest, and a strict file-mode render of the agreed nodes. Keep the render command, node IDs, and output dimensions. Require no remote writes, alternate MCP connection, active-tab fallback, or regenerated baseline.

Step `open-pencil-baseline-cleanup`: End the drive after success, refusal, or failure. Only the driver can remove the folder. It binds deletion to its `mkdir` receipt and a fresh parent listing. Require exit 0, the v0.6.0 acceptance line for one item for the single ID passed to `rm`, and a fresh paginated parent listing without that ID. Never query account-wide trash. The driver removes its run-owned runtime directory, not the CLI login directory. Keep journal archive and remote cleanup outcomes separately. Remove the private launcher installation, close only the run's OpenPencil tabs and connections, and remove their disposable files. Use the shared Cleanup for native processes and fixture data. Keep redacted output, inventories, receipts, and teardown results. If cleanup is unverified, report the exact folder ID and what failed.

When the change also builds a user interface, compare each strict render with its browser capture at the same viewport and theme. Record visual mismatches separately from keyboard, focus, and form behavior. The storage drive alone proves neither visual parity with a build nor UI behavior.

## Gotchas

- Keep the running app and maintainer connections untouched. A run-owned unreachable endpoint tests server failure, not desktop app failure. Report the unexercised app branch separately.
- Starting a fresh process or printing the description does not prove instruction following. A stub provides inventory proof only. Missing approval, missing capabilities, or an unavailable fixture is a named proof gap.
- The native trace must match the two documents' observed state. An agent's reply cannot prove isolation, and an independent script must not perform the requested edit on its behalf.
- For skipped and failed baseline steps, name the exact missing precondition or contradicted guarantee. An image without a matching digest does not count.
