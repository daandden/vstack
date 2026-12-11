---
name: open-pencil
description: "Fetch and verify an existing .fig Design baseline from PikPak for implement or Verify."
---

# Work with an existing OpenPencil Design baseline

Specs written before the Doop Utility record a `.fig` Design baseline: a PikPak file ID, its SHA-256, and the agreed frame node IDs. This Utility fetches those exact bytes, checks them, and renders the agreed frames. New design work and new Design baselines use `skill://doop` under [the local Doop ADR](../../../docs/adr/20261210-local-doop-owns-authoring-not-design-baselines.md). Historical specs and tickets stay unchanged. The current owner keeps the stack choice, execution, and proof.

For standalone result-producing work, follow `skill://flow-page`'s "Stage entry/exit line" before fetching. When another workflow reads this skill as a reference, keep the work in that owner's Stage. Open no separate Stage.

To build or verify against an existing `.fig` Design baseline, follow [Fetch and verify a Design baseline](references/fetch-design-baseline.md). It needs no OpenPencil desktop app or MCP server.

## Read design intent for implementation

Use the agreed frames and the requirements in the spec. Read the behavior annotations, variables, variants, and states as design intent. Map each required interaction to the project's UI SDK components and each visual role to its project tokens. Use skill://ui-sdk and the installed library docs for the mapping. OpenPencil's Reka and Tailwind codegen recipe does not decide the stack or justify copying generated code.

If no UI SDK equivalent preserves a requirement, give the change's owner the requirement and the gap for a decision. Do not silently substitute a different behavior or library.
