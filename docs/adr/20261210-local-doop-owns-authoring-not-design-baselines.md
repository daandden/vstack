# Local Doop owns authoring, not Design baselines

> Amended by [ADR 20261229-vstack-retires-fig-design-baselines](20261229-vstack-retires-fig-design-baselines.md). The exception for existing `.fig` files ends. Building or verifying against a spec that names one now requires a new Doop Design baseline that the user approves.

For new vstack design work, omp uses the maintainer's local Doop through a Doop Utility rather than OpenPencil. The Utility targets named frames on the authorized loopback instance. The editable canvas and its revision history are not the Design baseline. A historical frame can render with today's styles and components. The user agreed to separate handoff forms in the replacement Flow, [Stage 1 Q1 and Q2](#decision-provenance).

- In Standard mode, agree to a preview rendered from a frozen export of the selected frames. The export includes the rendered design and the dependencies needed to reproduce it with Doop unavailable. Keep the approved bytes in the maintainer's durable local store. Carry their locator, SHA-256, frame and state scope, and required behavior in the spec.
- In Private mode, agree to exact lossless reference images instead of an HTML and asset bundle. Keep the images in the private project store under the vstack root. The private spec identifies their bytes and states, and records required behavior and tokens separately. Verify checks those images against the build and proves behavior separately. This guarantees the agreed appearance at the captured states, not offline access to editable source or uncaptured states. Publication still requires explicit approval.

Implement and Verify receive only the exact approved reference and check its digest before use. They do not need Doop credentials or a running editor. An inaccessible or changed reference blocks proof. A live canvas or a new export cannot substitute for it. Doop Cloud and the built-in Doop Agent are outside this workflow.

The Doop Utility ships the service script that checks and updates the local Doop install, and setup-vstack's machine check 15 reads its check and only warns, so a machine without Doop still passes setup ([Stage 5 Q1](#decision-provenance)).

This amends [the OpenPencil authoring decision](20261127-vstack-designs-with-openpencil-and-the-reader-theme-holds-the-compact-design.md) and [the OpenPencil handoff decision](20261126-the-open-pencil-utility-hands-over-a-design-baseline-kept-in-pikpak.md) for new work. Existing `.fig` references still use their original consumer path. The Flow reader's compact theme, controls, and code-owned reference remain unchanged, and a later reader design change goes through the Doop Utility. Earlier Doop references stay historical.

## Decision provenance

In the Flow `replace-openpencil-with-local-doop-e1d507`, Stage 1 Q1 records the move to local Doop and a separate frozen handoff. Stage 1 Q2 records the Private mode image exception. Stage 5 Q1 records the shipped service script and the warning-only setup check.
