# OpenPencil designs follow a manifest-checked Design standard

The user chose this in the grill of Flow `interactive-canvas-agent-tool` on 2026-12-02, after research, three independent attempts, and a cross-judge. Every design an agent makes in OpenPencil follows one Design standard owned by the open-pencil Utility. Its Layout manifest seeds the pages and sections of each new design file through MCP. A check reads the saved candidate `.fig` with the OpenPencil CLI before the user agrees a Design baseline, and reports structure drift and missing coverage. Judgment stays in the Utility's written guidance and the design review. The user's two existing design files had drifted in page order, names, and frame order, which a text-only standard leaves in place.

The standard has two Design profiles. The product profile is for a new product or a full redesign: six pages (`00 Cover`, `01 Overview`, `02 Delivery`, `03 Flows`, `04 Foundations`, optional `05 Exploration`), with every flow drawn in full. The feature profile is for a change to an app that already ships: one compact `.fig` per change with Overview and Delivery, plus Flows or Foundations only when the change needs them. It shows the shipped UI beside the proposed change, and only new or changed regions get full state coverage. Both profiles draw each screen and state frame at every supported width and theme, with desktop 1440 and mobile 390 when the project declares no widths.

## Considered Options

- **A text-only standard**: rejected. Consistency would depend on each agent's reading, and nothing would check the saved file.
- **A template `.fig` to copy**: rejected by every attempt. It is a second authority for structure and cannot check coverage.
- **A per-change manifest with a generated coverage view**: rejected as a second source to keep in sync with the canvas. The Coverage register on the canvas is the only inventory.
- **A feature page inside a product's design file**: rejected. Each feature's baseline would be a new save of the whole product file, and most apps have no product design file.
- **Taking Impeccable (`pbakaus/impeccable`) as an Upstream**: not now. Most of it overlaps existing UI skills, and its critique rubric was not taken either.

## Consequences

- `create-design-baseline` gains the check between the candidate save and the agreement question. A failed check means repair, a new save, and a new check. `fetch-design-baseline`, Verify, and the other Matt skills stay unchanged, and the spec still carries the handoff, as [ADR 20261126-the-open-pencil-utility-hands-over-a-design-baseline-kept-in-pikpak](20261126-the-open-pencil-utility-hands-over-a-design-baseline-kept-in-pikpak.md) requires.
- OpenPencil is the authoritative reader. Figma does not need to show OpenPencil-only data such as Behaviours, comments, or board layers.
- A targeted edit to a file that predates the standard keeps that file's structure. The agent offers to migrate the file rather than restructuring it silently.
