# Fetch and verify a Design baseline

## Fetch for implement or Verify

Use the PikPak file ID and full SHA-256 in the spec. For ordinary implement and Verify fetches, follow the [saved-token rules](pikpak-login.md). Use the isolated launcher only for the open-pencil Verify recipe's own proof. Make the exact-ID download the first PikPak call. The credential can write, but this fetch authorizes only that download.

Choose a fresh `.fig` download path in a private local directory. If the caller supplies an absolute fixture output directory for the scoped launcher, use that directory or a fresh subdirectory beneath it. Keep the path inside the supplied directory after resolving symlinks. Do not fall back to a default temp location outside it. Leave the `.fig` path and its `.part` sibling uncreated before the download. Use the same `$downloaded_fig` for the exact-ID download, byte check, and file-mode render.

```sh
pikpak download "$file_id" -o "$downloaded_fig"
shasum -a 256 "$downloaded_fig"
```

Download to a new path and compare the full SHA-256 with the spec before using the `.fig`. If the download fails or the hash differs, stop and name the failing step and file ID. On a mismatch, include both hashes. Do not substitute the active document, regenerate the baseline, or obtain a copy from another store. Fetch does not require the OpenPencil desktop app or MCP server.

## Verify renders and checks the build

Verify needs the official PikPak and OpenPencil CLIs, access to the PikPak file, and the required fonts. After the byte check, export each agreed frame by its exact node ID. Pass the verified file path to select file mode.

```sh
openpencil export "$downloaded_fig" --node "$node_id" -f png --font-policy strict -o "$frame_png"
```

If strict resolution fails, name the missing faces and stop the render. Use `openpencil fonts "$downloaded_fig" --json` to identify unresolved faces if needed. Do not relax the font policy or switch to the live document. Compare each rendered frame with a browser capture at the same viewport and theme. Record the node ID, viewport, theme, and differences. Drive keyboard, focus, and form behavior separately against the spec. A matching image does not prove behavior.

If a UI SDK beta breaks an agreed behavior, keep the last proven package lock and report the failure to the current owner. Do not switch to Reka.
