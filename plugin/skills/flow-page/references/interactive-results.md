# Interactive Result fields, version 1

Read this reference before publishing a `prototype` or `quiz`. Use the common Result and revision fields in [Result fields](results.md).

Use `catalog` to list shapes and `describe prototype --compact` or `describe quiz --compact` for current field contracts. The rules below cover interactions and references between fields.

  - `prototype` has exactly one of `rows`, `demo`, or `artifact`.
    - Use `rows` to try how sample answers open in place. Give one or more examples in reading order. Each needs a unique positive question number `q`, a `title`, an `answer`, and the `detail` a reader sees on opening it. The first row starts open. These examples never answer a Flow question. Only the browser remembers which rows are open.
    - Use `demo` for a state demo with `states`, `start`, `actions`, and optional `values`.
    - `values` are what the demo shows, each `{ name, label, initial }`. `initial` is a number, `true` or `false`, or a string, and fixes the value's type.
    - `states` are `{ name, label, description }` (`description` is optional). `start` names the state the demo begins in.
    - `actions` are the reader's buttons, each `{ name, label, transitions }`. A transition has optional `from` (the states it leaves. Any state when left out), `when` (a condition), `to` (the next state. The same state when left out), and `set` (value changes). An action runs its first transition that leaves the current state and whose `when` holds. With none, its button is unavailable.
    - A condition is `{ "value": "<name>", <op>: <literal> }` with op `eq`, `ne`, `lt`, `le`, `gt`, or `ge` (the last four compare numbers), or `{ "all": [...] }`, `{ "any": [...] }`, or `{ "not": {...} }`, nested at most 4 deep. A `set` change is a literal of the value's type, `{ "add": <number> }`, or `{ "toggle": true }` for a true-or-false value.
    - Names are lowercase letters, digits, and hyphens. A demo has at most 16 values, 32 states, 32 actions, and 16 transitions per action, and every state must be reachable from `start`. Nothing in a demo is evaluated as code: a condition or change written as an expression is refused.
    - The page adds Reset, which returns to `start` and every `initial`. The demo runs in the reader's browser and keeps its state there, also across live updates. Clicking through it answers no question, records nothing in the Flow, and authorizes nothing. A video attachment's playback position stays in the browser the same way.
    - An `artifact` keeps the real HTML bundle, local app route, or terminal launch steps. Read [Runnable artifacts](attachments.md#runnable-artifacts) before publishing an artifact. It is not a second demo and never simulates a missing runtime.

  - `quiz` has `questions`, each with a unique `ref`, `prompt`, `explanation`, and `answer`. A choice question has at least two `choices`, each `{ ref, label }`, and `answer: { choice: "<ref>" }`. Other rules are `{ text: ["accepted answer", ...], case_sensitive: false }` or `{ number: 5, tolerance: 0.1 }`. Text rules trim whitespace and ignore case unless `case_sensitive: true`. Numbers and nonnegative tolerances must be finite. Leave out `choices` for text and number questions.
    - The browser saves attempts locally before sending them to the Flow's separate learning-progress endpoint. A lesson completes when every question in that Quiz revision has a correct attempt. Republished revisions keep their own progress.
    - The page resumes server-saved attempts across browsers and host restarts. When the host is unavailable, the open page queues attempts and retries after reconnection.
    - Learning writes use a Flow-scoped HttpOnly, SameSite cookie issued when the live page opens, with same-origin checks. No write credential appears in page data. Quiz attempts never answer real asks, update workflow tasks, or authorize work.
