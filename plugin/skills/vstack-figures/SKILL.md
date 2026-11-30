---
name: vstack-figures
description: How a vstack skill draws a figure. The caller writes Mermaid, follows the styling rules, and submits the source to the Flow, whose reader draws it with Pele in Catppuccin Latte or Mocha.
disable-model-invocation: true
---

# vstack-figures

A caller is a skill step that shows figures to a person. The caller writes each figure's Mermaid in its own context. The Flow reader draws it with the pinned Pele in the reader's theme, so a figure step starts no subagent (ADR 0040, ADR 0050).

This is a rendering helper, not a result-producing run. It opens no Stage. The caller follows `skill://flow-page`'s "Stage entry/exit line" and owns publication.

In native omp chat, write figures as `mermaid` code blocks without this helper.

## Draw one figure

1. Choose the Mermaid type from the [Mermaid type reference](references/mermaid-types.md). Read it when choosing a type or writing its syntax.
2. Write the Mermaid to `<slug>.mmd` in the caller's Scratch entry. The slug is a basename that is unique on the page. Follow every rule in [Make Pele figures look good](#make-pele-figures-look-good).
3. Capture the source through a typed `attachment` with `type: "mermaid"`, its actual `path`, a `caption` that titles the figure in one line of at most 80 characters, and provenance in `origin`. Put what the reader needs to know beyond the title in `description`. Add `focus` with the one or two focal Mermaid ids, as [Mark one or two focal elements](#mark-one-or-two-focal-elements) says. Capture runs Pele and the export's shared Color role pass. Unknown or conflicting roles, authored paints, and focus ids without visible owned marks are refused with the renderer's message. Nothing in the contribution commits.
4. If the capture is refused, fix the Mermaid and submit again. If it still fails, place no figure, and say in one line which figure was not drawn and why. Never substitute a hand-built figure, a Mermaid code block, or a generated image for an unavailable Flow figure.

## Place the figure

Place figures in the order the caller drew them. Put each attachment's reference in a Document `figure` block, a question or Background `figures` list, or an option `preview`, as flow-page's captured-attachment contract says. A question figure or preview also declares its Visual `kind` and satisfies a declared reader need. Write sources in the caller's Scratch entry, not the Flow's managed assets.

For a figure outside the Flow and native omp chat, such as one in an offline lesson, use an SVG file. Render it with the script, with one `--focus` per focal Mermaid id:

```sh
bun "$(realpath skill://vstack-figures/scripts/render.ts)" <slug>.mmd <out dir>/<slug>.svg --focus <id>
```

`bun` never sees `skill://` paths, so `realpath` turns the URL into the file path. Pass `-` in place of the source path to read the Mermaid from stdin. Exit 0 writes a Catppuccin Mocha SVG and prints its absolute path. Exit 1 refuses invalid Mermaid or semantic coloring and writes nothing. Exit 2 reports usage, malformed bindings, or unreadable input. Failures preserve an existing output without making it current. The export may inline that exact SVG with its `<style>`. That does not permit raw markup authoring in the Flow page. On render failure, publish no stale output. A Document can record an unavailable figure and its reason. An unavailable attachment never satisfies a question's visual need.

## Supported Mermaid types

The [Mermaid type reference](references/mermaid-types.md) covers all 32 visualization families rendered by pinned Pele 1.12.0, which targets Mermaid 12.1.0 built-ins. It gives when-to-use lines and minimal examples, including all five C4 views and four railroad notations. Aliases are separate spellings of existing families. `info` is a utility, not a figure.

## Make Pele figures look good

Each rule comes from a comparison of 26 figures that Pele and the earlier drawer drew from the same briefs (issue #260).

### Keep the Catppuccin theme

The reader sets every `--pele-*` variable to Catppuccin Latte in its light theme and Catppuccin Mocha in its dark theme, and a theme switch restyles the figure in place. The render script sets them to Mocha in a `<style>` inside an exported SVG. With Pele's defaults, a figure renders on white. Both measure each label in the figure font, `'IosevkaTerm Nerd Font Mono', ui-monospace, monospace`, so each node fits its label. Write no `classDef` or `style` line: each one fixes a color that the theme can no longer change.

### Mark one or two focal elements

In the Flow, each attachment's `focus` gives its named Mermaid ids a 2.5px theme-mauve border without changing their fill or label color. The reader and export apply the same role pass. Bindings and fixed-font measurement stay export options; Flow attachments keep their existing fields and browser-based label measurement.

Pele exposes supported focal identities through case-sensitive `data-id` values. Each `--focus <id>` paints that target's border Mauve `#cba6f7` at 2.5px, while keeping its fill and label color. The renderer colors owned marks, not unrelated descendants of a group. Inline figures sharing ids remain isolated. Timeline events, ishikawa causes, and single xychart bars have no usable focal id. Name their focal point in the accompanying text.

Focus requires one supported stable source identity with visible owned border marks. Missing, ambiguous, generated, hidden, or text-only targets exit 1 without creating or replacing the output. A participant with several header and footer marks is still one target.

### Color elements by role

Each Color role has one fixed Catppuccin accent. The role pass draws its fill at 22% opacity over the background, with a solid accent border and ordinary Text-colored labels. The reader maps those paints to Latte or Mocha. Exports use literal official Mocha values, so opacity creates the tint without a mixed paint token. Neutral backing is Surface0, and the background is Base. Category fills keep their existing solid accents and label colors.

| Role | Color | Mark an element that |
|---|---|---|
| `ok` | Green `#a6e3a1` | succeeds, is done, is accepted, or is added |
| `warn` | Yellow `#f9e2af` | is a risk, waits, or needs a decision |
| `bad` | Red `#f38ba8` | fails, is refused, is rejected, or is removed |
| `changed` | Blue `#89b4fa` | is modified by the change the figure explains |
| `actor` | Pink `#f5c2e7` | is a person: the user, a developer, a reviewer |
| `store` | Teal `#94e2d5` | holds data at rest: a file, a state record, a database, a cache |
| `external` | Peach `#fab387` | is a system outside the one the figure explains |

- Mark every element that a role fits, so the same element has the same color in every figure. Leave an element plain when no role fits.
- Give an element one explicit role. An explicit state such as `bad` overrides an intrinsic store kind. Two different explicit roles are refused, even when one comes from bindings and one from Mermaid. Identical repeats are accepted.
- Mark a flowchart node with `:::role` (`Pay[Take payment]:::ok`) or a `class` line (`class Pay,Ship ok`). A `class` line also marks a subgraph or a composite state. State, requirement, and `block-beta` diagrams take a `class` line, ER diagrams `ENTITY:::role`, and class diagrams `class Name:::role`. A mindmap node takes `:::role` on the line under it. Shaped nodes receive tinted fills. Text-only nodes keep ordinary Text-colored labels without an invented shape.
- Meaningful source kinds establish intrinsic roles. Flowchart and swimlane person shapes, declared sequence actors, and native C4 people establish `actor`. Database shapes and declared sequence database participants establish `store`. Native C4 outside systems establish `external`. A person takes precedence over external, which takes precedence over store. A UML actor can be software and stays neutral without a binding. Generic participants, software agents, queues, and label words establish no role. Event-model read models and agent-flow reference documents establish stored data. State names do not establish outcomes. Read the type reference for architecture, block, requirement, and tree kinds and their geometry limits.
- Mauve is focus-only. Focus replaces only the border, never the label color or the underlying role or category fill.
- Write no paint-bearing `classDef`, `style`, or `linkStyle` line, no color in a sequence `rect` or `box`, and no Sankey `nodeColors` paint. The script refuses authored paints with exit 1, even in unused declarations or when a role would mask them. Theme-variable paint values are authored paints too. Empty Sankey color configuration remains valid. Unknown roles also exit 1.

### Bind source identities

The existing command also accepts `--bindings <bindings.json>`. Read [Binding identities and limits](references/mermaid-types.md#binding-identities-and-limits) before choosing a target. A document contains an `elements` array. Each entry has a source `id` and exactly one `role` or nonempty `category` key:

```json
{"elements":[{"id":"Cache","role":"bad"},{"id":"Orders","category":"orders"}]}
```

Callers supply meaning, not CSS selectors or paints. An explicit role wins a category. Otherwise, an explicit category wins an intrinsic kind, then a genuine source category, then neutral paint. Different explicit category keys on one target are refused even when a role would mask them. Identical assignments may repeat.

A category key is an exact identity string. Its color depends on the key alone, not declaration order, other categories, or process. The pool contains all 13 non-Mauve Mocha accents. Colors may repeat, so labels remain authoritative. A green category does not assert success. Use the same key for the same concept across figures.

Schedules and work histories share this contract. Gantt source `done` means `ok`, `crit` means `warn`, and `active` establishes no state role. Journey scores establish no status, and participant names alone do not establish people. Timeline events have no individual binding or focus id. Kanban priority colors identify metadata on the existing indicator, not failed work or a newly added legend. Read the type reference for exact identities, category defaults, and generated-id limits before binding these families.

Quantitative and set charts derive keys from their exact source identities where the type exposes them. Pie slices and legends share a key, as do radar curves and their legends. Sankey nodes and link endpoints resolve the actual node identity. Named xychart series use their titles, while unnamed categorical bars use their band names without gaining fabricated binding or focus ids. Read the type reference for quadrant, treemap, Venn, and ambiguous-name limits. A value or score does not establish a state role.

Missing, ambiguous, or unsupported explicit targets are semantic refusals. Fix the binding or omit it and keep unclassified elements neutral. A semantic source target can own several SVG marks. DOM mark count does not determine identity.

Mindmap, Ishikawa, Wardley, and Cynefin accept the source identities in the type reference. Branch names, cause categories, and decision domains can establish category keys, not state roles. Spatial position and labels such as "failed database" establish no role. Group bindings affect only supported owned geometry. In particular, an Ishikawa category does not color its causes, and a Cynefin domain does not color its child badges.

Sequence participant ids own their header, footer, and lifeline together. State ids, swimlane ids, agent-flow ids, and event-model frame ids support the same bindings and duplicate rules. Agent-flow kinds and event-model command, event, and processor kinds use their exact source kind as a category key. A failure relation establishes `bad`, but a task called "Failed" does not. Collapsed children have no visible target. Unsupported workflow frame, message, pseudostate, and event-label identities refuse bindings and focus instead of reporting an invisible selection. Read the type reference for the precise limits.

### Read labels and edges

The renderer measures grapheme clusters rather than code units. Common East Asian wide characters use two cells, and combining marks stay with their base character. Bold, italic, monospace, and underline keep the fixed cell advance. Subscript and superscript use 75% of the base size in both measurement and output, including combinations with other styles. These are fixed-font estimates, not universal Unicode metrics. Fallback fonts, emoji, and unverified Unicode sequences can have different advances.

Pele 1.12.0 emits `font-size="smaller"` for those spans. Browser proof showed about 13.33px at a 16px base, rather than 12px. The renderer normalizes that browser-dependent keyword to an explicit 75% so its fixed-font measurement and displayed script size agree.

Flowchart edges default to `step`. This changes the presentation of Pele's routes. It adds no line jumps and does not reduce crossings.

Edge labels sit in Pele's label boxes, filled with the Base color, so a line stops at the box edge instead of crossing the text. Cluster labels and loose Wardley and Venn text have a Base-colored `0.3em` outline instead. The outline hides a line behind the letters, not text overlapping other text. Ordinary node labels keep their existing treatment. Outline and focus rules stay inside each figure, including inline exports with repeated Mermaid ids.

### Keep a figure inside its width

A page scales a wide figure down to fit, and its text shrinks with it. A 2880px ER figure rendered at about 5px text.

- Set the direction so the long side runs down the page. A 12-state `stateDiagram-v2` with `direction LR` rendered 2420 by 246.
- Group states with composite states (`state "Payment" as Payment { ... }`) and flowchart steps with `subgraph`. Groups gave the best Pele layouts in the comparison.
- Keep an ER figure under about 15 entities. Split a larger schema by zone into two figures.
- Keep labels short. Pele wraps a long label inside its node, and the node grows.

### Draw more than about 10 services as a flowchart

`architecture-beta` overlaps its groups and routes edges through other groups. It scored 6 of 15 at 15 services and 5 of 15 at 33 services. Draw a large architecture as a `flowchart LR` with one `subgraph` per zone. This rule comes from those scores only, and the comparison did not test the flowchart alternative.

### Escape what Mermaid parses

- Write `#` in sequence messages as `#35;`. A bare `#` cuts a message's text.
- Quote a mindmap label that has parentheses: `ab["Audiobook, new in 2026"]`. A bare `(new 2026)` becomes a node shape and loses its text.
- Never use `Note` as a participant id. It is a keyword, and the diagram fails to parse.
- In sequence diagrams, `-)` draws a solid line with an open head. Use `--)` for a dashed async message.

### Put what Mermaid cannot say in the text

Mermaid has no reference lines or annotations in `xychart`, no value labels on bars, no blocked state in `kanban`, and no label for a set's own region in `venn-beta`. When a figure needs one of these, write it in the attachment's `description` or the text beside the figure.
