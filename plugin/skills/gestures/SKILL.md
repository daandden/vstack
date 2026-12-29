---
name: gestures
description: "Use when building or fixing web drag, swipe, fling, reorder, pull-to-refresh, hold-to-confirm, or sheet interactions that lag behind the pointer, jump on release, or cannot be interrupted."
---

# Build direct manipulation

Apply this guidance to the current web interaction. The existing vstack owner retains scope, edits, planning, review, verification, and evidence. Audit-only work stays read-only; implementation needs the owner's selected scope. This Utility skill creates no separate executor or final proof authority.

Adapted from [Emil Kowalski's gestures](https://github.com/emilkowalski/skills/tree/eb6314c1d9843e030db9bf23ce69b6185baaa3e4/skills/gestures). The [MIT notice](LICENSE) ships here.

## Reuse the existing component

Use the project's existing accessible gesture solution. For a drawer or bottom sheet, inspect and keep the project's installed primitive, such as Base UI's Drawer or Vaul. Reuse its drag, momentum, overlay progress, focus, and Escape behavior instead of rebuilding them. Otherwise keep the installed stack. This skill recommends no new dependency. Adding one needs the owner's normal explicit approval.

Before using any library API, inspect the application's dependency and version and consult matching documentation. Examples below describe behavior, not a stack-independent API contract.

## Separate tracking from release

While the active pointer is down, map movement 1:1 to its displacement. Use an existing motion value or direct transform writes on the moving element. Do not add easing, duration, or a spring to ordinary tracking; that makes the element trail the pointer. Apply resistance only beyond a boundary. An elastic factor near 0.2 is one starting point where the installed library supports it, not a universal API.

Avoid a React render for every pointer move. Keep the functional state declarative, but update high-frequency presentation through the supported motion value or element ref. Updating an inherited custom property on a large parent can invalidate descendants; compare direct element transforms under the actual workload instead of assuming every custom property is expensive.

On release, seed a retargetable spring with measured velocity. Decide in order:

1. A `pointercancel`, including one delivered to Motion's `onDragEnd` when scrolling takes over, goes straight to rest. Skip distance and velocity tests. Treat unexpected capture loss during an active drag as cancellation.
2. Measure the last signed move, not Motion's `info.velocity` averaged over 100ms. Reset the sample on pointer down. Ignore repeated zero deltas. Divide the signed displacement by elapsed milliseconds with an 8ms floor to get px/ms. For Motion, use `info.delta.y` and multiply the result by 1000 for px/s. Use zero after about 50ms without movement.
3. Compare velocity with the signed displacement, such as `info.offset.y`. A fast flick back cancels even past the distance threshold. Otherwise dismiss in a permitted direction on enough travel or a short outward flick with the same sign as the displacement.

Tune these starting values to the interaction. Use one set, not both:

- For a hand-tracked swipe, try a speed above 0.11 px/ms (110 px/s) for either flick. Opposite signs cancel. Matching signs dismiss.
- For a downward Motion drag, try a velocity below -200 px/s to cancel and above 500 px/s to dismiss. For the distance test, start at 40 to 50 percent of the available travel.

Move dismissed content past the viewport edge, not just one card width.

Keep bounce small and normally limited to gesture release. A button-driven close has no gesture momentum and should not inherit that bounce. Smaller elements can need more bounce than large ones for the same apparent effect. A rejected dismissal snaps back promptly. If your release handler owns the settle or the item should stop at release, disable automatic momentum so the library does not compete with it. For compatible Motion versions, check `dragMomentum={false}`.

## Preserve interruption and linked state

A user can catch a closing sheet and drag it back. Retarget from the visible position and preserve velocity when the driver supports it. Restarted keyframes are unsuitable for gesture-touched motion that must be caught. Transitions or a correctly retargeted spring can maintain continuity; test rather than assuming a driver's name proves it.

When tracking by hand, read `getComputedStyle(element).transform` on pointer down. Application state may already hold the destination rather than the current position.

Derive overlay opacity and any background scale from the same drag progress. In an installed compatible Motion version, a motion value and `useTransform` can express this relationship. Do not start an independent overlay animation that drifts when the user reverses. Keep underlying semantic open state, focus, and exit/unmount behavior correct during interruption.

Capture the active pointer, retain its identity, and ignore extra pointers until the gesture ends. Handle release, pointer cancellation, and lost capture. Preserve native scrolling outside the intended gesture. For a vertical drag with horizontal scrolling allowed, `touch-action: pan-x` is one possible policy; inspect the actual scroll region and gesture ownership. Exempt interactive children from drag initiation.

## Existing drawer primitives

For an edge-attached sheet that settles with CSS, use the iOS sheet curve, `cubic-bezier(0.32, 0.72, 0, 1)`, over about 500ms. A small floating drawer can use about 200ms with a curve such as `cubic-bezier(0.165, 0.84, 0.44, 1)`. Match the backdrop, resizing, and content swaps to the same timing family.

Turn off the drawer's CSS transition while the pointer drags so the drawer tracks the pointer without delay. Preserve the primitive's focus trapping, Escape, cancellation, and close lifecycle. A CSS settle can fit these primitives even though a custom momentum-driven release generally uses a spring.

- **Base UI Drawer.** Supply the motion styles for the unstyled primitive. If the installed version exposes `[data-swiping]` on the popup, set `transition: none` in that state. Check that the installed version supports `data-base-ui-swipe-ignore` before using it on interactive descendants. When the version supports axis values, use `data-base-ui-swipe-ignore="x"` on a horizontally scrolling row so a vertical drag there can still move the sheet.
- **Vaul.** Check that the installed version exposes `[data-vaul-drawer]` and `[data-vaul-overlay]` before styling them. Use `data-vaul-no-drag` for interactive descendants only when that version supports it. Do not carry Base UI's axis values over to Vaul.

## Direction, hold, and accessibility

Dismiss along the entrance axis toward the edge the element came from. A toast entering from below can dismiss downward. Keep spatial meaning consistent with the user's action and the component's opening state.

For hold-to-confirm, start a fresh timer and empty linear fill on every press. Fire once from the timer, never from `transitionend`. A second press during reset reverses the transition and the browser can shorten it. Clear the timer on early release, cancellation, or sliding off. Check the pointer against the button's bounds on `pointermove` because touch capture can suppress `pointerleave`. Reset promptly with ease-out. Provide a keyboard alternative and preserve the owner's confirmation boundary.

Keep targets at least 44×44px where possible, enlarging the hit area without forcing visual layout growth. Gate hover effects behind `@media (hover: hover) and (pointer: fine)`. Retain semantic controls, visible focus, accessible names, user zoom, and reachable actions.

Under reduced motion, direct tracking may remain because it follows the user's manipulation. Remove decorative movement, bounce, and long momentum flings. Settle promptly, with an instant change or short supported position or opacity response. This gesture-specific exception does not restore decorative movement in other reduced-motion paths.

## Observe and return evidence

Exercise tracking, short flicks, long slow drags, direction reversal, catching mid-close, boundary resistance, extra pointers, cancellation, scrolling, keyboard use, and reduced motion as applicable. Preserve component state, focus restoration, unmount cleanup, and overlay synchronization. Use a physical phone for claims about touch reliability or high-refresh hardware. Desktop emulation and trackpad input prove only their own scenarios; unavailable hardware stays unavailable.

Include a flick back beyond the distance threshold, a pause before release, scroll takeover, and a second hold during reset. Confirm that leaving the button cancels even under touch capture.

For stutter, use the performance guide in skill://improve-animations and measure the actual workload. For an unclear timing or continuity problem, record and inspect frames. Increasing damping can help an unsuitable spring, but it cannot repair an expensive tracking loop. Report the source location, driver, thresholds with units, observed behavior, and evidence limits through the current owner's format. A loaded skill and code inspection are not UI proof.

Under ADR 0074-emil-derived-skills-are-visible-utility-skills-and-hold-over-good-css, which amends ADR 0051, Emil-derived guidance holds over good-css for CSS and animation. Resolve disagreements among Emil skills through browser-specific behavior and observed evidence, including the tracking exception above. Preserve evidence-backed blocking verdicts under the review guide in skill://improve-animations and the existing final Verifier's proof ownership.
