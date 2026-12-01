# Use the saved PikPak token

For ordinary upload and fetch, use the official PikPak CLI with the `Read & write files` Personal Access Token the user saved in their own terminal. The open-pencil Verify recipe's own proof uses its isolated launcher instead of the user's saved login. Follow that recipe for proof credentials and allowed commands.

In ordinary use, check whether `PIKPAK_TOKEN` is set without printing its value. If it is set, stop. Report that the variable overrides the saved CLI token and must be unset in the session before proceeding.

Start with the storage read, not a separate login probe. For an upload, list the account root to find `vstack`. For a fetch, download by exact file ID.

If the first read returns an authentication error, stop before any write. Report the failing step and any known IDs. Tell the user to run `pikpak auth token` in their own terminal with a `Read & write files` Personal Access Token.

Never request the token, pass it as an argument, log it, or set `PIKPAK_TOKEN`.
