---
name: emil-design-eng
description: "Use when building or polishing a web control, deciding whether it should move, or implementing one animation, transition, hover, or press state."
---

# Build and polish one interaction

Adapted from [Emil Kowalski's emil-design-eng](https://github.com/emilkowalski/skills/tree/eb6314c1d9843e030db9bf23ce69b6185baaa3e4/skills/emil-design-eng). The [MIT notice](LICENSE) ships here.

Work inside the current task. Its owner retains planning, edits, review, Verify, and evidence. Keep the user's scope and stack. Use skill://choreograph for several coordinated effects, skill://gestures for direct manipulation, skill://mobile-native for mobile web, and skill://apple-design for Apple-style materials, typography, and feedback. For existing motion across a diff or app, use the review or audit guide in skill://improve-animations respectively.

## Decide in order

1. **Frequency.** Keyboard actions and interactions used 100 or more times daily, including command palettes, stay instant. For tens per day, such as list navigation, use little or no motion. Occasional dialogs, drawers, and notifications can use short transitions. Reserve expressive moments for rare or first-time events.
2. **Purpose.** Name feedback, spatial continuity, state indication, avoiding a jarring change, explanation in marketing or onboarding, or rare delight. Do not move data people are reading or acting on for decoration. If either test fails, give the reason and use instant feedback or a static cue. Otherwise choose one approach and explain it briefly.
3. **Tool.** Reuse the project's accessible component or a semantic control. Library choice belongs to skill://web-fullstack. Install nothing for motion. Use CSS transitions for toggles, color, hover, and press. Try `@starting-style` for supported entry lifecycles. Use CSS keyframes for predetermined one-shot playback, WAAPI for programmatic control, and an existing library for springs, coordinated layout, exit ownership, or gesture values. Check installed versions and matching docs first.
4. **Properties.** Start with transform and opacity when visually equivalent. Name each property. Omitting it implies `all`. An anchored panel scales from its trigger, a centered modal from its center. Prefer 0.9 to 0.97 scale with opacity zero over `scale(0)`. Scaling distorts text and does not reflow adjacent content. A disclosure can need height, a reveal can use `clip-path`, and a crossfade can use a small measured blur. Check target-engine behavior. Neither property spelling nor library name proves compositing.
5. **Timing.** Reuse project tokens. Read sections 2 and 4 of [the shared motion rules](../improve-animations/RULES.md) for exact curves, budgets, exceptions, and spring settings. Define every variable you use. Avoid a slow ease-in start. Use ease-out for entry and exit, ease-in-out for movement, ease for hover or color, and linear for progress. Match the component and product. Routine dashboards rarely need bounce.
6. **Interruption and exit.** Retarget from the displayed value. Restarted entry keyframes can jump. Preserve spring velocity during gesture reversal. Exit through the same edge, usually faster, such as 200ms after a 250ms entrance. A deliberate hold takes longer than its reset. Keep functional state immediate. Restore focus and prevent closed content from accepting clicks or focus. Opacity alone is insufficient. Make closing content inert as appropriate, transition `visibility` to `hidden` at exit completion or unmount it, and cancel stale cleanup on reopen.
7. **Input and accessibility.** Give presses immediate feedback. Preserve names, visible focus, keyboard control, announcements, cancellation, and honest pending state. Gate hover with `@media (hover: hover) and (pointer: fine)`. Under reduced motion remove movement, scaling, and decorative stagger. An instant change is valid. Keep brief opacity or color feedback where useful. Branch scripted effects too. Match the specificity of start and end selectors. Restate the whole transition when changing properties so durations and `allow-discrete` stay paired.

## Build and observe

Read [RECIPES.md](RECIPES.md) for press, popover, tooltip, modal, drawer, toast, accordion, stagger, hold, tab, reveal, comparison slider, drag dismissal, crossfade, or programmatic playback. Read [TECHNIQUES.md](TECHNIQUES.md) for component polish, transforms, clipping, 3D, blur, springs, rendering cost, or debugging. Inspect a working interface when uncertain. Reuse the reason for its behavior rather than copying its look.

Emil guidance takes precedence over good-css for CSS and motion under ADR 0074-emil-derived-skills-are-visible-utility-skills-and-hold-over-good-css. Resolve disagreements using target-browser evidence under ADR 0051. Preserve evidence-backed blocking decisions under the review guide in skill://improve-animations. A blanket property rule cannot block a supported clip-path or intrinsic-size technique.

For advice alone leave code untouched. Give a `Before | After | Why` table with locations and observations unless the review owner requires its own format. For authorized work implement the choice, then report frequency, purpose, driver, properties, timing, interruption, and reduced motion briefly. Check ordinary use, keyboard, cancellation, rapid reversal, reduced motion, and relevant touch behavior through the project's Verify owner. Keep actions and outcomes with that owner's evidence. Name untested scenarios. Reading code does not prove the interaction works.
