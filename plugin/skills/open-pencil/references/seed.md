# Seed a new design

Seed an empty new document. Resolve the profile and project inputs using the [Design standard](design-standard.md) before generating tool calls.

Write a case JSON file. List flows for the product profile or affected screens for the feature profile in `sections`. The seed numbers them in input order. Pass the resolved `themes` in order. Pass `widths` to override the Layout manifest defaults.

```json
{
  "profile": "feature",
  "sections": ["Order history"],
  "widths": [{ "width": 880, "height": 620 }],
  "themes": ["Light", "Dark"],
  "optionalPages": ["navigation-change"]
}
```

Use the optional page keys in the [Layout manifest](../scripts/layout-manifest.ts). Omit `optionalPages` when none apply.

```sh
bun --no-install "$(realpath skill://open-pencil/scripts/seed.ts)" "$case_json"
```

1. Discover the OpenPencil MCP tools and confirm the schemas for `create_document`, `list_documents`, `eval`, and `create_page`. Run the command above to generate the ordered tool calls before creating the document. The command does not open the editor.
2. Create an empty document and retain its document ID from `create_document`. Use that ID to locate its first page in `list_documents`.
3. Execute the generated calls in order on that new document. Use each call's `name` and `arguments` as printed. Add the new document's `document_id` and first page's `page_id` to every call. The first call requires one empty page and renames it. The later page calls append in order.
4. Stop on a failed call. Do not replay the plan on a partially seeded document. Read the pages and Delivery Sections back with the same document ID on success. The Overview records the resolved inputs. Each empty Section has a Coverage register beside it.

The seed does not supply design content or coverage. Fill in the Overview and Coverage registers using the [candidate check and canvas encodings](candidate-check.md). Save the new design only when authorized, following the Utility's save rules.
