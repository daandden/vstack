---
status: accepted
---

# vstack opens a checkout only where omp cannot

After the ovnfs daemon ran v0.10.0 behind a v0.11.0 CLI for about 18 hours, the maintainer asked vstack to depend less on ovnfs, because omp already makes Isolated clones through ovnfs and ovnfs updates often. In the `vstack-ovnfs-integration` grill on 2026-11-26, the maintainer chose to split vstack's checkouts by lifetime instead of routing every flow through vstack-worktree. omp Isolated clones handle short-lived execution: triage repros, code-review's executed Blast radius, Wayfinder's Standard-mode landing, and interrogate replay. code-review's static axes read the pinned commit's Git objects and need no checkout. vstack opens a direct ovnfs view only for the Verifier's head tree, the Merger's disposable view, and the Private-mode app-bound prototype. omp offers no equivalent for these: its agent call takes no revision or input list, the Merger lands from the Shared checkout, and the prototype must survive sessions.

This amends [ADR 0059](0059-vstack-requires-ovnfs-for-isolated-work-and-its-own-checkouts.md). The rest of ADR 0059 holds: clean-wt's guards, snapshot retention, the `ovnfs/` remote exclusion, public-CLI-only use, and the locked Python restore. The `omp wt add` fallback is removed, so a failed `ovnfs new` stops the caller. No vstack-worktree caller used the fallback or the branch modes in 579 recorded opens. All direct ovnfs calls go through one adapter that uses `new` without `--rev`, `rm`, `ls`, `status`, and `version`. vstack-worktree refuses to open a view when `ovnfs --json version` and the daemon's `build_version` differ, and never restarts the daemon. The worker locator keeps omp's private run-record hash until omp exposes a supported agent-to-checkout identity and a release receipt.

## Considered Options

- Keep vstack-worktree for every flow, with the fallback removed and the build check added. Rejected: seven flows would stay coupled to direct ovnfs.
- Route every flow through omp Isolated clones. Rejected: the Verifier cannot prove an exact commit with only declared inputs, and a prototype cannot outlive its agent.
- Use `omp worktree add`. Rejected: it creates a linked Git worktree registered in the source's Git directory even with `worktree.clone: true`, and one made inside an Isolated clone is orphaned when the clone goes.
- Open views with `ovnfs new --rev`. Rejected: `--rev` drops untracked files and takes ignored inputs from the root folder rather than the caller's checkout.

## Consequences

- Each flow that leaves vstack-worktree keeps its old step until its omp-clone route passes a proof run.
- Retiring the three remaining direct views depends on omp features: starting a clone at an exact commit with a declared input set, a host-owned command workspace, and a durable named workspace.
