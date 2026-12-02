# Upload an approved Design baseline

If any step required for the Design baseline record fails, stop further PikPak writes. Report the failing step, completed PikPak writes, and all known IDs. Keep the local save and return no Design baseline record. PikPak writes are create-only. Leave existing and newly created remote items in place. Never overwrite, rename, or delete remote items, even to roll back a handoff.

## Present the saved revision

Make the design edits yourself. The user requests changes in words or through canvas comments.

1. If you made an authorized design edit, save it using the [live targeting and save rules](../SKILL.md). Otherwise, use the existing saved file without resaving it. Pin the saved `.fig` with `shasum -a 256 "$saved_fig"`. Keep the document ID, saved path, page and frame node IDs, and full lowercase SHA-256 in the current workflow's record.
2. Copy the saved `.fig` to `$preview_fig` in a fresh private directory with mode `0700`. Hash the snapshot with `shasum -a 256 "$preview_fig"`. If its hash differs from the pin, stop and report both hashes.

   In Private mode, set each `$frame_png` path under `<vstack root>/artifacts/<topic>/`. Render every frame from the same checked snapshot with `openpencil export "$preview_fig" --node "$node_id" -f png -o "$frame_png"`. Remove the temporary snapshot when rendering finishes or stops.

   Recheck the saved path's SHA-256 before presenting the previews. If it differs from the pin, stop and report both hashes. In Private mode, give only absolute preview paths outside the private artifacts. Publishing the images anywhere else, including a Flow or a tracker, needs separate recorded approval under the [Private-mode rule](../../../rules/vstack-private-mode.md).
3. Present the previews, frame scope, and pinned digest in your reply. End the turn and use the user's next words as approval or a change request. Do not open an `ask` form or other dialog to collect design approval. If the presentation is itself a round of a running grill or Flow question, use that round's recorded answer instead.

   If a review render substitutes a font, disclose the substitution in the preview feedback. Keep preview diagnostics out of the Design baseline record.

   Approval covers only the pinned file you presented. Read the open canvas comments on the named document and page with `list_comments` before acting on approval. An open comment asking for a change to the design, or a reply that approves and also asks for a change, is a change request, not approval. A save, a suggestion, or silence does not count as approval.
4. If you edit the design after pinning, discard the prior pin and any approval of it. Save, pin the new SHA-256, render and present the new preview, and proceed only after the user approves that revision. Do not try to detect unsaved editor edits or save or close the document to probe. Edits never saved before the preview are outside the approval.

## Check the approved revision

Start these checks only after the user approves the saved revision you presented. Approval without a pinned revision does not authorize an upload.

1. Hash the saved path again. If the file is missing or its hash differs from the pin, stop before upload. On a mismatch, report both hashes and save nothing over the file. To continue, pin and present the current saved file for fresh approval. Do not save again between approval and upload.
2. Copy the saved `.fig` into a new private directory with mode `0700`. Hash that copy with `shasum -a 256 "$upload_fig"`. If the source is missing or the copy's hash differs from the pin, stop before upload. Use only the checked copy for upload and use the pinned digest as `sha256` below. Remove the temporary files when the handoff finishes or stops, after any Private-mode export.

## Store and verify the file in PikPak

Design approval authorizes this storage handoff. Ask no extra question about agreement, transfer, or destination. This approval authorizes no other publication.

For ordinary upload, follow the [saved-token rules](pikpak-login.md). Make the root listing below the first PikPak call. If that read returns an authentication error, stop before any write. Report the failing step and any known IDs. Whatever `pikpak` command or substitute path you used, tell the user to run `pikpak auth token` in their own terminal with a `Read & write files` Personal Access Token. Never ask for the token.

On every listing, follow each `next_page_token` with `-t "$next_page_token"` on the same command until no token remains.

1. Use `vstack/<repo key>` at the PikPak account root. Get the project's existing Scratch repo key through `skill://vstack-tmp`. Use `_global` only outside Git. Do not configure or cache a folder ID.
2. Find the exact folder `vstack` at the root with `pikpak ls -F json`. Then find the exact `<repo key>` folder inside it with `pikpak ls "$vstack_folder_id" -F json`. Match folder names exactly. For either level, create the folder only after the full listing shows no match. Use `pikpak mkdir vstack -F json` at the root and `pikpak mkdir "$repo_key" -p "$vstack_folder_id" -F json` inside it. After creation, list that level again and require one exact folder match before using its ID. If either level has several exact folder matches, stop with their IDs.
3. List the repo folder with `pikpak ls "$folder_id" -F json`. If exactly one file is named `$sha256.fig`, reuse its ID without uploading. If several files have that name, stop with their IDs.
4. If the file name is absent, run `pikpak upload "$upload_fig" -p "$folder_id" -n "$sha256.fig" -w -F json`. Require a returned `file_id` and `PHASE_TYPE_COMPLETE`. List the repo folder again and require the returned ID to be the only file with that exact name. If the receipt or listing check fails, include the relevant names and IDs in the stop report. The list and upload are not atomic. Report any observed concurrent same-name or suffixed duplicate with its name and ID. A changed design needs new approval.
5. For either a new or reused file, run `pikpak download "$file_id" -o "$downloaded_fig"` to a new path in the private handoff directory. Hash the downloaded bytes with `shasum -a 256 "$downloaded_fig"` and compare them with the pinned digest. A metadata hash is not a byte check. On a mismatch, stop and report the file ID and both hashes.

## Return the Design baseline record

Return the record to the current workflow owner only after the exact-ID byte check passes. Include the PikPak folder ID, file ID, full SHA-256, and agreed frame node IDs. Include required behaviors mapped to the project's UI SDK components, explicit requirements the editor cannot annotate, and design tokens mapped to project tokens. Follow the [design intent rules](../SKILL.md#read-design-intent-for-implementation). The spec carries this record, not a local path, PNG, token, or live document reference.

In Private mode only, follow [Export private SVGs](export-private-svgs.md) after the exact-ID byte check passes and before removing the verified download. The SVGs and per-frame availability reports accompany the Design baseline record.

In Standard mode, write only the record above in the spec's Design baseline section: the PikPak folder ID, file ID, full SHA-256, agreed frame node IDs, and agreed design intent. Keep the mapped behaviors, explicit requirements, and token mappings. Do not add SVG exports or references, render availability entries, or preview font substitutions to the Standard spec. A font can be an agreed design requirement without recording whether it resolved in the preview.
