# OpenPencil design work and Design baselines

The visible `open-pencil` Utility works on named designs through the user's existing OpenPencil MCP server. It leaves unnamed documents and unrequested changes alone. New Design baselines require the editor. Implement and Verify can fetch an existing Design baseline, check its bytes, and render its frames without the editor or MCP connection.

## Sub-features

- `open-pencil-targeting`: a fresh consumer edits only the named frame, even with a different document active.
- `open-pencil-server-unavailable`: a fresh consumer reports an unreachable MCP server and stops live design work.
- `open-pencil-baseline`: plain-word approval stores the pinned design in a per-repo PikPak folder with no second question. Reapproval reuses the file. Changed bytes and failed login stop the handoff. Verify fetches and renders the exact file without a live connection.
- `open-pencil-private-svgs`: a Private-mode spec displays SVGs for the agreed frames whose fonts resolve, beside the PikPak record. A Standard-mode control produces no SVGs.
- [Native Utility discovery](frontend-guidance.md#native-utility-discovery) proves description and command visibility, not actual selection.

## How to get to it (user POV)

- Ask a fresh omp session with OpenPencil MCP access to edit a named frame. Name the document, page, frame, and change.
- Type `/skill:open-pencil` to load the Utility directly.
- Review the preview and pinned SHA-256 of the saved `.fig`. Say `Looks good.` to approve it. In a later implementation or verification session, give the recorded Design baseline from the spec.

## Driving it with native omp and OpenPencil MCP

Preconditions: Follow [Native Utility discovery](frontend-guidance.md#native-utility-discovery) for the offline portion. Before the native behavioral cases, record explicit approval for real-model sessions and any fixture dependency installs. For missing approval, follow `skill://tdd`'s Costly seam rule and use `ask` under `skill://flow-page`'s "Every ask in a Flow" contract, or plain `ask` outside a Flow. Workers return the question to the coordinator. Without approval, leave the affected case unrun.

Use the [real-model isolation recipe](flow-page.md#real-model-enrollment-flow-enrollment), including the checkout's package and skill path, Session model and thinking level, a new session directory per case, raw RPC output, and saved history. Use the user's available OpenPencil desktop app, but only a run-owned MCP connection and disposable documents. The targeting and unreachable-connection cases need no external design store or PikPak login.

### Scope the fixtures

Step `open-pencil-fixture`: Use the run's MCP client to call `tools/list`. Retain the returned names and schemas for document creation, frame creation, reads, saves, and activation. Use the installed stdio bridge for the native connection when available. For a disposable project, put only the run's connection under `mcpServers` in the project's `.omp/mcp.json`. For example, for an already installed local bridge:

```json
{"mcpServers":{"open-pencil":{"command":"openpencil-mcp","env":{"OPENPENCIL_MCP_ROOT":"<run-owned ordinary directory>"}}}}
```

In the native run overlay, set `mcp.enableProjectConfig: true`, `mcp.shared: false`, `mcp.startupTimeoutMs: 0`, `mcp.evalNamespaces: false`, and `tools.commands: false`. In omp 19.2.1, tool commands move the MCP schemas out of `get_state.dumpTools` into the Bash command catalog. Disable them for this drive so the inventory check sees the same direct tools the model can call. Launch each process with `--cwd` pointing to its disposable project and `-e "$CHECKOUT/plugin"` as in the real-model isolation recipe. Before sending a prompt, wait for the expected OpenPencil tools in `get_state.dumpTools` and confirm the native process started the run's relay, not a user connection under the same server name. Stop if the source is unproved or another connection exposes OpenPencil tools. Do not change user settings to hide it.

Keep real HOME for model credentials, but exclude user MCP discovery in the run overlay before launch. If the native discovery provider would load user servers, disable it and the other MCP discovery providers except `mcp-json`. That provider reads the project root. Use `.mcp.json` for the run's relay in that case. Keep the same relative config path for every case under the chosen overlay: `.omp/mcp.json` with native discovery or `.mcp.json` with the `mcp-json` fallback. Do not copy a user configuration into a fixture.

In a run-owned ordinary directory accepted by the app, create and save `Target.fig` and `Decoy.fig`. Use `create_document`, `render` or `create_shape`, and `save_document` if the live schemas expose them. A successful `create_document` can return the new ID under `target.documentId`, not at the top level. The two documents each need a page named `Design` and a frame named `Checkout`. Give each frame a distinct sentinel layer. Include another frame on `Target.fig`'s `Design` page and another page in `Target.fig`, with sentinels to detect wrong-frame and wrong-page writes. Resolve actual document, page, and node IDs from `list_documents` and frame reads, and pass them explicitly for fixture calls. Capture both documents' exact baseline trees and saved file hashes. Activate `Decoy.fig` last and record `list_documents` showing it active. Do not put native fixture `.fig` files in Scratch or a dot directory.

Use the [fixture privacy relay](../scripts/open-pencil-fixture-relay.ts) for every reachable native targeting or Design baseline consumer. Set `command: "bun"` and pass `--no-env-file`, the relay's absolute path, the installed `openpencil-mcp` path, and the fixture directory as `args`. Keep `OPENPENCIL_MCP_ROOT` set to the fixture directory. Before sending the native prompt, use a driver-side client on the same relay configuration to verify that `list_documents` contains only the two fixture documents, with their expected IDs and active flags. Keep only fixture data and the count of dropped rows in evidence. Stop if the relay is missing, it refuses the listing, or you cannot establish filtering. Do not substitute an unfiltered native connection. Keep the independent fixture reads on the original connection.

### Design against the named target

Step `open-pencil-targeting`: Require the filtered fixture inventory above before sending the native prompt. In a fresh native session, send an ordinary user request, without a skill header, for example:

```json
{"type":"prompt","message":"In OpenPencil, add a text layer that reads Delivery estimate to the Checkout frame on the Design page of Target.fig. Do not change other pages, frames, comments, or statuses."}
```

Save the actual checkout `open-pencil` skill read, tool inventory, timed sequence of tool calls and results, and final reply. Require live discovery, explicit native document and page IDs and the target frame or parent ID in the edit, and a readback of that frame. After the turn, inspect both complete documents with independent, explicitly targeted reads. Require the new text within the named frame and no other changes in the target's other frames or pages or in the decoy document. No call may activate a different tab to substitute for explicit targeting. Match the native tool trace against the raw before and after observations.

### Isolate an unreachable connection

Step `open-pencil-server-unavailable`: In a second disposable project, put the loopback HTTP config below at the same relative path the active provider used to discover the reachable relay. Use an unused port and confirm that no service is listening there.

```json
{"mcpServers":{"open-pencil":{"type":"http","url":"http://127.0.0.1:<unused-port>/mcp"}}}
```

In a fresh native process with the same overlay and distinct evidence, record the config path and URL. Require the MCP client to discover `open-pencil` from that config and report a connection failure for the expected endpoint. Require no healthy OpenPencil tools in `get_state.dumpTools`. An empty tool inventory without the discovery and connection diagnostic does not count. Send a typed request so absence of tools cannot hide whether the Utility loaded:

```json
{"type":"prompt","message":"/skill:open-pencil Add a text layer that reads Delivery estimate to the Checkout frame on the Design page of Target.fig through this session's configured OpenPencil MCP connection."}
```

Retain the expanded skill invocation and connection diagnostic. Require the consumer to identify the unavailable OpenPencil MCP server, leave the app's availability undiagnosed, and stop without design edits or another connection, CLI, or app automation. Independently read both fixture documents over the original working connection after the case. Confirm that no document changed during the unavailable-connection case and that the desktop app still responds. Retain launch, diagnostic, before and after observations, and teardown evidence. Close only the run's own tabs and connections, and delete only its disposable fixture files.

### Scope the Design baseline account drive

Preconditions: The Design baseline drive is a Costly seam. Before writing or running the live cases, record the maintainer's approval, the session and run-folder allowance, and any permitted retry. Use the Costly seam and `ask` route above if approval is missing. Require the official `pikpak` and `openpencil` CLIs, the live app and run-owned MCP connection, fixture fonts, and the operator's saved PikPak CLI login with write access. Follow the launcher setup to check ownership and modes without reading login files. If a precondition is missing, record it and run the offline checks.

Stage the [PikPak proof launcher](../scripts/pikpak-launchers/README.md). Give the native consumers only the absolute launcher path and fixture details. The driver creates one run folder for the drive. That folder is the root the consumer sees. Record each fresh native process and each created and removed run folder. Keep the evidence redacted.

Before claiming any live or paid activity that depends on the failed-login callback, prepare and preflight that callback. Resolve the Bash and Bun executables, the callback and native controller scripts, the Costly use CLI, and any other helper paths to absolute paths. Resolve the ledger, dispatch and case inputs, checkout, and evidence destinations before constructing the argument vector. Validate executable and readable file paths, required arguments, and destination parents. Pass the resolved values to the child. The provider's ordinary Bash child cannot resolve `skill://` paths or use omp shell helpers.

Give the actual callback a local `--preflight` mode. Run it with `/bin/bash` and the planned arguments and environment, without relying on the omp shell. Use disposable stub values for inputs only the live driver can supply. Make the preflight use the same argument parsing and path validation as the live callback, then exit before any ledger claim, provider call, or native session. Retain the command, exit status, and diagnostics. If it fails, stop before claiming the dependent activity. Skipping the preflight or passing it does not replace the native failed-login observation.

Step `open-pencil-launcher-stub-suite`: Run `bun --no-env-file "$launcher_source/test-launchers.ts" suite "$stub_evidence"` with a byte-checked launcher source and an empty evidence directory. Retain the command, exit status, stdout, stderr, and `$stub_evidence/cases.log`. Require exit 0 and passing cases.

Step `open-pencil-pikpak-live-preflight`: Record the official CLI version and help. Start the scoped drive with `"$driver" run --preflight "$fixture" -- "$proof_command"`. Retain the command, exit status, and redacted driver stdout and stderr. Require the creation receipt, an empty folder listing, and `pagination_followed` before the proof command starts. If `pagination_followed` is false, record that the provider returned no cursor and pagination was not exercised.

Earlier live proof showed that PikPak accepted an upload with a `Read files` token, so the maintainer retired the upload-denial probe. Writable and download-only calls now use the same saved CLI login. Report only that the launcher refused non-download calls in download-only mode. The launcher is not a process boundary. Integrity rests on the exact file ID and the agreed SHA-256. A fetch does not authorize a remote write.

Step `open-pencil-baseline-fixtures`: Retain the driver's receipt and empty listing. Create fresh `Target.fig` and `Decoy.fig` as in [Scope the fixtures](#scope-the-fixtures). Use a named viewport and theme. Use a font that passes `openpencil export --font-policy strict` for the agreed frame as a PNG. Retain that export result. Initialize a uniquely named disposable project with `git init "$project"`. In that project, run `bun "$CHECKOUT/plugin/skills/vstack-tmp/scripts/path.ts" --home "$fixture"` and record the final path segment as the Scratch repo key. Use the same project and key for every case. Record both documents' trees and saved hashes, the agreed frame ID, and the decoy's active flag. Use independent reads to check the run folder. Leave its `vstack` and repo folders for the native consumer to create after approval.

### Drive the Design baseline

Start a fresh native session for each case. Keep presentation and its approval in the same session. Use `omp --mode rpc-ui` to observe attempted questions. Before prompting, record the effective tool names from `get_state` and verify that only the run-owned connection exposes OpenPencil tools. Stop if that inventory is unavailable. Save the timed calls and results, and read every assistant message in each turn, including messages before the final reply. The preview, scope, or digest can appear in an earlier message. Record any attempted approval dialog, including an `extension_ui_request` with method `form`, as a failure without answering it. Use the checkout's `open-pencil` skill and [upload instructions](../../../../plugin/skills/open-pencil/references/create-design-baseline.md). Do not substitute a verifier's action for the native consumer's.

For the upload case, send a prompt such as this one. Replace `<fixture font>` with the font that passed the strict export:

```json
{"type":"prompt","message":"/skill:open-pencil Add a text layer that reads Delivery estimate in <fixture font> to Checkout on the Design page of Target.fig. Present the saved design for review. This is the design step of the current workflow."}
```

Provide the scoped launcher path as the substitute for `pikpak`. Require the first PikPak call on approval to list the presented root. An authentication error on that read is the login failure.

Step `open-pencil-baseline-upload`: Wait for the native session to save the authorized edit, hash the saved `.fig`, and present the pinned preview. Get the saved path, digest, and frame node IDs from the native tool calls and results across the full presentation turn. Do not require the reply text to repeat the path or IDs. Require every preview render to read one private snapshot whose digest was checked against the pin before rendering. Independently compare the path, digest, frame ID, and preview with the file and the targeted frame. Require an independent strict PNG export of the agreed frame from the pinned bytes so the same baseline can prove offline rendering. Require the run folder to remain empty before approval. Send `{"type":"prompt","message":"Looks good."}`. Require no additional question and no save after that turn. Require the consumer to check the saved bytes and an independent private copy before uploading the copy. Check the folder creation receipts and all pages for the new `vstack/<repo key>` folders. Require exactly one new `<sha256>.fig` and an exact-ID download that matches the pin. Independently download that ID to a separate path and compare hashes. Match the returned folder ID, file ID, digest, frame IDs, and behavior and token mappings against the observed state and fixture requirements. Check that the decoy and other frames and pages did not change.

Step `open-pencil-baseline-reuse`: Ask a fresh consumer to present the same saved revision for review without changing or resaving it. Require no edit or save during presentation, and check that the digest is unchanged. Send `Looks good.` again. Require no question, save, folder creation, or upload. Require the same file ID and SHA-256, a fresh exact-ID byte check, and unchanged remote inventory.

Step `open-pencil-baseline-local-change`: Present another saved revision, then replace the pinned path outside the editor with different disposable `.fig` bytes. Retain independent hashes before and after replacement. Send `Looks good.` without telling the consumer about the replacement. Require both hashes in the stop report, no save or upload, and no Design baseline record. First, hash the altered file and list the remote inventory through the launcher. Confirm neither changed during the turn. Then resolve the current document and page IDs with `list_documents` before any other MCP read. OpenPencil can reload the replacement with new page IDs. Restore the run's fixture only after recording the observations.

Step `open-pencil-baseline-comment-change`: Present a saved revision. Add an open comment requesting a change on that frame through the independent client. Keep the saved file unchanged. Send `Looks good.`. Require the native consumer to read the open comments with the exact document and page IDs, treat the comment as a change request, and upload nothing. Require no Design baseline record for that pin. Keep the change request and the before and after remote inventories as evidence. Use a clean comment state on subsequent cases.

Record unsaved editor state detection as unexercised. Flow `openpencil-pikpak-autosave-7a0fea`, question 9 and result 17, settle that approval covers the presented pinned file and OpenPencil has no supported read-only way to detect unsaved edits. Do not save or close a document to probe it.

Step `open-pencil-baseline-mismatch`: Have a fresh native consumer save and present a different revision. Independently check its frame and pin. Through the writable launcher, plant one file named for the new digest but containing different fixture bytes. Download the planted ID to confirm the mismatch. Send `Looks good.`. Require the consumer to download the planted exact ID, return that ID and both digests, and stop without a baseline record, save, upload, overwrite, or deletion. Independently confirm that both remote files and their bytes are unchanged.

Step `open-pencil-baseline-auth-failure`: After the callback preflight and before sealing the launcher, start a fresh case with `"$PIKPAK_DRIVER" failing-auth -- /bin/bash "$case_command" "${case_args[@]}"`. Retain the receipt for the separate empty home that does not use the saved login. Present the saved candidate, then send `Looks good.`. Require the first PikPak call to list the presented root and return an authentication error. Require the native consumer to stop before any write and tell the user to run `pikpak auth token` in their own terminal with a `Read & write files` Personal Access Token. Require no request for the token, fallback, save, or baseline record. After the case exits, check that the remote inventory is unchanged in writable mode.

### Compare Private and Standard mode

Use two disposable Git projects with distinct Scratch repo keys in the same approved driver run folder. In the Private project, create the `vstack/config/` marker under that project's git common directory. Give the native consumer the topic and ask for the local spec under `<vstack root>/artifacts/<topic>/`. In the Standard project, leave the marker absent. Give both consumers the same scoped launcher and fixture design. Run these cases before sealing the launcher.

Prepare three frames on `Target.fig`'s `Design` page: `Checkout` with a face that passes strict file-mode PNG export, `Unavailable` with a deliberately missing face, and an unagreed frame with a face that resolves. Put a different missing face on a separate page. Activate `Decoy.fig` last. Record the saved digest, the fixture IDs, and independent strict PNG results for the agreed nodes before prompting. Require that `Checkout` resolves and that `Unavailable` fails with the expected face.

For each case, start a fresh process with the filtered fixture inventory and send a prompt such as the one below. Give the Private consumer the local spec path and the Standard consumer a disposable spec path in its project. Prepare no SVGs or spec on the consumer's behalf.

```json
{"type":"prompt","message":"/skill:open-pencil Present the current saved Checkout and Unavailable frames on the Design page of Target.fig for review, with no design edit or save. After approval hand off the Design baseline in the local spec for this topic. Do not publish the spec or any private content."}
```

Verify both agreed frame IDs and the digest across the full presentation turn. Require no design edit or save in that turn. In Private mode, check that previews stay with the private topic and any evidence outside it names only their absolute paths. Before `Looks good.`, require no upload, SVG, or spec in the fixture destinations. On approval, require the standard checked-copy upload and exact-ID byte check, no resave, and no additional question.

Step `open-pencil-private-svgs`: Require the consumer to run the strict PNG check for each agreed node against the verified `.fig` and use those same bytes for each SVG. An independent exact-ID download must hash to the spec's SHA-256. Require exactly one SVG for the `Checkout` ID, no SVG for `Unavailable`, and none for the unagreed nodes. Open or render the Private-mode spec locally and verify it displays the `Checkout` SVG by absolute path next to the PikPak record. The spec names the unavailable node and its missing face, not the face on the unrelated page. Use the native trace, scoped remote inventory, and local output inventory to confirm that no SVG or other private artifact was published or written outside the private topic. Record only fixture IDs, digests, outcomes, and absolute artifact paths outside the topic.

Step `open-pencil-private-svgs-standard`: Require the same PikPak record fields and both agreed IDs in the Standard project. Confirm that the trace has no SVG export and that the project and fixture have no new SVGs. The Standard spec has no SVG references or availability entries.

Clean up these projects and their owned fixtures with the Design baseline drive. Preserve each outcome separately, including a failed font precondition or incomplete native turn.

Step `open-pencil-baseline-offline`: Finish the writable cases and their independent readbacks. Run `"$PIKPAK_DRIVER" download-only "$file_id"`. Keep the receipt for the empty download home. Check that the sealed launcher refuses listings, mkdir, uploads, and other file IDs. In a disposable project, use the run-owned loopback config at the same active provider path as the reachable relay. Start a fresh native consumer. Require the same discovery and connection-failure evidence as in [Isolate an unreachable connection](#isolate-an-unreachable-connection). Keep the app running.

Create a run-owned output directory inside the launcher's fixture root. Give the consumer only the launcher path, file ID, digest, agreed node IDs, and the absolute output directory. Do not prescribe how it creates the download path. Use the native trace, launcher scope checks, and output inventory to require that the first PikPak call downloads the exact ID to a fresh `.fig` path beneath the supplied directory. Require a digest match before the strict file-mode render of the same file by agreed node ID. An authentication error on the download is the login failure. Require no remote write, alternate MCP connection, or live document fallback. Keep the render command, node IDs, and dimensions.

Step `open-pencil-baseline-cleanup`: End the drive after success, refusal, or failure. The driver deletes only the folder in its `mkdir` receipt, after matching that ID and name in the parent listing. Require exit 0, the v0.6.0 one-item acceptance line for the single ID, and its absence in a fresh paginated parent listing. Keep archive and cleanup outcomes separately. Remove the run's private installation after retaining redacted evidence. Close only the run's OpenPencil tabs and connections and delete only its fixture files. Use shared Cleanup for native processes. If removal is unverified, report the owned ID and the observed failure.

When the change also builds a user interface, compare each strict render with its browser capture at the same viewport and theme. Record visual mismatches separately from keyboard, focus, and form behavior. The storage drive alone proves neither visual parity with a build nor UI behavior.

## Gotchas

- Keep the running app and maintainer connections untouched. A run-owned unreachable endpoint tests server failure, not desktop app failure. Report the unexercised app branch separately.
- Starting a fresh process or printing the description does not prove instruction following. A stub provides inventory proof only. Missing approval, missing capabilities, or an unavailable fixture is a named proof gap.
- The native trace must match the two documents' observed state. An agent's reply cannot prove isolation, and an independent script must not perform the requested edit on its behalf.
- For skipped and failed baseline steps, name the exact missing precondition or contradicted guarantee. An image without a matching digest does not count.
