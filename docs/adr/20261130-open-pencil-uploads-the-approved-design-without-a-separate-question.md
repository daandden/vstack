# open-pencil uploads the approved design without a separate question

> Amended by [ADR 20261209-verify-uses-the-saved-pikpak-cli-login](20261209-verify-uses-the-saved-pikpak-cli-login.md). Verify's launcher now uses the user's saved PikPak CLI login. The failing-login case stays isolated.

The user chose this in the grill of the Flow `openpencil-pikpak-autosave` on 2026-11-30. Approval in words or in a grill answer covers only the presented, pinned `.fig` bytes. Those bytes are the Design baseline. The open-pencil Utility uploads them to PikPak and reports the record for the spec without a separate agreement or transfer question. The upload goes to the PikPak folder `vstack/<repo key>`, named by the same repo key as the project's Scratch dir. The Utility creates that folder on the first upload and finds it by name afterwards. The official PikPak CLI uses the Personal Access Token the user saved once with `pikpak auth token` in their own terminal. Only a spec that is itself a Private-mode artifact displays SVG exports of the agreed frames beside the PikPak record.

In Flow question 11, the user dropped the separate login probe because PikPak v0.6.0 returns HTTP 401 from `pikpak auth status` with valid Personal Access Tokens. The root listing for an ordinary upload and the exact-ID download for an ordinary fetch are the first PikPak calls. If that read returns an authentication error, the Utility stops before any write, reports the failing step and any known IDs, and tells the user to run `pikpak auth token` in their own terminal with a `Read & write files` Personal Access Token.

This amends [ADR 20261126-the-open-pencil-utility-hands-over-a-design-baseline-kept-in-pikpak](20261126-the-open-pencil-utility-hands-over-a-design-baseline-kept-in-pikpak.md). It replaces that ADR's agreement question, its rule that there is no default folder, and its ban on a saved CLI login. Uploads stay create-only, named by SHA-256, and checked by downloading the exact file ID. implement and Verify still fetch by file ID and check the hash.

## Considered options

- **Upload every save**: rejected. The user wants an upload only once the design is agreed, so unreviewed drafts never become a baseline.
- **An extension hook on OpenPencil's save tool**: rejected. It cannot see agreement, and it would split the PikPak rules between the extension and the skill.
- **Upload when the design is finished, before the user replies**: rejected. A draft the user never reviewed could become the baseline a spec builds on.
- **A vstack wrapper that reads a fixed token file**: rejected. The CLI's own saved token needs no vstack code, and the agent never handles the token.
- **Keep `pikpak auth status` with a password login**: rejected. This would replace the agreed Personal Access Token with a password login just to run a separate probe.

## Consequences

- Verify's PikPak launcher keeps its empty, isolated CLI homes and its token file, so the saved login does not affect Verify's proof.
- Any process running as the user can use the saved CLI login.
- A design that changes after upload needs another approval. That approval uploads a new `<sha256>.fig`, and earlier files stay.
