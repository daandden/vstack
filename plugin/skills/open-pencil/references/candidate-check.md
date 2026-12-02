# Check a saved candidate

Use Bun, Node, and OpenPencil CLI 0.17.0. In the vstack checkout, `bun install --frozen-lockfile` installs the pinned CLI. The Utility also accepts the same npm-installed CLI on `PATH`.

```sh
bun "$(realpath skill://open-pencil/scripts/candidate-check.ts)" "$candidate_fig" "${frame_ids[@]}"
```

Pass the IDs of all frames proposed for agreement. With no IDs, the command checks the file without rendering any frames. The command uses file mode and local fonts. It does not open the editor or modify the candidate.

Exit `0` returns `ok: true`, the profile, and the SHA-256 of the checked bytes. Exit `1` returns structure, content, or coverage findings under `findings`, with node IDs when available. Exit `2` means the check could not run. A `no-profile` finding does not decide whether a file predates the standard.

## Canvas records

Read page roles, names, and geometry from the [Layout manifest](../scripts/layout-manifest.ts). Write each record as editable canvas text, not plugin data.

- **Cover.** Under the Cover page, draw one direct frame. Use the manifest's frame name, dimensions, and field names. Each field is a direct text layer named for the field. Put the URL in the ticket link layer and keep the purpose on one line.
- **Overview.** In the Overview frame, add one direct `Layout inputs` text layer containing a JSON object. Use `profile: "product"` for the product profile. Record `widths` as an ordered list of `{ "width": 880, "height": 620 }` objects, using the project's viewport dimensions. Omit `widths` only to use the manifest defaults. Record the project's themes in the ordered `themes` string list. The check never supplies a theme.
- **Coverage register.** On the Delivery page, put one frame beside each Section. Use the manifest's register prefix followed by the Section name. Add one direct `Coverage entries` text layer with the JSON below. Use the Section's node ID so the register identifies the Section even if a name is repeated.

```json
{
  "sectionId": "10:1",
  "screens": ["01 Orders"],
  "states": ["Ideal"],
  "entries": [
    { "screen": "01 Orders", "state": "Ideal", "width": 880, "theme": "Light", "kind": "frame", "frameId": "10:2" }
  ]
}
```

The `screens` and `states` lists set the column and row order. List one entry for each combination of screen, state, width, and theme. Reserve its grid position even when the entry is not applicable. Screen frames sit directly in their Section. Use the manifest's prefixes for documentary detail and annotation frames. Keep annotations and details outside screen frame bounds.

Set each entry's `kind`:

| Kind | Other fields |
| --- | --- |
| `frame` | `frameId` names the screen frame in the same Section. |
| `preview` | `frameId`, `result` (`passed`, `failed`, or `tool-limit`), and the trial outcome or gap in `reason`. Only a recorded pass clears the gap. |
| `not-applicable` | `basis: "product-fact"` and a nonempty `reason` describe why the product does not need the frame. Record a tool limitation as `basis: "tool-limit"`. It remains a gap. |

To account for a lint finding, add `lint` to a Coverage register. Each entry has the exact `nodeId`, `ruleId`, and a nonempty `reason`. The check reports unaccounted Strict findings outside Exploration. It does not judge the reasons or run Preview.

## Rebuild a test fixture

The integration tests generate their `.fig` files at run time with `openpencil tool call`. To generate one from the checkout:

```sh
bun plugin/skills/open-pencil/scripts/fixtures/product-candidate.ts conforming /tmp/product-candidate.fig
```

The script returns a proposed frame ID and name. Use the returned ID to check the file and render that frame.
