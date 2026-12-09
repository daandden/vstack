# Design standard

## Apply the standard

Propose the product profile for a new product and the feature profile for a change to a shipped app. Use the user's override when they give one. A full redesign starts in a new, seeded product-profile file, not in the old file. Record the profile in the Overview.

Apply the standard to new Design files and any file that records a profile. An unprofiled file predates the standard only if its earliest Design baseline predates the standard or the user confirms it. For a targeted edit to a pre-standard file, keep its structure and [offer migration](#migration-approval) in the agreement round. An unprofiled file without evidence that it predates the standard is drift. Follow [migration approval](#migration-approval) before seeding a replacement for an unprofiled file or restructuring it.

Use the [Layout manifest](../scripts/layout-manifest.ts) for pages, naming, spacing, and default viewports. Use the [canvas encodings](candidate-check.md#canvas-records) to write the machine-readable records.

### Migration approval

For a targeted edit on the pre-standard route, say that the file can be migrated to the Design standard and describe what would change. Ask whether to migrate in a separate question in the same round as baseline agreement. If the user declines migration, keep the file on the pre-standard route.

If recorded explicit approval already covers the named file and proposed migration or [seeded replacement](seed.md), use that approval. Otherwise, present the proposed action and ask for explicit approval with native `ask`. In a Flow, follow `skill://flow-page`'s "Every ask in a Flow" contract. Outside a Flow, give the context in chat before `ask`.

When delegated, return the question in your result for the coordinator to ask. Proceed only after the approval is recorded. Cancellation, timeout, an empty response, or an unavailable picker grants no approval.

## Record project inputs

Use the project's declared widths, themes, token source, and accessibility target in preference to any defaults. If the project doesn't declare widths, use the manifest defaults.

If the project doesn't declare themes, apply the [Settle-or-ask test](../../../rules/vstack-settle-or-ask.md). If the supported themes are still unknown, return the question to the coordinator when delegated. In a direct run, use `ask` under `skill://flow-page`'s "Every ask in a Flow" contract, or plain `ask` outside a Flow. Draw only supported themes.

In the Overview, record the brief, scope and non-goals, resolved widths and themes, token source, accessibility target, review steps, and an index of delivery Sections. A feature Overview also records the ticket and what the work inherits: tokens, components, breakpoints, and unchanged behavior.

## Build the canvas

- Group delivery work in Sections. Use auto layout, grid, constraints, and size limits to express how frames and their contents resize. Use viewport-height screen frames, note what scrolls, and give long content labeled detail frames.
- Use primitive and semantic variable collections. Alias semantic roles to primitives, and use modes for the project's themes. Import the project's tokens for text and shadow styles. OpenPencil 0.17's MCP cannot author or apply arbitrary style links. Where a link cannot be made, name the intended style role on the canvas.
- Use local components for repeated UI. Use variants, text, Boolean, and swap properties, and slots to express the states and overrides consumers need. Include Foundations for a feature only when it adds or changes components. Put the collections, styles, local components with their full state matrices and Behaviours, and annotation components in Foundations when that page applies. Every file, including a feature file without Foundations, keeps its variables, styles, and components local. Inheritance by reference creates no rendering dependency on another file or library.
- On Flows, use stickies, shapes, and connectors or import a Mermaid map. Add a transition table keyed by frame names. Include Flows for a feature that adds, removes, or reroutes a path between screens. Otherwise inherit the shipped navigation.
- Pin comments for review discussion. Use annotation components for requirements that must outlast discussion.

OpenPencil 0.17 has no prototype flows or Behaviour transitions. The MCP cannot author layout guides. Use OpenPencil as the authoritative reader. Figma parity and shared component libraries are outside the standard.

## Compare a change with the shipped app

For the feature profile, capture the running shipped app using development or fixture data only. Lock the screenshot beside the proposed screen, label it with route, build, width, theme, and role, and mark the differences with Added, Changed, or Removed callouts. Use [the feature comparison encodings](candidate-check.md#feature-comparison-records). Use an editable import only when the change edits inside the screen's layout. Never import real user data.

## Cover states and content

In the product profile, cover everything in scope. In the feature profile, give the new or changed regions the full contract and inherit unchanged regions. Draw each affected screen and its applicable states at each resolved width and theme. Draw documentary frames once.

- For each screen or independently loaded region in scope, cover ideal, empty, loading, partial, and error. Also cover pending, success, failure, offline, and permission when reachable.
- For each control in scope, cover default, hover, focus, pressed, selected, disabled, read-only, invalid, and busy where they apply. Include meaningful combinations such as selected and focused.
- Specify final copy, long and missing values, zero, one, and many items, and formats. Specify validation timing, messages, and focus after errors. Note what changes between widths.
- Design to WCAG 2.2 AA unless the project requires more. Record names, roles, reading and focus order, focus restoration, announcements, contrast, and target size. When motion ships, record its behavior and its reduced-motion alternative.

Put the only inventory of expected screens, states, widths, and themes in the Coverage register beside each delivery Section. Link each covered state to its frame or Preview trial. Mark a state not applicable only with a product fact that makes it unreachable or unnecessary. A tool limit is an open gap, not a product fact.

## Try in-frame controls in Preview

Activate the named document and page with the live MCP `activate_document` tool and the resolved `document_id` and `page_id`. Use the exact, unique OpenPencil tab name for that document, without the **Unsaved changes** marker.

Load the [Preview guard](../scripts/preview-guard.ts) in JavaScript eval. Set `skillDir` to the absolute directory of the loaded `open-pencil/SKILL.md` and `documentTitle` to the named tab:

```js
const { guardPreview } = await import(`${skillDir}/scripts/preview-guard.ts`);
const preview = guardPreview(computer, documentTitle);
```

Use only `preview` for OpenPencil desktop operations, including opening and leaving Preview. Await one guarded call per operation: `ax`, `screenshot`, `click`, `press`, `type`, or the AX-ref calls `clickRef`, `focusRef`, `pressRef`, and `typeRef`. Operate only the named frame.

If activation fails or a guarded call throws, end the trial without another control action or capture. Dismiss Preview only through the guard. If the guard cannot confirm the named document, leave dismissal to the user. Record the blocked trial as an open gap in the Coverage register.

Give every control a user can operate inside a frame a Behaviour. Open Preview, operate the control yourself, and record each trial and the observed outcome in the Coverage register. A saved Behaviour alone is not a trial. If OpenPencil cannot run a required control such as Select, write the requirement and leave an open gap. Navigation between frames is not a Preview criterion. Preview does not prove browser or assistive-technology behavior.

## Review before agreement

Run Recommended lint while designing, Accessibility lint on delivery frames, and Strict lint for reuse and naming. Use the analyze tools to find inconsistencies and overlaps. Fix findings or account for them in the Coverage register. Accessibility lint does not establish conformance.

Before asking for agreement, review completeness, accessibility, and Preview evidence against the Coverage registers. Leave Exploration out of agreement. Report any open gaps. Open gaps block agreement unless the user changes scope. A passing [candidate check](candidate-check.md) does not replace this review.

## Statuses

Change statuses only with the user's authorization. During baseline preparation, mark each delivery Section **Ready for dev** before saving the candidate only if the user authorized that status change. Otherwise leave existing statuses alone. The candidate check does not require a status. Never set **Completed**. No status counts as agreement.
