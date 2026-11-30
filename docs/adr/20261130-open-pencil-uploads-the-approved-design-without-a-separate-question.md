# open-pencil uploads the approved design without a separate question

The user chose this in the grill of the Flow `openpencil-pikpak-autosave` on 2026-11-30. Any OpenPencil design the user approves is the Design baseline. There is no separate request to create one. When the user approves a design in words or in a grill answer, the open-pencil Utility uploads the saved `.fig` to PikPak and reports the record for the spec. It asks no agreement or transfer question. The upload goes to the PikPak folder `vstack/<repo key>`, named by the same repo key as the project's Scratch dir. The Utility creates that folder on the first upload and finds it by name afterwards. The official PikPak CLI uses the Personal Access Token the user saved once with `pikpak auth token` in their own terminal. Before uploading, the Utility checks `pikpak auth status` and stops if it fails. In Private mode, the spec also shows SVG exports of the agreed frames beside the PikPak record.

This amends [ADR 20261126-the-open-pencil-utility-hands-over-a-design-baseline-kept-in-pikpak](20261126-the-open-pencil-utility-hands-over-a-design-baseline-kept-in-pikpak.md). It replaces that ADR's agreement question, its rule that there is no default folder, and its ban on a saved CLI login. Uploads stay create-only, named by SHA-256, and checked by downloading the exact file ID. implement and Verify still fetch by file ID and check the hash.

## Considered Options

- **Upload every save**: rejected. The user wants an upload only once the design is agreed, so unreviewed drafts never become a baseline.
- **An extension hook on OpenPencil's save tool**: rejected. It cannot see agreement, and it would split the PikPak rules between the extension and the skill.
- **Upload when the design is finished, before the user replies**: rejected. A draft the user never reviewed could become the baseline a spec builds on.
- **A vstack wrapper that reads a fixed token file**: rejected. The CLI's own saved token needs no vstack code, and the agent never handles the token.

## Consequences

- Verify's PikPak launcher keeps its empty, isolated CLI homes and its token file, so the saved login does not affect Verify's proof.
- Any process running as the user can use the saved CLI login.
- A design that changes after upload needs another approval. That approval uploads a new `<sha256>.fig`, and earlier files stay.
