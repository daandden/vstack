# Read the Flow page

Read this reference when navigating the page or explaining its keyboard controls.

The bar links to **All tasks** and the Flow's **Overview**. It also names the current view. A Stage uses its recorded ticket title when available. Hover a truncated name to read it in full.

The **Needs you** pill counts open questions and blockers that no question covers. Press it to go to the oldest waiting item in this Flow, even when that item is in another Stage. When nothing waits here, the pill counts waiting items in other tasks and opens **All tasks**.

A link with no fragment opens **Overview**. The **Catch-up** starts with Goal, Now, and Next. The Overview also shows the Matt flow path. Below it, **Needs you** lists everything waiting on you. The Overview then shows **Changed since you last looked**, **Status** with its **Progress** fold, the ticket map when recorded, and **Decided**. Progress keeps authored reports separate from the host's read-only observations.

**All tasks** lists the project's Flows in **Needs you**, **Agents working**, **Stalled**, and **Quiet**. Open a row to see its Catch-up and a link to its Overview. A waiting row links directly to its oldest question or blocker.

A Stage shows one open card. The first waiting question takes precedence over the latest Result. **Earlier in this Stage** and **Later in this Stage** open in place. Records keep their first-publication order. A labelled boundary separates older records whose order was not recorded. Follow a fragment link to open the view and folds that hold its target.

Answers arrive without moving the card. The pill and the Catch-up update as waiting items clear. Earlier attempts retain their recorded outcomes. A superseded question links to its latest attempt. To reopen an Assumed pick, name it in a picker note.

Corrections also mark Backgrounds, Topic notes, question context, answer readings, Assumed picks, and close decisions. Follow **Correction** to the published replacement and its reciprocal link to return. A corrected answer reading is current in Overview and the question's answer area. **Original agent reading, no longer current** retains the earlier interpretation beside the unchanged user response. Affected historical summaries keep their recorded text and provenance, mark that a Correction affects them, and show the current answer separately. A withdrawal grants no permission. A new decision still needs an explicit re-ask.

**Changed since you last looked** shows up to three new or revised entries and folds the rest into a count. Items already under **Needs you** get a marker instead of a second row. A first visit or unavailable browser storage gets a notice. The comparison uses browser-local state and changes no shared Flow records.

Open **Compare revisions** on a revised Result and choose an earlier snapshot. The comparison lists changed fields with removals struck through and additions underlined. **Open revision** opens the full earlier snapshot, with its citations and attachments. The current Result remains at its original link.

The Focused Stage is the Stage the page shows. In a Stage, `n` cycles only that Stage's open questions and wraps to its first. When the Stage has no open questions, `n` stays put and the page says so. A Stage link, a fragment, or `h` and `l` changes the Focused Stage.

When a content update publishes a new open question in the Focused Stage, the page selects it and scrolls to it without a key press, even if you are reading another block. Questions in other Stages and questions becoming answered, retired, or superseded do not move the page. While focus is in an input, textarea, select, or editable content, the page holds navigation, including fragment changes from outside the page. When focus leaves editable content, the page applies only the latest held move.

On Overview and Topics, `n` uses the Flow-wide order: newest in-progress Stage first, then older in-progress Stages. Once it opens a question's Stage tab, the next `n` stays in that Stage. Finished Stages, retired questions, settled answers, and superseded asks are excluded in both cases. Stage labels include ticket ids when known. Unticketed repeats get distinct labels.

Choose **Stages** or press `m` to open **Overview**, **Topics**, or a Stage. The menu puts Stages that need you first, followed by those an agent is working on, not-started Stages, and finished Stages grouped by ticket.

Choose **Contents** or press `g` to list the parts of the current view in reading order. Only waiting rows say **waiting**. Choose an entry to open its exact fragment, including inside a fold.

Choose **Reader** to inspect the revision, switch the theme, or turn off single-key shortcuts. The theme follows the system preference until you pick **Light** or **Dark**. The browser remembers your choice.

Use `j` and `k`, or the down and up arrows, to move through menu rows. Enter follows the focused row. Escape or a click outside a menu closes it. With menus closed, `j` and `k` move between reading stops, and `h` and `l` move between views without wrapping. These shortcuts do not interrupt text entry or media controls.

Diagrams keep their intrinsic label size rather than shrinking to fit a narrow screen. Swipe or scroll inside a wide diagram to read the rest. For keyboard panning, Tab to the diagram and use the arrow keys; those keys do not move the page's reading stop while the diagram has focus. Tab out to resume reading navigation. Captured Mermaid source and historical Pele SVGs follow the same rule in both themes.

A question card shows its title and lead, the deciding figure when present, the choices, and the recommendation's reason or why there is no recommendation. The last lines say what the choice takes to undo and what the agent does next. Open questions say **Answer in the omp picker**. The page does not accept Flow answers.

Choose **Enlarge** beside the caption to open a figure. Use **Fit** or a zoom step, and open **Source** for its origin. Escape and **Close** return focus to **Enlarge**.

Open **Details** for the option descriptions and supporting figures. Open **Why I am asking you** for the reason to ask, the evidence checked, and the reason for a re-ask. **Sources** holds links to Background, Topics, and Results. Earlier attempts keep the exact recorded words separate from the agent's reading. Old `-choices` and `-evidence` fragments still open their targets.

If the host stops answering, the reader keeps the last content and marks Next as **Last seen** until reconnect. A reader update waits if the browser cannot save your reading place.

## Saved Reader comments

Use the picker's note for feedback. The reader does not display or accept comments. Quiz progress is the only data the reader writes to the Flow database.

`flow-page show` lists comments from earlier releases in `reader_comments`. Each record has `id`, `stage`, `result`, `revision`, `anchor`, `text`, and `time`. The anchor identifies the whole block, an entry, or a quoted passage. `edit` identifies the focused edit's Flow revision, or is `null` before a focused edit. If capture times cannot identify an older comment's version, `show` returns `version_unknown: true` instead of `edit`. Saved comments never answer a question or count as consent.
