# Read the Flow page

Read this reference when navigating the page or explaining its keyboard controls.

The Flow title in the bar links to **Overview**. The bar also names the current view. A Stage uses its recorded ticket title when available. Hover a truncated name to read it in full.

The **Needs you** pill counts open questions and blockers that no question covers in this Flow. If only you can clear a blocker, press the pill to see the steps, what the agent tried and which work waits. If omp closed the agent's session before its Stage was finished, the pill counts that too and opens the Stage. The pill opens a stopped session first, then a blocker that only you can clear, then an open question, then any other blocker. Within each kind it opens the oldest, even in another Stage. The pill disappears when nothing waits on you in this Flow.

A link with no fragment opens **Overview**. Every view starts with the recorded goal, if any, and one status line that says what needs your attention. On the Overview, that line names the same item as the pill and links to it.

The Overview lets you catch up on the whole task:

- **What you have now** comes first once the task has shipped, with its pull requests.
- **Where it stands** links the finished and current Stages and names the planned steps. It draws a small set of tickets as a map and lists a larger set as rows. Once the task has shipped or closed, the heading reads **How it got there**.
- **New since you last looked** lists what changed after your last visit.
- **Decided so far** has one row for each Stage with its answer count and short result. Open a row to read its questions in place. **Agent decisions** lists what the agent chose for you.
- **Later, not a ticket yet** lists ideas for after the current tickets.

Choose **Progress** in **Contents** to read the recorded tasks, pull requests and checks. It keeps authored reports separate from the host's read-only observations.

A red **Stopped** line means that omp closed the session before the work was done. The line names the ticket in progress and the saved ones. Open the session again and type "continue". A crash leaves no such line. When you stop a task yourself, the line turns grey and gives your reason and what is kept. A closed task has a green line with its close time and, if it shipped, the merged pull requests. After a task is opened again, the Overview says what for, and your earlier decisions still count.

A Stage shows one open card. The first waiting question takes precedence over the latest Result. **Earlier in this Stage** and **Later in this Stage** open in place. Records keep their first-publication order. A labelled boundary separates older records whose order was not recorded. Follow a fragment link to open the view and folds that hold its target.

A running Stage shows each ticket's current work and the tickets it depends on. A narrow pane lists the same dependencies after each ticket. Numbered checks appear newest first. Open a failed check for its evidence. Expand a group of older failures or answers to read each one, or open the build timeline for individual steps.

In a round with several questions, follow the short links on the card to read ahead. When the picker reports its position, the page follows its moves. A link takes you back to the question in the picker. You can still change your picks until you send them. If you send part of a round, the next form contains only the questions you left blank.

Open an answer to read your note and the agent's interpretation separately. A superseded question links to its latest attempt. A timeout, closed picker, or empty answer leaves the question waiting. A question the agent took back shows the reason.

Open **Agent decisions** on the Overview. To reopen D2, write "D2: ask me" in a picker note. The new question links to your answer. D2 stays in history and the other numbers stay the same.

Corrections also mark Backgrounds, Topic notes, question context, answer readings, Assumed picks, and close decisions. Follow **Correction** to the published replacement and its reciprocal link to return. A corrected answer reading is current in Overview and the question's answer area. **Original agent reading, no longer current** retains the earlier interpretation beside the unchanged user response. Affected historical summaries keep their recorded text and provenance, mark that a Correction affects them, and show the current answer separately. A withdrawal grants no permission. A new decision still needs an explicit re-ask.

**New since you last looked** names each new or revised entry, and each ticket or task that changed state, with its new state. It shows five rows and folds the rest. Anything that waits on you stays under **Needs you** instead. The list is absent on a first visit and when nothing changed. If the browser cannot keep your last visit, a notice says so. The comparison uses browser-local state and changes no shared Flow records.

A revised Result says what changed and why. **Earlier versions, do not use** lists the versions it replaced, newest first. Open a row to read what that version changed. Its time links to the whole old version, with its citations and attachments. A version from an older Flow has no recorded change, so its row shows its summary.

