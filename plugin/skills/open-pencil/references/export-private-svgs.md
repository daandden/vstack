# Export private SVGs

Apply the [Private-mode rule](../../../rules/vstack-private-mode.md). Use the resolved vstack root and the current topic. Create a fresh owner-only export directory under `<vstack root>/artifacts/<topic>/`. Keep the verified exact-ID download in the private handoff directory until every export finishes. Use that same file, never the mutable local save or live document, for both commands below.

For each agreed frame node ID, use a fresh probe path and SVG path inside the export directory. Run the strict PNG export first. OpenPencil 0.17.0 accepts `--font-policy strict` for SVG but does not enforce it. The PNG check applies to the requested node, not the rest of the document.

```sh
openpencil export "$downloaded_fig" --node "$node_id" -f png --font-policy strict -o "$probe_png" &&
  openpencil export "$downloaded_fig" --node "$node_id" -f svg -o "$node_svg"
```

Remove the temporary PNG after each check. If the strict check fails, write no SVG for that node. Record the node ID as unavailable and include the missing faces from `Font substitution:` in the check's output. Report any other check or export failure with its diagnostic. Keep only successful SVGs and continue with the other agreed nodes. Neither an unavailable frame nor an export failure invalidates the PikPak record.

Give the spec owner each successful node ID and absolute SVG path, plus the unavailable nodes and reasons. In a spec that is itself a Private-mode artifact, display each successful SVG beside the PikPak record with an absolute-path Markdown image, for example `![Checkout](</absolute/topic/path/checkout.svg>)`. List unavailable nodes beside it. The PikPak record remains the Design baseline.

Outside the private artifacts, name only the absolute paths. Publishing the SVGs or other private content anywhere, including a remote tracker or a Flow, requires the separate recorded approval in the Private-mode rule. Upload approval and Costly seam approval do not grant publication consent.
