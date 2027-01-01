---
name: vstack-clean
description: Delete proven safe omp checkouts, let agents judge the leftover ones, and clean up expired Scratch and closed Flows in a Tern window beside omp.
disable-model-invocation: true
---

# vstack-clean

A Cleanup run scans the user's checkouts and old files side by side and shows both in the Cleanup window, a Tern pane beside omp. It deletes proven safe checkouts itself when the checkout scan ends. At most 5 investigators judge the leftover checkouts. A checkout that its investigator says to remove starts ticked. The user corrects the ticks there and confirms once. A run stays open until the user finishes it or its omp session ends, and a start while it is open shows the same list.

You start the run, start its investigators once, close the investigation, and report one line. The window owns every tick, confirm, and result. If the user asks you to delete, keep, or list rows, point them to it. This skill publishes nothing to a Flow page.

## 1. Start the run

Run this with the bash tool and a timeout of 3600 seconds:

```sh
bun "$(realpath skill://vstack-clean/scripts/cleanup-run.ts)" start
```

If the user typed an age after the skill's name, append `--age '<age>'` exactly as typed. The command returns when both scans and the comparison of the leftover checkouts have ended, or at once if a cleanup is already open. If it moves to the background, wait for that job.

On a nonzero exit, reply with the reason from stderr, word for word, and end your turn. On exit 0, the JSON holds `run`, `message`, and, when checkouts need a judgment, `packages`. Without `packages`, reply with `message`, word for word, and end your turn.

## 2. Start the investigators

Start one investigator per entry of `packages`. The run hands its packages out once, so never start a second investigator for a package, also when one fails.

Each investigator gets this role brief, with the `run` id and its own `package` number filled in: "You are a read-only investigator of leftover checkouts. Judge every checkout in package `<package>` of Cleanup run `<run>`. Read skill://vstack-clean/references/investigation.md first and follow it. It holds the three commands you may run on the Cleanup run."

With two or more packages, use the Fan-out line. With one package, use the single-subagent line below it.

Before this step, read skill://vstack-fan-out.

Fan-out (skill://vstack-fan-out): parts: one per package. One `task` call; `tasks[]` has one item per part, each with `agent: "vstack-scout"`. Each `task`: the role brief above, the vstack root. Wait for every result. If they cannot start, stop: do step 3, then add why the investigators could not start.

Spawn one `vstack-scout` via `task` (`agent: "vstack-scout"`): the role brief above, the vstack root. Wait for its result. If it cannot be spawned, stop: do step 3, then add why the investigator could not start.

The findings go straight to the run. Judge nothing yourself, and submit nothing for an investigator that failed.

## 3. Close the investigation

Closing marks every checkout without a finding as not checked, so do it only after you have a result from each investigator, also from a failed one. A wait can return after the first result. Count the results against `packages`, and wait again until none is missing. Then run:

```sh
bun "$(realpath skill://vstack-clean/scripts/cleanup-run.ts)" close <run>
```

Reply with its `message`, word for word, and end your turn. Ticking and deleting need no further turn from you.
