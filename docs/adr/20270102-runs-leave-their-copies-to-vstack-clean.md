---
status: accepted
---

# Runs leave their copies to vstack-clean and do not report on cleanup

The user decided this in the `stop-cleanup-talk-b4912a` grill on 2027-01-02. Every run that used isolated workers had to release each worker's checkout, prove that it was gone, and list the outcome in its final reply. From 2026-12-19 to 2027-01-02, omp refused 28 of 43 release requests because the finished agent's job row had expired. At least 12 sessions then told the user about checkouts that were still on disk.

A run no longer releases worker checkouts and no longer mentions cleanup. `/skill:vstack-clean` is the only vstack tool that deletes them, and only the user starts it. omp can still remove a checkout by its own rules. A run still saves useful work outside the checkout before it finishes, and it still says where work is that has not landed.

A failure to delete a Verifier's own head checkout no longer makes its proof unavailable. The failure stays in the saved record, and the copy posted on a PR leaves it out. In two recent runs that deletion was the only failed step, and each run needed another full verification.

This amends these decisions:

- [ADR 0007](0007-isolated-subagents-write-artifacts-through-the-vstack-root.md) and [ADR 0022](0022-implement-specs-main-agent-only-orchestrates.md): the parent still owns its workers' results, but it does not release their checkouts. ADR 0007's rule that a `cleanup_error` makes the run UNAVAILABLE goes too.
- [ADR 0043](0043-an-independent-verifier-owns-final-proof-at-every-end-state.md): `cleanup_error` no longer affects acceptance. Every required proof step still has to pass.
- [ADR 0059](0059-vstack-requires-ovnfs-for-isolated-work-and-its-own-checkouts.md): its note about failed releases no longer applies, because runs request none.
- [ADR 20261125-every-vstack-question-passes-the-settle-or-ask-test](20261125-every-vstack-question-passes-the-settle-or-ask-test.md): a run no longer releases its own settled worker clones or reports the ones it kept. Closing proved tickets stays.

## Considered options

- Repair automatic deletion at the end of a run. It needs fixes for [#796](https://github.com/daandden/vstack/issues/796), [#797](https://github.com/daandden/vstack/issues/797), and the expired job rows. Every run would keep paying for the safety checks, and a failed deletion would still need a report. Scratch would still need `/skill:vstack-clean`, because it is kept for 15 days so that work can continue.
- Try one release in silence. About two of three attempts failed, and two tools would keep deleting the same checkouts.

## Consequences

- A worker checkout that omp does not remove stays on disk until the user runs `/skill:vstack-clean`, which works only in Tern. In two live runs on 2027-01-02, omp removed every worker checkout when the parent session exited normally. Checkouts from earlier sessions were still on disk, so runs do not rely on that.
- A program that a worker leaves running can hold memory until its omp session ends, and it keeps its checkout in use. Workers therefore stop what they start before they return. A service that the brief names as still needed is the exception, and the run that asked for it stops it.
- Locating a worker's checkout stays, because triage and interrogate use it to prove where a command ran. #796 still affects that use.
