# Run isolated workers

The parent owns the result of every Isolated clone it starts. Apply this contract to every start, including retries and early stops.

## Before the start

Require the `ovnfs` and `isolation backend` checks in setup-vstack's machine report to pass. To check them, run `bun "$(realpath skill://setup-vstack/scripts/machine.ts)" --json`. If either fails, stop and point at `/skill:setup-vstack`. Keep `isolated=True, apply=False, merge=False`. omp creates the checkout and fails the task if ovnfs fails. vstack adds no fallback.

Put this line in every isolated worker's Brief, and name each service that later work still needs:

> Before you return, stop every program you started, except a service this brief names as still needed.

The run that asked for such a service stops it when the need ends.

## While the run needs the worker

Record each worker's agent id, role, ticket or review wave, patch path, and evidence path in the run record. Take a patch path only from omp's completion notice.

Keep a worker available while a question, conflict, or follow-up needs it.

Before the run finishes, save all useful work outside the worker's checkout: patches, answers, logs, and evidence. Copy a held or retry patch to a stable Scratch path. If omp captured no patch, locate the checkout with `status` and copy the useful files from it. This applies to rejected, failed, superseded, and unapplied work too.

## Read-only status

Run `status` from the same Git toplevel and worktree base that started the worker:

```sh
bun "$(realpath skill://vstack-fan-out/scripts/worker-clone.ts)" status <agent-id>...
```

It prints `{repo, base, listing, workers}`. Each worker has `id`, `clone`, `identity`, `state`, and a diagnostic `reason`. `state` is `present` or `unknown`. `identity` holds the ovnfs checkout `name` and `path`, plus the omp run `record` path. `clone` and `identity` are null until the worker is located. `unknown` is an evidence gap, so never guess a path from it.

The shared `scripts/checkout-locator.ts` discovers checkouts for worker status and `/skill:vstack-clean`. Worker status uses ovnfs only. The checkout cleaner also finds legacy APFS copies. The base follows `OMP_WORKTREE_DIR`, else `omp config get worktree.base`, else `~/.omp/wt`.

On omp 18.17.0, a worker's run record is `base/t<hash>/.omp-ovnfs-checkout.json`. The hash is the last nine hexadecimal digits of `Bun.hash(absoluteRepoRoot + "\0" + id)`, padded to sixteen digits first. On Darwin, strip `/private` from the source root only when both spellings resolve to the same directory. The record contains `{command, checkout}`. The locator joins the checkout name to the adapter's ovnfs listing to find its path and source. It requires the source to match the caller's Git toplevel and the path to be a directory. The checkout lives on the ovnfs mount, not under the base, and `omp worktree list` does not list it.
