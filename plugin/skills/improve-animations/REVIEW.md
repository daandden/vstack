# Review motion

Read [the shared rules](RULES.md). Review the named diff, file, or component without edits. If no target is named, use the current branch diff. Leave non-motion code and reviewer delegation to the existing review owner. Inspect every changed animation and the unchanged interactions needed to understand it.

## Judge each interaction

1. Name its purpose. Repeated decoration that delays a response can block.
2. Check frequency and keyboard activation. Shortcuts and high-frequency actions stay instant.
3. Assess entry and exit easing, especially a slow start while the user waits for feedback.
4. Compare duration with the component's budget and exceptions, including drawers and toasts.
5. Check press feedback, initial scale, and origin. Exempt centered modals from trigger alignment.
6. Name the element and action that interrupt it. Test reversal, repeated triggering, and gestures rather than blaming a new sibling for restarting it.
7. Inspect implicit and explicit `all`, layout changes, blur, inherited variables, and busy-page drivers. Apply the Motion version and browser qualifications in the catalog. A supported clip-path, measured height, or library shorthand alone cannot justify a block.
8. Check movement under reduced motion, hover gating, entry and restored focus, cancellation, and whether closed content still accepts input.
9. Distinguish deliberate holds from quick release and cancellation. Check for stale completion and repeated holds.
10. Check product character, timing consistency, and actual group and crossfade behavior. A pure fade, built-in easing, or omitted stagger alone is not a violation.

Observe ordinary use, keyboard input, reduced motion, and interruption through the owner's Verify evidence. Inspect frames when timing is unclear. For cost claims require traces or frame measurements. Identify assumptions about mounting and triggering. If evidence is missing, state what remains unassessed.

## Findings and decision

Use the owner's format and severity rules. In skill://code-review both coordinator and delegated Standards reviewer read this guide and the catalog. Use the Standards axis and its `blocking` field. Preserve all other axis states. Give `file:line`, the applicable rule, observation, user impact, remedy, evidence, and explicit blocking decision. For standalone comparison use a `Before | After | Why` table, one row per issue, then the verdict. Do not duplicate finding cards.

Prioritize responsiveness and continuity regressions, needless motion, demonstrated rendering cost, interruption and timing, origin and cohesion, and accessibility. Accessibility defects can block at any rank. Prefer deletion, reduction, easing repair, origin or scale correction, interruption repair, a cheaper equivalent driver, asymmetric timing, then polish where applicable. Preserve accessibility throughout.

Make a suggested fix work as written. Define variables or inline the exact curve. Include closed-state visibility and focus handling in the remedy for `scale(0)`. Removing an entrance must not strand content at opacity zero.

**Block** a demonstrated keyboard or high-frequency animation, delayed response, disruptive scale or restart, unhandled reduced motion, or rendering defect with applicable evidence, user impact, and an effective remedy. Motion findings are not advisory by default. Explain supported browser-specific exceptions and keep them nonblocking. **Approve** the assessed motion only when applicable rules hold and necessary evidence is available. Otherwise report the missing check, not a clean result.
