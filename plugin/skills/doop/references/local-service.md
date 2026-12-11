# Check and update the local Doop service

`scripts/doop-service.ts` owns where local Doop lives, its release rules, and its launchd job `design.doop.local`. It installs nothing. vstack keeps no config file for Doop. The job's plist records the install.

```sh
bun "$(realpath skill://doop/scripts/doop-service.ts)" check [--plist <path> | --dir <install dir>] [--json]
bun "$(realpath skill://doop/scripts/doop-service.ts)" update [--plist <path> | --dir <install dir>] [--json]
```

`--dir` uses `<dir>/.doop-local/design.doop.local.plist`. Without either flag, both commands use the loaded job. The plist's `WorkingDirectory` is the install, and its `--env-file=` argument names the env file that holds Doop's auth secret.

## Check

Check only reads. It reports one state, exits 0 for every state, and exits 2 for a usage error:

| State | Meaning |
|---|---|
| `running` | The job is loaded from this plist and has a pid. |
| `stopped` | The plist exists but its job is not running from it. This covers an unloaded job, with `launchctl bootstrap gui/<uid> <plist>` as the remedy. It also covers a job loaded with no pid, with `launchctl kickstart -k`, and a job loaded from another plist, with `launchctl bootout` and then `bootstrap`. |
| `missing` | Nothing is at the given path, or the plist's install is not a git checkout. |
| `not-found` | No path was given and no job is loaded. The remedy is to pass `--plist`. |
| `not-supported` | `launchctl` or `plutil` is absent, or the plist runs Docker. |

When it finds the install, check also reports whether HEAD sits at a stable `vX.Y.Z` tag and the newest stable tag on origin. It reads origin with `git ls-remote`, so the checkout's refs stay unchanged. A read that takes longer than 10 seconds leaves the latest release unknown. Desktop, iOS, and prerelease tags are not releases. When Doop runs, check reports whether every listener address is loopback and whether `/healthz` answers `{"ok":true}`. It never restarts Doop, changes the checkout, or reads the env file. `--json` prints one object with `state`, `plist`, `dir`, `problems`, and `remedy`, plus `release` for a found install and `listener` and `health` while running.

## Update

Run update only after the user approves it. Ask through `ask` under `skill://flow-page`'s "Every ask in a Flow" contract, or plain `ask` outside a Flow. Return the question to the coordinator when delegated. Update restarts a running Doop or starts a stopped one.

Update refuses a missing, not-found, or not-supported install, a loaded job from another plist, tracked changes, a tracked file marked assume-unchanged, a missing env file, and an env file that sets `DATABASE_URL` or `BUCKET`. `git status` cannot show edits to an assume-unchanged file, and switching releases could overwrite them. Update leaves the flag for the user to clear. With `DATABASE_URL` or `BUCKET` set, Doop keeps its database or uploads outside `<install>/data`, and the backup would miss them. It also refuses a `DOOP_BACKUP_DIR` inside the install, a HEAD without a stable tag, a missing stable tag on origin, and a downgrade. At the newest tag it leaves a healthy Doop alone and starts a stopped one. Otherwise it runs these steps in order:

1. Fetch the newest stable tag. A fetch failure exits non-zero with Doop untouched.
2. Stop the job if it is loaded.
3. Back up `<install>/data` and the env file to `${DOOP_BACKUP_DIR:-$HOME/.local/share/doop-backups}/doop-<release>-<unique>/state.tar.gz`.
4. Switch the checkout to the tag, run `bun install --frozen-lockfile` and `bun run build`, start the job from the plist, and wait for `/healthz`.

A failure after the backup names the backup. If switching, installing, building, or starting the new release fails, update switches back to the previous release and rebuilds it before starting Doop. A restart counts as successful only when `/healthz` passes. If recovery fails, update prints the remaining commands and does not leave an unhealthy job running if it can stop it.

The script supersedes a hand-installed `.doop-local/update.sh`. Removing that copy is the user's action.