A Document that was never revised stands open in its Stage. A revised one shows its change, and **Read the whole document** opens the full text as its own view. The link uses the Document's own name, such as **Read the whole spec**. Press `g` there to list its headings and go to one. Choose **← back to what changed** or press Escape to return to where you were.

To compare the text itself, open **Compare revisions** on a revised Result and choose an earlier snapshot. For a Document, open the old version and choose **Compare with the current version**. The comparison strikes through removals and underlines additions.

The Focused Stage is the Stage the page shows. In a Stage, `n` cycles only that Stage's open questions and wraps to its first. When the Stage has no open questions, `n` stays put. A Stage link, a fragment, or `h` and `l` changes the Focused Stage.

When a content update publishes a new open question in the Focused Stage, the page selects it and scrolls to it without a key press, even if you are reading another block. Questions in other Stages and questions becoming answered, retired, or superseded do not move the page. While focus is in an input, textarea, select, or editable content, the page holds navigation, including fragment changes from outside the page. When focus leaves editable content, the page applies only the latest held move.

On Overview and Topics, `n` uses the Flow-wide order: newest in-progress Stage first, then older in-progress Stages. Once it opens a question's Stage tab, the next `n` stays in that Stage. Finished Stages, retired questions, settled answers, and superseded asks are excluded in both cases. Stage labels include ticket ids when known. Unticketed repeats get distinct labels.

Choose **Stages** or press `m` to open **Overview**, **Topics**, or a Stage. The menu lists the Stages from oldest to newest, each with its result or current state. The last line names the planned steps. A Stage that waits for you names its open questions.

Choose **Contents** or press `g` to list the parts of the current view in page order. Each question shows its answer, and a link leads to a later question that changed it. While a round is open, the menu says which question is in the picker now and which comes next. If the picker does not report its question, every open question says **waits for you**. Choose an entry to open it, including inside a fold.

Choose **Reader** to switch the theme or turn single keys off. The theme follows the system preference until you pick **Light** or **Dark**. The browser remembers your choice.

Use `j` and `k`, or the down and up arrows, to move through menu rows. Enter follows the focused row. Escape or a click outside a menu closes it, and focus returns to where it was. With menus closed, `j` and `k` move between reading stops, and `h` and `l` move between views without wrapping. These shortcuts do not interrupt text entry or media controls.

Diagrams keep their label size on a narrow page. A diagram can have a separate narrow drawing. Otherwise the page lists the parts of a flowchart in arrow order. Scroll inside a wide historical drawing or focus it and use the arrow keys.

A question shows its full explanation, Today facts, Term notes and links to the Background, Results and Topic notes. On a repeated question you see each earlier answer beside what came of it. Each option shows its effect, the reason for a recommendation if present, its pros and its cons. Answer in the picker.

Click a figure or focus it and press Enter to enlarge it. Click or press Enter again to zoom in or out. Drag or use the arrow keys to move. The small map shows which part you see. Choose the caption or **Source** to see the origin. Escape and **Close** return focus to the figure.

Old links to Details, Why and Sources open the question. To see the source of a Today fact, run `flow-page show`.

If the host stops answering, the reader keeps the last content and shows **The page server stopped** until it reconnects. If the page opens but cannot connect, ask the agent for the link or run `flow-page bound` and reload.

When a new version is ready, the page says so. It loads the new version when you move to another entry or reload. If the browser cannot save your place, the reader waits instead of reloading on its own.

## Saved Reader comments

Use the picker's note for feedback. The reader does not display or accept comments. You can skip a quiz in the picker. The page shows saved attempts and writes nothing to the Flow.

`flow-page show` lists comments from earlier releases in `reader_comments`. Each record has `id`, `stage`, `result`, `revision`, `anchor`, `text`, and `time`. The anchor identifies the whole block, an entry, or a quoted passage. `edit` identifies the focused edit's Flow revision, or is `null` before a focused edit. If capture times cannot identify an older comment's version, `show` returns `version_unknown: true` instead of `edit`. Saved comments never answer a question or count as consent.
