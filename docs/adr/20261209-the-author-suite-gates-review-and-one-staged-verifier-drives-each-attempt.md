# The author's full suite gates review, and one staged Verifier drives each attempt

> [ADR 20261212-implementation-checks-follow-omp-and-costly-approval-covers-the-use](20261212-implementation-checks-follow-omp-and-costly-approval-covers-the-use.md) replaces the unconditional full suite with sufficient checks that omp permits. The staged Verifier still owns independent proof.

The user chose this in the `reduce-verifier-friction-79fe6c` grill after a review of 21 Verifier dispatches in 30 omp sessions. Only one passed, and only two FAILs judged the change. The rest stopped on the Verify skill's driver scripts, a credential, a suite stop, a frozen plan, or a lost worker, often after a 15 to 25 minute suite had run again. This amends [ADR 0043](0043-an-independent-verifier-owns-final-proof-at-every-end-state.md).

The full test suite runs once per delivery, in the Shared checkout before review, for implement and implement-spec. A failing suite is fixed until it passes before review starts. Review fixes keep their typecheck and covering tests. The Verifier runs no test suite. Its independent proof is the build, Doctor, the Verify skill's readiness checks, and the journeys that drive the change the way a user would, on the committed head. The Verdict record cites the author's suite evidence and its tree without counting it as Verifier proof.

Each attempt is one isolated Verifier that runs cheap checks first: admission before spawning, then readiness, then journeys. It writes progress, stops, and pending forms outside its clone, and a watcher wakes the coordinator, which alone asks. One coordinator is active per delivery. A lost Verifier uses the existing single own-run infrastructure recovery. Retry limits are unchanged.

## Considered Options

- A Verification run that seals proof in batches, each in its own isolated Verifier, and reuses sealed batches on the same head. The user first chose it, then chose the single staged Verifier once the suite left the Verifier. Without the suite, reuse saves minutes per lost attempt, while each extra isolated launch costs 30 to 240 seconds and adds a new record contract.
- An omp-owned durable Verifier job. omp cannot restore an isolated job after its eval kernel dies or attest checkpoints today.
- Keeping the Verifier's suite and dropping the author's. The user preferred one suite that must pass before review over finding suite failures after commit, where they spend the single repair-and-retry.
