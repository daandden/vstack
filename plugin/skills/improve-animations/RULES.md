# Motion rules

Use these eight categories in every guide. A search match identifies something to inspect, not a verdict. Give exact values and define every token a proposed change uses.

## 1. Purpose and frequency

Name the reason: feedback, spatial continuity, state indication, explanation, or avoiding a jarring change. Keep functional state immediate and controls usable during the effect. Do not move data while people read it for decoration.

| Frequency | Default |
| --- | --- |
| Keyboard initiation or 100+ uses per day, including shortcuts and command palettes | Instant, without opening or closing motion |
| Tens per day, including list navigation and hover | Remove or greatly reduce movement |
| Occasional dialogs, drawers, and notifications | Short purposeful motion |
| Rare or first-time onboarding, success, or celebration | More expressive motion can earn its place here |

## 2. Easing and duration

Use ease-out by default and for entry and exit. Ease-in delays the start of a UI response. Use ease-in-out for on-screen movement and morphs, ease for color or hover, and linear for constant progress. Compare a deliberate effect against the project's tokens and these curves:

```css
--ease-out: cubic-bezier(0.23, 1, 0.32, 1);
--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
```

See [easing.dev](https://easing.dev/) or [easings.co](https://easings.co/) for other curves. A built-in curve can be too weak for deliberate movement but is not itself a defect. Consider color and opacity-only alternatives separately.

| Component | Starting budget |
| --- | --- |
| Press | 100 to 160ms |
| Tooltip or small popover | 125 to 200ms |
| Dropdown or select | 150 to 250ms |
| Modal, drawer, or sheet | 200 to 500ms according to distance and size |
| Toast | Sonner uses 400ms `ease`. Try 200 to 250ms and less travel for repeated save confirmations. |
| Explanatory marketing content | Longer when needed for comprehension |

Keep ordinary UI below 300ms. Check the component exceptions before flagging duration. Exit slightly faster than entry, for example 200ms after a 250ms entrance. Once the first tooltip opens, skip both delay and motion for adjacent tooltips. A faster spinner can change perceived wait, not completion time. Preserve honest pending state.

## 3. Physicality and origin

- Prefer opacity zero with a starting scale between 0.9 and 0.97 over `scale(0)`. Pure fades can be appropriate. Scale affects text and icons too.
- Popovers, dropdowns, and tooltips scale from the trigger. Use `var(--transform-origin)` only when the installed component supplies it. Centered modals are exempt.
- Give pressable controls immediate feedback. Where appropriate use `scale(0.97)` within 0.95 to 0.98 and `transform 160ms var(--ease-out)`. Keep keyboard and reduced-motion feedback nonmoving.
- `translateY(100%)` uses the moving element's own height. Prefer percentages for variable geometry. `rotateX`, `rotateY`, and `transform-style: preserve-3d` can express depth. Test flattening in the target browser.

## 4. Interruption and gestures

Name the element and the second action that changes its target before it settles. Transitions retarget the current value. Restarted keyframes often jump to the first frame. A one-time entrance can use keyframes. A new toast does not restart an existing one. Check the toast that gets pushed up, swiped, or dismissed. For a burst of independent arrivals, consider grouping, shorter travel, or less time.

For entry, `@starting-style` can transition opacity and translation into their resting values. Use a mount flag such as `data-mounted` only where the existing framework and target browser need it. Retargetable springs can preserve velocity for gestures or decorative mouse tracking. Examples for a compatible installed library, not native WAAPI options:

```js
const timed = { type: 'spring', duration: 0.5, bounce: 0.2 };
const physical = { type: 'spring', mass: 1, stiffness: 100, damping: 10 };
```

Keep bounce between 0.1 and 0.3 when appropriate. Avoid it for routine UI. Preserve cancellation and state ownership with every driver.

- Use a timer for a deliberate hold, with a 2s linear fill and a 200ms ease-out reset. Start each hold empty. Cancel on early release, departure, or lost input. Offer keyboard confirmation. A visual transition must never trigger a destructive action.
- Capture one pointer, ignore extras, and increase resistance beyond boundaries. Follow the [release rules](../gestures/SKILL.md#separate-tracking-from-release) for distance, signed velocity, thresholds, flick reversal, and cancellation. See skill://gestures for the direct-tracking exception.

## 5. Performance

Prefer transform and opacity for equivalent results. Name each transition property. Both `transition: all` and `transition: 400ms ease` include unplanned changes. Inspect changing width, height, padding, margins, and offsets for layout and paint. Establish measured cost and user impact before blocking a performance issue.

- A measured-height or intrinsic-size disclosure can move adjacent content without distorting text. `clip-path: inset(...)` can reveal content without resizing it. Measure interpolation, reversal, endpoints, and cost. Browser support does not establish compositing.
- For a visibly doubled crossfade, try a 2px blur. Start below 20px, limit the area, and measure, especially in Safari. Neither number guarantees low cost.
- Updating an inherited custom property on a parent can invalidate descendant styles. Check inheritance and registration. Compare a direct transform write on the moving element under actual load.
- CSS and WAAPI can hand predetermined effects to the browser. `requestAnimationFrame` competes with main-thread work. Dynamic input can justify JavaScript. A WAAPI reveal can use `element.animate([{clipPath: 'inset(0 0 100% 0)'}, {clipPath: 'inset(0)'}], {duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)'})` with suitable cancellation and reduced-motion handling.
- Motion can hand eligible opacity, transform, clip-path, and filter animations to WAAPI, including in `motion/react` components. Before Motion 14.2, HTML `x`, `y`, `scale`, and `rotate` shorthands use a main-thread frame loop. For measured stalls, consider a full transform string or an approved upgrade. From 14.2 the shorthands can combine into one accelerated transform. A full string can use that path in every version. Browsers can decline acceleration. Layout animations (`layout`, `layoutId`), `onUpdate`, `transformTemplate`, inertia, and per-frame motion value updates such as drag and `useTransform` remain on the main thread in all versions. Check installed versions and busy-page traces, not spelling alone.

## 6. Accessibility

Under `prefers-reduced-motion: reduce`, drop positioning effects, scaling, and decorative stagger. Instant changes are valid. Keep meaningful loading and completion feedback. A short opacity or color change can aid comprehension. Branch scripted effects too, for example with an installed `useReducedMotion()` API. Match the specificity of both start and end selectors, such as `.popover[data-starting-style]`. Restate the whole transition when changing the property list so durations and `allow-discrete` stay aligned.

Gate hover motion with `@media (hover: hover) and (pointer: fine)`. Preserve semantic controls, names, focus indication, announcements, and cancellation. A mounted closed panel must not accept clicks or focus. Opacity hides nothing from accessibility APIs, and `pointer-events: none` leaves keyboard access. Restore focus and make the closing content inert as appropriate. Transition `visibility` to `hidden` at exit completion or use the component's semantic unmount. Cancel stale cleanup on reopen.

## 7. Cohesion and tokens

Match product character. A dashboard usually needs crisp feedback. An occasional playful effect can tolerate bounce. Consolidate near-identical custom timings and curves through existing tokens. Check opacity and height together in entering and exiting lists. For occasional groups consider one entrance per container and nonuniform offsets of 30 to 80ms within the total budget in skill://choreograph. Stagger must never delay use. Its absence is not a defect by itself.

## 8. Missed opportunities

Look for abrupt swaps, disconnected trigger and panel, missing press feedback, and rare meaningful completion. Check frequency, purpose, speed, and function in that order. Consider percentage translation or an inset clip for a reveal, hold overlay, comparison slider, or active tab copy. Keep duplicate presentation inert and hidden from accessibility APIs. Separate proposals from defects. Report no opportunities when none qualify.

## Evidence when uncertain

Slow diagnostic playback by a factor of two to five or inspect individual frames for origin, abrupt stops, doubled crossfades, and timing drift. Restore production timing before final proof. Use traces for frames, layout, paint, and compositor claims. Use a real phone and remote browser tools for device gesture claims. A fresh look can help, but do not postpone delivery or treat missing observations as a pass.
