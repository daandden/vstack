# OpenPencil approval upload handoff (#670)

Delivery stopped at the user's request. This branch is for preservation. It has no accepted Verifier Verdict, and this run did not open or merge a pull request.

## Implemented

- Plain-word approval of the presented Design baseline authorizes upload or reuse in PikPak without a second question. The Utility checks the pinned SHA-256 and downloads by exact file ID to verify the bytes. Changed bytes and open change requests block the old baseline. Only Private-mode specs can include SVGs.
- The scoped Verify launcher uses the operator's saved PikPak CLI login. The failed-login case stays isolated. Teardown waits for the receipt-bound folder to leave the parent listing after the trash request.
- Checkout preparation skips undeclared ignored files at creation. The clean-wt fixture disables background Git maintenance for its seed commit.

## Observed

- The product head `bc13f03d`, based on `c6d203b5`, passed the full suite in an earlier attempt. That attempt did not establish all required live proof. The approved saved login worked for upload, reuse, mismatch, and cloud teardown in an earlier run.
- OpenPencil 0.18 requires a grant for each file. On the final attempt, the Verifier generated two disposable files and opened them through the desktop app. The filtered relay listed exactly those files, saved an edit to the granted Target path, and exited with no remaining processes. The offline smoke and all 139 launcher stub cases passed.
- The user requested a stop while the final suite was running. The observer recorded a stop at 880 seconds and no surviving suite processes. This is a cancellation, not a suite pass. Paid native model sessions and the PikPak drive did not start in this attempt.
- Shared local cleanup passed. The Verifier's checkouts were retained at the user's request.

## Still needed before shipping

An independent Verifier must complete all 21 required steps in one accepted run, including the full suite and the live OpenPencil and PikPak cases. Use the observed per-file grant route for disposable fixtures instead of giving new paths to MCP `create_document`. Do not treat earlier results as proof for an unrun step.

The detailed evidence stays in local Scratch. See run `670-r1` on Flow `openpencil-pikpak-autosave-7a0fea`, final Verifier `PrimitiveRooster`, for the fixture gates, suite stop, and teardown record. The approved global MCP server update to 0.18.0 and MCP root setting remain in place. This handoff does not change those settings.
