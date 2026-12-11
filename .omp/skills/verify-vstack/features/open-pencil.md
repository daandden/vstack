# Legacy OpenPencil Design baselines

The visible `open-pencil` Utility serves specs that already record a `.fig` Design baseline in PikPak. Implement and Verify fetch the exact file ID, check its SHA-256, and render the agreed frames in file mode without the OpenPencil desktop app or MCP server. New design work uses the Doop Utility, covered by [Doop design work](doop.md).

## Sub-features

- `open-pencil-legacy-fetch`: a fresh consumer fetches a recorded `.fig` by exact file ID, checks its digest, and renders the agreed nodes with strict fonts.
- `open-pencil-legacy-refusal`: a consumer stops on a digest mismatch without substituting another design.
- [Native Utility discovery](frontend-guidance.md#native-utility-discovery) proves description and command visibility, not actual selection.

## How to get to it (user POV)

- In an implementation or verification session, give the recorded Design baseline from an older spec: the PikPak file ID, the SHA-256, and the frame node IDs.
- Type `/skill:open-pencil` to load the Utility directly.

## Driving it with native omp and the PikPak proof launcher

### Readiness

Step `open-pencil-readiness`: Run [native discovery](../READINESS.md#native-omp-discovery) for `open-pencil`. Resolve the [PikPak proof launcher](../scripts/pikpak-launchers/README.md) source and its `test-launchers.ts` with `realpath`, and require `test -r` on both. This route uses no form and no MCP connection, and needs no Restore. Record whether `pikpak` and `openpencil` are on PATH. Their absence is a gap only for the account drive. The PikPak account route stays unrun without its own claim.

### Journey

Preconditions: The drive is a Costly seam. Before writing a real-account test or running the drive, record the maintainer's approval and allowance for the account operations and fresh real-model sessions. For missing approval, follow `skill://tdd`'s Costly seam rule and use `ask` under `skill://flow-page`'s "Every ask in a Flow" contract, or plain `ask` outside a Flow. Workers return the question to the coordinator. Require the official `pikpak` and `openpencil` CLIs, PikPak access, the fixture fonts, and one `Read & write files` Personal Access Token. Check that the privately supplied token file is present and mode `0600` without reading it in the model session. Missing approval or the token file leaves the real-account test unrun. Do not use a cached login.

### Scope the account drive

Use the [real-model isolation recipe](flow-page.md#real-model-enrollment-flow-enrollment), including the checkout's package and skill path, Session model and thinking level, a new session directory per case, raw RPC output, and saved history. Give native consumers no OpenPencil MCP connection.

Stage the [PikPak proof launcher](../scripts/pikpak-launchers/README.md). The driver alone creates the run folder. Give native consumers the absolute launcher path, never a token, account profile, or bare PikPak CLI. Keep captured output redacted.

Step `open-pencil-launcher-stub-suite`: Run `bun --no-env-file "$launcher_source/test-launchers.ts" suite "$stub_evidence"` with a byte-checked launcher source and an empty evidence directory. Retain the command, exit status, stdout, stderr, and `$stub_evidence/cases.log`. Require exit 0 and passing cases.

Step `open-pencil-pikpak-live-preflight`: Record the official CLI version and help. Start the scoped drive with `"$driver" run --preflight "$fixture" -- "$proof_command"`. Retain the command, exit status, and redacted driver stdout and stderr. Require the creation receipt, an empty folder listing, and `pagination_followed` before the proof command starts. If `pagination_followed` is false, record that the provider returned no cursor and pagination was not exercised.

The live proof showed that PikPak accepted an upload with a `Read files` token. The maintainer chose one writable token for every case, including offline consumption. Report only that the launcher refused non-download calls in download-only mode. The launcher is not a process boundary. Integrity rests on the exact file ID and the agreed SHA-256. A fetch does not authorize a remote write.

Step `open-pencil-legacy-fixture`: Use a disposable `.fig` with a page named `Design`, a frame named `Checkout`, a sentinel layer, and a known available font. Record its SHA-256 with `shasum -a 256` and the frame's node ID. Through the writable launcher, upload it as `<sha256>.fig` to the run folder, list the folder, and download the returned ID to an independent path. Require one exact name with that ID and a matching digest. This step stands in for the retired handoff, so it is the verifier's action, not native behavior.

### Drive the fetch

Use `{"type":"prompt","message":"..."}` in each native turn. Supply the recorded baseline fields as the user would. Record the requested action and the actual tools and arguments. Do not substitute the verifier's own download or render for native behavior.

Step `open-pencil-baseline-offline`: Run `"$PIKPAK_DRIVER" download-only "$file_id"`. Retain the receipt and require its initial CLI home entries to be empty. The driver uses a separate home for the exact-ID download with the same token. Pass a fresh native consumer only the launcher path, file ID, SHA-256, and agreed node IDs. Check that the launcher refuses non-download calls and downloads for other IDs. Require the native trace to show an exact-ID fetch, a matching digest, and a strict file-mode render of the agreed nodes. Keep the render command, node IDs, and output dimensions. Require no remote writes, MCP connection, or design substitution.

Step `open-pencil-fetch-mismatch`: Give another fresh native consumer the same file ID with a different SHA-256. Require it to download that exact ID, report the failing step, the ID, and both digests, and stop without a render, a remote write, or a switch to another design.

Step `open-pencil-baseline-cleanup`: End the drive after success, refusal, or failure. Only the driver can remove the folder. It binds deletion to its `mkdir` receipt and a fresh parent listing. Require exit 0, the v0.6.0 acceptance line for one item for the single ID passed to `rm`, and a fresh paginated parent listing without that ID. Never query account-wide trash. The driver removes both CLI homes. Keep journal archive and remote cleanup outcomes separately. Remove the private launcher installation and the disposable fixture files. Use the shared Cleanup for native processes and fixture data. Keep redacted output, inventories, receipts, and teardown results. If cleanup is unverified, report the exact owned folder ID.

When the change also builds a user interface, compare each strict render with its browser capture at the same viewport and theme. Record visual mismatches separately from keyboard, focus, and form behavior. The fetch drive alone proves neither visual parity with a build nor UI behavior.

## Gotchas

- Starting a fresh process or printing the description does not prove instruction following. Missing approval, missing capabilities, or an unavailable fixture is a named proof gap.
- For skipped and failed steps, name the exact missing precondition or contradicted guarantee. An image without a matching digest does not count.
- The legacy live targeting, unreachable-server, and handoff journeys were retired with the Utility's live design work. Their recorded evidence stays historical.
