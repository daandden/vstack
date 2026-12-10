---
name: doop
description: "Use when the user names Doop: design on the local Doop canvas over MCP, capture and hand over a Design baseline, or check and update the local Doop service. Also use to build or verify against a recorded doop-html or doop-png Design baseline."
---

# Work with local Doop designs

Use the user's local Doop instance through its connected MCP server for new design work. omp is the design agent. Doop Cloud, the built-in Doop Agent, and installing Doop stay outside this workflow under [the local Doop ADR](../../../docs/adr/20261210-local-doop-owns-authoring-not-design-baselines.md). This Utility gives the current workflow design guidance. The current owner keeps the stack choice, execution, and proof.

The live canvas is the editable design. Its canvas, page, and frame IDs, approval states, and version history are provenance only. A historical frame renders with today's shared styles and components, and Doop keeps a bounded history, so neither preserves an approved design. A Design baseline is the captured file set the user agreed to, identified by the SHA-256 of each file.

For standalone result-producing work, follow `skill://flow-page`'s "Stage entry/exit line" before reading the live tools/list. When another workflow reads this skill as a reference, keep design work and handoff in that owner's Stage. Open no separate Stage.

- To capture agreed frames, get agreement, and hand over the exact bytes, follow [Create a Design baseline](references/create-design-baseline.md).
- To build or verify against a Doop Design baseline, follow [Use a Design baseline](references/use-design-baseline.md). Start there even when Doop is stopped.
- A spec that records a `.fig` Design baseline in PikPak goes to `skill://open-pencil`'s fetch reference.
- To check or update the local Doop service, follow [Check and update the local Doop service](references/local-service.md). setup-vstack runs its check as machine check 15. Doop's own [self-hosting instructions](https://github.com/doop-design/doop#readme) cover installing Doop.

## Work on the live canvas

1. Read the connected Doop MCP server's current tools and argument schemas from a live tools/list before acting. The tool names in these steps, `get_guide`, `list_canvases`, `get_canvas`, `get_frame`, and `export_frame`, are current examples. Where the live tools/list names or shapes differ, follow the live list. Read its guide through `get_guide` when the server offers it. Use only the tools it exposes. Leave the server, its credentials, model accounts, and project config as they are.
2. Resolve the user's exact canvas, page, and frames with `list_canvases` and `get_canvas`. Keep the returned IDs. Resolve missing or ambiguous names before reading or editing the design. Apply the [Settle-or-ask test](../../rules/vstack-settle-or-ask.md). For remaining questions use `ask` under `skill://flow-page`'s "Every ask in a Flow" contract, or plain `ask` outside a Flow. Return open questions to the coordinator when delegated.
3. Pass the explicit canvas, page, and frame IDs to every call whose schema accepts them. Named targets come from those IDs, never from the active tab, the current selection, or a canvas a session remembers. If the exposed tools cannot target the named design reliably, stop.
4. Before an edit, read each target frame's `updatedBy` and `updatedAt` from `get_canvas`. A frame is mid-edit when `updatedBy` names another actor and `updatedAt` falls within the last 60 seconds. Stop and report a mid-edit frame without editing it.
5. Change only the requested frames. Keep one `agent_name` for the session. A design edit does not authorize comment replies, comment resolution, approval changes, or version restores.
6. Read each changed frame back with `get_frame` and the same ID. Report only the changes the readback shows.

Stop live design work and report the observed error when authorization is missing or refused, the endpoint or the live tools/list fails, the tools lack the requested operation, a write conflicts, or a target is ambiguous. Let the MCP client handle connection and retries. Report the failure instead of reaching Doop through `curl`, raw HTTP, another MCP server, or its web interface. Without a working Doop, live design work and new Design baselines pause. Work against an existing Design baseline continues.

## Read design intent for implementation

Use the agreed frame states and written requirements. Read component variants, prototype wiring, and tokens as design intent. Map each required interaction to the project's UI SDK components and each visual role to its project tokens. Use `skill://ui-sdk` and the installed library docs for the mapping. Doop's frame HTML and its exported tokens do not decide the stack or justify copying generated markup.

Write required interactions that a frame cannot show, such as keyboard selection in a Select, as explicit requirements. Do not infer them from layer names. If no UI SDK equivalent preserves a requirement, give the change's owner the requirement and the gap for a decision. Do not silently substitute a different behavior or library.
