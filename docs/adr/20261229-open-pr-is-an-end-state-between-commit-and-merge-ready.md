# Open PR is an End state between commit and merge-ready

A run could stop at a verified commit or drive a PR until it could merge. A user who wanted the PR and planned to handle its checks and reviews had no End state to ask for, and "open a PR" settled merge-ready. Open PR is now a fourth End state, stored as `open-pr`, in the order commit, open-pr, merge-ready, shipped. The run opens a ready PR for independently verified work, reads it back, and stops without waiting for checks, reviews, or conflicts. Words that only ask for a PR now settle open-pr.

## Considered Options

- Keep three End states and add a switch that pauses a merge-ready run after its PR opens. The saved list stays unchanged, but merge-ready gets two meanings, every reader must check two values, and the Flow page shows a paused run as unfinished.
- Keep "open a PR" as merge-ready. The user gets a PR that can merge, but must name the new End state exactly to stop earlier.
- Name it PR opened, stored as `pr-opened`. It reads as a finished condition, like merge-ready and shipped. The user chose Open PR, the words people type, and accepted that `open-pr` is also the name of the skill that creates the PR.

## Consequences

- [ADR 0043](0043-an-independent-verifier-owns-final-proof-at-every-end-state.md) still applies. The accepted Verdict must match the opened PR's current patch before the run reports open-pr as reached. The PR body cites the Verdict, and this End state posts no separate PR comment. If the Code host cannot edit a PR, a body that cites older proof is a reported gap, not a blocker.
- open-pr needs only Code host operations, as [ADR 0020](0020-the-code-host-is-its-own-config-with-a-per-repo-operation-map.md) has each End state name its own. A repo without `ci.md` can now reach it, which amends [ADR 0034](0034-the-ci-service-is-its-own-config.md). A run there that asks for merge-ready or shipped stops at the opened PR and names the missing config. A configured MCP server that is unreachable still means commit only, as [ADR 0035](0035-an-mcp-config-names-the-server-project-facts-and-pins.md) says.
- A project can save open-pr as its default End state under [ADR 0038](0038-a-project-default-end-state-replaces-the-per-run-question.md). Setup's recommendations and the Headless rule stay unchanged.
- An open PR with failing or pending checks still counts as reached. The report says that the run did not wait for checks or reviews.
