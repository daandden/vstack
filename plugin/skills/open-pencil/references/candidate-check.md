# Check a saved candidate

Use Bun, Node, and OpenPencil CLI 0.17.0. In the vstack checkout, `bun install --frozen-lockfile` installs the pinned CLI. The Utility also accepts the same npm-installed CLI on `PATH`.

```sh
bun "$(realpath skill://open-pencil/scripts/candidate-check.ts)" "$candidate_fig" "${frame_ids[@]}"
```

Pass the IDs of all frames proposed for agreement. With no IDs, the command checks the file without rendering any frames. The command uses file mode and local fonts. It does not open the editor or modify the candidate.

Exit `0` returns `ok: true`, the profile, and the SHA-256 of the checked bytes. Exit `1` returns structure, content, or coverage findings under `findings`, with node IDs when available. Exit `2` means the check could not run. A `no-profile` finding does not decide whether a file predates the standard.

## Inspect for a recorded profile

Use this read-only inspection when the [Design baseline workflow](create-design-baseline.md) has pre-standard evidence. It reads the saved tree, but does not check the layout, lint, or renders.

```sh
bun "$(realpath skill://open-pencil/scripts/candidate-check.ts)" --profile-only "$candidate_fig"
```

Exit `0` with `ok: true` and `profile: null` means there is no recorded profile on the returned `sha256`. A named profile still requires the full check. Misplaced, ambiguous, invalid, or unknown `Layout inputs` records fail the inspection. An inspection failure never qualifies the file for the pre-standard route.

## Canvas records

Read page roles, names, and geometry from the [Layout manifest](../scripts/layout-manifest.ts). Write each record as editable canvas text, not plugin data.

- **Cover.** Under the Cover page, draw one direct frame. Use the manifest's frame name, dimensions, and field names. Each field is a direct text layer named for the field. Put the URL in the ticket link layer and keep the purpose on one line.
- **Overview.** In the Overview frame, add one direct `Layout inputs` text layer containing a JSON object. Use `profile: "product"` or `profile: "feature"`. Record `widths` as an ordered list of viewport objects, such as `{ "width": 880, "height": 620 }`. A product file may omit `widths` to use the manifest defaults. A feature file records the resolved widths even when it uses the defaults. Record the project's ordered `themes` string list. The check never supplies a theme.
  In a seeded file, `optionalPages` records the chosen optional page keys, with `[]` recording that none apply. For a feature, the check requires the pages whose conditions are recorded and rejects those whose conditions are not recorded in that list. When the field itself is absent, the check treats the conditions as unspecified and does not infer them from page presence. Exploration stays optional in the product profile.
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

## Feature comparison records

Read `profiles.feature` in the [Layout manifest](../scripts/layout-manifest.ts) for the Overview fields, Section rule, block positions, layer types, and label prefixes. The Design review judges whether the optional pages apply and whether the recorded facts are correct.

- Add the ticket URL and scope to `Layout inputs`. Put a nonempty reference or description for each inherited field in its inheritance object.
- Put the proposed screen in the manifest's comparison row in each block. Draw that state at every resolved width and theme. Product-fact not-applicable entries can omit other states. Reserve their row positions.
- Add the screenshot as a direct child of the Section. Use the manifest's layer type, lock setting, and fill type. Append a JSON object with the manifest's screenshot fields to the screenshot prefix. For example, the label payload could be `{"route":"/orders","build":"v1.9.0","width":880,"theme":"Light","role":"shipped"}`.
- Add a callout as a direct child of the Section for each applicable change. Use the manifest's layer type and callout prefix. Follow the prefix with the change kind and the proposed frame's node ID, joined by the frame separator. Use the layer's text to describe the change. Keep the callout outside the screen frame.

## Rebuild a test fixture

The integration tests generate their `.fig` files at run time with `openpencil tool call`. To generate one from the checkout, use a marked Scratch folder. When delegated, resolve `fixture_dir` with `skill://vstack-tmp`'s explicit mode instead of the first command.

```sh
fixture_dir=$(bun "$(realpath skill://vstack-tmp/scripts/path.ts)" open-pencil) &&
	bun plugin/skills/open-pencil/scripts/fixtures/product-candidate.ts conforming "${fixture_dir%/}/product-candidate.fig"
```

Pass `feature-compact` in place of `conforming` to generate a feature fixture with no optional pages. Pass `feature-optional-pages` to include both optional pages.

The script returns a proposed frame ID and name. Use the returned ID to check the file and render that frame.
