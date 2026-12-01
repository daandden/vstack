# Check the PikPak login

For ordinary upload and fetch, use the official PikPak CLI with the `Read & write files` Personal Access Token the user saved in their own terminal. The open-pencil Verify recipe's own proof uses its isolated launcher instead of the user's saved login. Follow that recipe for proof credentials and allowed commands.

In ordinary use, check whether `PIKPAK_TOKEN` is set without printing its value. If it is set, stop. Report that the variable overrides the saved CLI token and must be unset in the session before proceeding.

Before each ordinary PikPak storage operation, including each page request, run `pikpak auth status`. Proceed only if it confirms an authenticated session. If the check fails, report the failing step and any known IDs. Tell the user to run `pikpak auth token` in their own terminal with a `Read & write files` Personal Access Token. Do not request the token, pass it as an argument, log it, or set `PIKPAK_TOKEN`.
