# Run the PikPak proof

The driver creates one uniquely named folder in the PikPak root. That run folder is the root presented to the consumer. The driver records its ID, name, and parent in `runtime/folder-receipt.json`. For cleanup, the driver matches the ID and name in the real parent listing, passes only the recorded ID to `rm`, and checks one-item acceptance and absence in a fresh paginated listing. The driver never prints the real root inventory or visits another folder. The consumer cannot remove folders.

## Stage the launcher

1. Record approval for the account operations and fresh native sessions, including reading the root parent for cleanup verification. If approval is missing, follow `skill://tdd`'s Costly seam rule. Use `ask` under `skill://flow-page`'s "Every ask in a Flow" contract, or plain `ask` outside a Flow. Workers return the question to the coordinator. Do not start the live drive without approval. Create a private run directory separate from the checkout and captured evidence. Copy `driver`, `scope.ts`, and `pikpak-rw` into it. Check that the copies match the source bytes and contain no NULs. Keep the directory writable only by the trusted driver operator.
2. Create a mode `0700` directory named `private` next to the launcher. Link `private/pikpak-cli` to the official PikPak CLI v0.6.0 binary by absolute path. Link `private/pikpak-home` to your saved PikPak CLI folder, normally `$HOME/.pikpak`. Keep that folder outside the installation, fixture, and captured evidence. Do not copy the login files.
3. Check ownership and modes without opening the login files. The saved folder must belong to you and have mode `0700`. It must contain `.credentials.json` or `.pat.json`. Each of those files that exists must be a regular file you own, with mode `0600`. The CLI can refresh the saved login in place. Allow Bun on the trusted launcher `PATH`. Call the launcher by absolute path.
4. Create a separate disposable fixture directory. For live OpenPencil saves, use a directory within the approved editor root. Pass the directory's canonical path. The launcher rejects paths outside that directory, including traversal and escaping symlinks. It accepts regular single-link `.fig` uploads and new `.fig` download destinations with no existing `.part` sibling. Make the handoff copy in a private subdirectory of the fixture and verify its SHA-256 before uploading only that copy.

## Run the native cases

```sh
/path/to/install/driver run --preflight /path/to/fixture -- /path/to/trusted-proof-command
```

The proof command runs after the driver confirms the new folder is empty. It receives `PIKPAK_RUN_FOLDER_ID`, `PIKPAK_FIXTURE_DIR`, `PIKPAK_RW`, `PIKPAK_DRIVER`, and `PIKPAK_STATE`, without `PIKPAK_TOKEN`. Give each native consumer only the absolute `PIKPAK_RW` launcher path and the relevant fixture details. For file-mode consumption, request only the exact-ID download and local checks.

### Writable mode

Use these commands through `PIKPAK_RW`:

| Command | Scope |
| --- | --- |
| `ls [ID] [-t CURSOR] -F json` | List the presented root when `ID` is absent. Otherwise list an owned folder. An issued cursor works only in the parent that issued it. |
| `mkdir NAME [-p ID] -F json` | Create a folder in the presented root or the named owned parent. The CLI receipt must give a new ID and the requested name. A paginated listing of the expected parent must confirm that ID, name, `kind` of `folder`, and `parent_id`. A listing alone does not register a folder. |
| `get ID -F json` | Read metadata for a registered file ID. |
| `upload PATH -p ID -n NAME -w -F json` | Upload a fixture `.fig` with a SHA-256 filename to an owned folder. A completed receipt registers the file ID. |
| `download ID -o PATH` | Download a registered file ID to a new fixture `.fig` path. |

A scoped listing also registers files whose `parent_id` matches the listed folder. For root aliases, the launcher passes the driver's run-folder ID to the CLI. The consumer cannot list or create directly in the real account root.

### Failing auth

Run `"$PIKPAK_DRIVER" failing-auth -- "$case_command"` while writable. Give the trusted case command the launcher path and fixture details it needs. The driver starts an empty `runtime/failing-auth-home`. The launcher allows only an unpaginated presented-root listing. That read uses the empty home and a generated invalid `PIKPAK_TOKEN`, without touching the saved login. The CLI returns the authentication error, and the launcher redacts the generated token. The launcher refuses all writes before the CLI starts. After the command exits, the driver removes the failing-auth home and returns the launcher to writable mode.

### Download-only mode

Complete the writable cases before running `"$PIKPAK_DRIVER" download-only "$file_id"`. Retain the receipt for the empty initial CLI home. The sealed launcher accepts only downloads of the bound ID to a new in-fixture `.fig` path. The exact-ID download is the consumer's first read. An authentication error on that read is the login failure. The driver can still perform receipt-bound cleanup.

Writable and driver commands use `runtime/rw-home`. The sealed consumer uses `runtime/download-home`. Both homes start empty. The launcher sets `HOME`, `XDG_CONFIG_HOME`, `TMPDIR`, and the working directory to the run home. It sets `PIKPAK_DIR` and the CLI's login file paths to the saved folder, without `PIKPAK_TOKEN`. Only the CLI child receives those paths. The launcher disables diagnostic logging, update checks, and skill sync.

The driver archives `runtime/state.jsonl` to `last-state.jsonl` and removes the runtime directories when the proof command ends. It attempts receipt-bound remote cleanup even if the archive fails. Retain both outcomes, then remove the private installation. If cleanup fails, preserve the report and exact owned folder ID. The driver cannot clean up after `SIGKILL` or identify a folder when the server creates it without returning a usable receipt.

## Confirm the live CLI contract

- Record the installed CLI version and help before account operations. With `--preflight`, the driver requests a root page limited to one item and follows the next cursor if present. It never prints the root inventory. If no cursor is returned, record that pagination was not exercised.
- v0.6.0 prints `Move-to-trash request accepted for 1 items` with recovery instructions even with `-F json`. Keep that line with the driver result for the single ID passed to `rm`. Exit 0, one-item acceptance, and absence from a fresh parent listing are all required. Do not query account-wide trash.
- The launcher is a scoped procedure, not isolation from other same-user processes. The stub suite does not establish live provider behavior or native model instruction following.

Run the stub suite with `bun --no-env-file test-launchers.ts suite /absolute/path/to/empty-evidence-dir`. It uses a separate installation with a fake saved login and `stub-pikpak`. It saves `cases.log` and removes the fake saved login after collecting evidence.
