---
name: vstack-clean
description: Clean up expired Scratch and closed Flows in a Tern window beside omp.
disable-model-invocation: true
---

# vstack-clean

A Cleanup run lists the user's expired old files in the Cleanup window, a Tern pane beside omp. The user ticks rows there and confirms the deletion. A run stays open until the user finishes it or its omp session ends, and a start while it is open shows the same list. You start the run and report its one line.

1. Start the run with the bash tool and a timeout of 3600 seconds:

   ```sh
   bun "$(realpath skill://vstack-clean/scripts/cleanup-run.ts)" start
   ```

   If the user typed an age after the skill's name, append `--age '<age>'` exactly as typed. The command returns when its scan ends, or at once if a cleanup is already open. If it moves to the background, wait for that job.

2. End your turn with one line. On exit 0, reply with the `message` from the JSON, word for word. On any other exit, reply with the reason from stderr, word for word.

The window owns every tick, confirm, and result. If the user asks you to delete, keep, or list rows, point them to it. This skill publishes nothing to a Flow page.
