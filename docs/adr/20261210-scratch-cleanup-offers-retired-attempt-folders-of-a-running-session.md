---
status: accepted
---

# Scratch cleanup offers retired attempt folders of a running session

The maintainer chose this while triaging #726 on 2026-12-10. The #690 implement-spec run had written 18.2 GiB of Scratch over ten days, and cleanup offered none of it because a session row ages by its newest file and is never offered while the session holds a lease. Of that, 6.7 GiB sat in 15 superseded attempt folders. Now the run that owns an attempt folder marks it retired once a later attempt of the same ticket, repair, or review wave has landed, been held with a stable patch copy, or been abandoned, and nothing the run still uses points into it. Scratch cleanup lists each retired folder as its own row, even while its session holds a lease. A session row never includes its retired folders. Before deleting a ticked retired row, cleanup rebuilds it and deletes nothing unless the mark, folder identity, and every file's size, time, and identity still match. Deleting a session row keeps every unticked retired folder and the session mark that owns it. The user still ticks every row.

This amends [ADR 20261123-scratch-cleanup-offers-one-row-per-omp-session](20261123-scratch-cleanup-offers-one-row-per-omp-session.md), where a row was exactly one omp session's Scratch. Unmarked Scratch keeps that rule.

## Considered options

- The run deletes superseded attempt folders itself at reconciliation. Rejected: an agent would delete Scratch without the user's confirmation, and an earlier attempt's red evidence would be gone for good if a later step needed it.
- No retirement. Rejected: superseded output of a long run would stay until the whole session aged out.

## Consequences

- Only the owning run decides retirement, because only it knows that a later attempt links into an earlier one, as a baseline symlink does.
- A session can remain with only its mark and retired folders after its session row is deleted.
- The final attempt of a landed ticket stays in the session row, since the close-out report and the accepted Verdict cite its evidence paths.
