# Run the PikPak proof

The driver creates one uniquely named folder in the PikPak root. It records the folder ID, name, and parent from the `mkdir` response in `runtime/folder-receipt.json`. The remove request accepts no ID. Before calling `rm`, the driver checks that the parent listing contains the recorded ID and name. It calls `rm` with that ID alone, then checks exit status, one-item acceptance, and absence from a fresh paginated parent listing. It never lists account-wide trash or prints the parent inventory. The consumer launcher cannot create or remove a folder.

## Stage the launcher

1. Record approval for the account operations and fresh native sessions, including reading the root parent for cleanup verification. If approval is missing, follow `skill://tdd`'s Costly seam rule. Use `ask` under `skill://flow-page`'s "Every ask in a Flow" contract, or plain `ask` outside a Flow. Workers return the question to the coordinator. Do not start the live drive without approval. Create a private run directory separate from the checkout and captured evidence. Copy `driver`, `scope.ts`, and `pikpak-rw` into it. Check that the copies match the source bytes and contain no NULs. Keep the directory writable only by the trusted driver operator.
2. Create a mode `0700` directory named `private` next to the launcher. Link `private/pikpak-cli` to the absolute path of the official PikPak CLI v0.6.0.
3. Start the driver with the maintainer's normal `HOME`. The driver selects `$HOME/.pikpak` unless you link `private/pikpak-dir` to another existing login directory. Keep the login outside the installation and the fixture. Check that the maintainer's session is active and that `.credentials.json` and `.device.json` are each owned by the operator and have mode `0600`. Inspect metadata only. Do not read, print, copy, or hash either file. Allow Bun on the trusted launcher `PATH`.
4. Create a separate disposable fixture directory. For live OpenPencil saves, use a directory within the approved editor root. Pass the directory's canonical path. The launcher rejects paths outside that directory, including traversal and escaping symlinks. It accepts regular single-link `.fig` uploads and new `.fig` download destinations with no existing `.part` sibling. Make the handoff copy in a private subdirectory of the fixture and verify its SHA-256 before uploading only that copy.

## Run the native cases

```sh
/path/to/install/driver run --preflight /path/to/fixture -- /path/to/trusted-proof-command
```

The proof command runs after the driver confirms the new folder is empty. It receives `PIKPAK_RUN_FOLDER_ID`, `PIKPAK_FIXTURE_DIR`, `PIKPAK_RW`, `PIKPAK_DRIVER`, and `PIKPAK_STATE`. Give each native consumer only the absolute `PIKPAK_RW` launcher path and the relevant fixture details. For file-mode consumption, request only the exact-ID download and local checks.

Before starting the file-mode consumer, finish the handoff and all writable checks. Run `"$PIKPAK_DRIVER" download-only "$file_id"` and retain the receipt for that ID. The launcher then accepts only downloads of that ID to a new `.fig` destination in the fixture directory. It uses the same login and refuses other calls before the CLI starts. The driver can still perform receipt-bound cleanup.

The launcher accepts `ls ID [-t CURSOR] -F json`, `get ID -F json`, `upload PATH -p ID -n NAME -w -F json`, and `download ID -o PATH`. The `ls` cursor must come from an in-scope listing. A completed upload registers its file ID before returning so the consumer can download it by exact ID. A listing registers only file entries whose `parent_id` matches the owned folder.

The official CLI uses the maintainer's logged-in session, which can reach the whole account. The launcher scope is a procedure, not isolation from other same-user processes. The driver passes only the selected login directory as `PIKPAK_DIR`, with no token, profile, or credential-file overrides. It never runs CLI authentication commands. It keeps the CLI working directory and temporary files under `runtime`, disables CLI diagnostic logging, update checks, and skill sync, and redacts credential-like values from CLI stdout and stderr.

The driver archives `runtime/state.jsonl` to `last-state.jsonl` and removes only the run's `runtime` directory after the proof command ends. The driver does not write to or remove the login directory. It attempts receipt-bound remote cleanup even if the archive fails. Retain both outcomes, then remove the private installation. If cleanup fails, preserve the report and exact owned folder ID. The driver cannot clean up after `SIGKILL` or identify a folder if creation succeeded on the server but returned no usable receipt.

## Confirm the live CLI contract

- Record the installed CLI version and help before account operations. With `--preflight`, the driver requests a root page limited to one item and follows the next cursor if present. It never prints the root inventory. If no cursor is returned, record that pagination was not exercised.
- v0.6.0 prints `Move-to-trash request accepted for 1 items` with recovery instructions even with `-F json`. Keep that line with the driver result for the single ID passed to `rm`. Exit 0, one-item acceptance, and absence from a fresh parent listing are all required. Do not query account-wide trash.
- The stub suite does not establish live provider behavior or native model instruction following.

Run the stub suite with `bun --no-env-file test-launchers.ts suite /absolute/path/to/empty-evidence-dir`. It uses a separate installation, disposable fake login directories, and `stub-pikpak`. It checks login selection and absence of inherited overrides, scoped refusals, redaction, and preservation of the fake login directories through driver teardown. Keep `cases.log`.
