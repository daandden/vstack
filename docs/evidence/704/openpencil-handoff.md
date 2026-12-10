# OpenPencil handoff for spec #704

The OpenPencil implementation of [spec #704](https://github.com/daandden/vstack/issues/704) stopped when the maintainer chose to replace OpenPencil with Doop. This branch preserves the OpenPencil work for reference. It does not implement Doop or supersede the [Design standard ADR](../../adr/20261202-openpencil-designs-follow-a-manifest-checked-standard.md). No PR was opened, and the spec and its tickets remain open.

## What the branch contains

| Ticket | Commit | Change |
| --- | --- | --- |
| [#705](https://github.com/daandden/vstack/issues/705) | `62cb8c8d` | Check saved product candidates against the Layout manifest. |
| [#706](https://github.com/daandden/vstack/issues/706) | `98d38963` | Check the Coverage register against the design. |
| [#707](https://github.com/daandden/vstack/issues/707) | `fb3f20fe` | Seed product candidate drafts. |
| [#708](https://github.com/daandden/vstack/issues/708) | `62830b87` | Add the Design standard verification journey. |
| [#709](https://github.com/daandden/vstack/issues/709) | `20ffbae2` | Detect the candidate's Design profile from the saved file. |

The [OpenPencil Utility](../../../plugin/skills/open-pencil/SKILL.md) guides the product and feature profiles. Its seed script builds the initial layout, and its candidate checker validates the saved `.fig` before agreement. Agreement still binds the Design baseline to the SHA-256 of the exact file. A targeted edit to a pre-standard file does not migrate it without separate agreement.

Later fixes added named-document Preview checks, updated the agreement and migration flow, and switched the [verification driver](../../../.omp/skills/verify-vstack/features/open-pencil.md) to the maintainer's logged-in PikPak CLI. Commit `1660cdf4` routes fixture calls through OpenPencil's app-started MCP server so the app can ask permission to open or save files.

## What passed and what did not

At `1660cdf4`, `bun run test` reported 1,879 passed, 1 skipped, and no failures. `bun test tests/open-pencil-fixture-relay.test.ts` passed all six tests, and `bun run typecheck` passed. After the maintainer clicked Allow in OpenPencil 0.18.0, the live relay probe created, saved, and closed a disposable file. The file was then removed.

The final independent run did not return a Verdict. The live app-server connection did not expose `eval`, which the fixture and seed steps require, so the fixture stopped before creating a tab. Anthropic then returned HTTP 429 and the Verifier exited. That attempt did not start a design-model session or a PikPak drive. The relay filters `list_documents` responses but forwards other calls as-is. A filtered listing does not prove that arbitrary `eval` code can reach only disposable documents.

## What may carry over to Doop

The Layout manifest, Coverage register, product and feature profiles, and agreement on an exact saved artifact are the parts to evaluate independently of OpenPencil. The `.fig` reader, MCP seed calls, Preview guard, and fixture relay are OpenPencil-specific. The existing proof does not establish that any of those integrations work with Doop.
