# Use a Design baseline

The spec gives the reference kind, the store as `standard` or `private:<topic>`, and per file its locator, SHA-256, and frame state, plus the required behavior and token mapping.

1. Resolve each locator. `standard` files sit in `${VSTACK_DESIGN_BASELINES:-$HOME/.local/share/vstack/design-baselines}`. `private:<topic>` files sit in `<vstack root>/artifacts/<topic>/design-baseline/`. Before a Verifier starts, its caller copies the agreed objects into `.design-baseline/` in the Shared checkout, a path the project ignores in git. The Verifier declares `.design-baseline` in its `worktree.ts --inputs` file and reads only that copy in its head checkout. A missing copy refuses at preflight.
2. Before using a file, run `bun "$(realpath skill://doop/scripts/design-baseline.ts)" verify --sha256 <sha256> <file>`. A missing, unreadable, or changed file blocks the affected work. Report the failing step, the file, and both digests. The live canvas, a new export, or another file is never a substitute. This step needs no Doop server or credentials.
3. Keep the files read-only. Copy one to a temporary directory when a tool needs a writable path.
4. Compare the appearance at each agreed frame state:
   - Standard mode: render each HTML file in a browser with network access denied, at the recorded viewport and theme. Compare it with a capture of the build in the same state.
   - Private mode: compare a capture of the build with the image for the same frame, viewport, theme, and state.
5. Test keyboard, focus, and form behavior separately against the written requirements. Report visual and behavior failures separately. A matching image proves no behavior.

If a UI SDK beta breaks an agreed behavior, keep the last proven package lock and report the failure to the current owner. Do not switch to Reka.
