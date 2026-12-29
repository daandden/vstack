# Motion recipes

Read the matching section while implementing that component. Reuse the timing tokens in [RULES.md](../improve-animations/RULES.md#2-easing-and-duration). Apply the [construction guidance](SKILL.md) on keyboard, reduced motion, hover, dependencies, and browser support to every example. These patterns adapt the pinned UI upstream's companion reference.

## Press feedback

A pointer press can transition `transform 160ms var(--ease-out)` to `scale(0.97)`. Scaling also scales the label and icon. Put movement inside `prefers-reduced-motion: no-preference`. Give keyboard and reduced-motion users immediate nonmoving feedback. `:active` works on touch. Hover needs its own fine-pointer gate.

```css
.button:active { background: var(--button-pressed); }
@media (prefers-reduced-motion: no-preference) {
  .button[data-input="pointer"] {
    transition: transform 160ms var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1));
  }
  .button[data-input="pointer"]:active { transform: scale(0.97); }
}
```

Use the project's pressed color and actual input marker. Keep the base response for keyboard activation.

## Dropdown, popover, menu, and select

Use opacity and a scale near 0.95 over about 200ms. Set the transform origin to the trigger's position using the actual component's supported API. Base UI versions exposing `--transform-origin` are one example, not a dependency requirement. Keep focus management and arrow-key behavior with the existing semantic component. Ensure hidden or exiting content cannot receive unintended focus.

## Tooltip

Use the same trigger-relative origin with scale near 0.97 and about 125ms. An initial hover delay prevents accidental activation. Once a tooltip is open, adjacent tooltips should skip the delay and entrance motion. Preserve keyboard-accessible information and dismissal. Do not make critical information hover-only.

## Modal

A centered modal can enter with opacity and scale near 0.96 over 250ms. Fade its backdrop in the same interval. Keep focus entry, restoration, Escape, and modal behavior. Coordinate the exit with the lifecycle to avoid cutting the effect short or leaving a focus trap. Keep keyboard opening instant.

## Drawer and sheet

Use `translateY(100%)` for a bottom drawer's closed position and zero for its open position. The percentage follows the drawer's own size. A short movement can stay under 300ms. For a full edge-attached sheet try `transform 500ms cubic-bezier(0.32, 0.72, 0, 1)` and check the travel. Disable the transition while dragging. Preserve scroll, focus, dismissal, and the correct nonanimated state.

## Toast

Use a transition so another trigger can retarget it. A toast entering from below also exits below. `@starting-style` can express its entry where supported. When the target lifecycle requires it, a mount state can express the same transition. Coordinate stacking height and opacity by observing real additions and removals. The upstream 400ms `ease` toast is a component-specific example, not a default for routine UI. Keep status announcements and avoid delaying access to actions.

For a frequent save confirmation, use shorter travel and 200 to 250ms. An occasional notification can use this entry:

```css
@media (prefers-reduced-motion: no-preference) {
  .toast {
    opacity: 1;
    transform: translateY(0);
    transition: opacity 400ms ease, transform 400ms ease;
    @starting-style {
      opacity: 0;
      transform: translateY(100%);
    }
  }
}
```

## Disclosure and collapse

A height and opacity transition around 200ms can preserve document flow where scaling would distort text or fail to move following content. Keep the animated region clipped. Measure content size only when the target engine and lifecycle require it. Supported intrinsic-size interpolation or an existing semantic disclosure may avoid a measurement script. Validate entry, exit, dynamic content, focus, and rapid reversal in the target browser. Layout cost needs measurement, not a blanket ban.

## Group entrance

Use one entrance per container. For an occasional group, keep the container still when its children enter. Start near an 8px translation with opacity, and vary the delays, for example 0, 50, 90, and 120ms. Use the total timing budget and role guidance in skill://choreograph. Omit decorative stagger under reduced motion and on frequently visited lists. Never block interaction while an entrance plays.

## Hold to confirm

A clipped overlay can show deliberate progress without resizing the button:

```css
.hold-fill { clip-path: inset(0 100% 0 0); }
@media (prefers-reduced-motion: no-preference) {
  .hold-fill { transition: clip-path 200ms var(--ease-out, cubic-bezier(0.23, 1, 0.32, 1)); }
  .hold[data-holding] .hold-fill {
    clip-path: inset(0);
    transition-duration: 2s;
    transition-timing-function: linear;
  }
}
```

Start a new 2s timer on each press, never on `transitionend`. Reversing a draining transition can shorten the second hold. Reset the fill to empty without a transition before setting `data-holding` again. Clear the timer and attribute on early release, cancellation, or departure. Check bounds on `pointermove` because touch capture suppresses `pointerleave`. Fire once only for a completed active hold. Clip an inert, contrasting copy of the label with the fill for legibility. Preserve the owner's confirmation rules, keyboard alternative, and nonmoving status under reduced motion.

## Tab indicator and color continuity

A clipped active-state copy can reveal coordinated text and background without independently interpolating colors. Transition an inset clip around 250ms with ease-in-out. Keep the duplicate presentation `aria-hidden`, inert, and without duplicate IDs or focusable controls. Keep one semantic tab list and correct selected state, keyboard navigation, and panels. Measure geometry on layout changes. This is a browser-qualified clip-path pattern, not a guarantee of compositing in every engine.

## Scroll reveal

For explanatory marketing content transition `clip-path: inset(0 0 100% 0)` to `inset(0)` once over 600ms with ease-in-out. Use an existing `IntersectionObserver` or an installed `useInView` with `{ once: true, margin: "-100px" }` where supported. Keep content visible without JavaScript, under reduced motion, and in daily functional UI.

## Comparison slider

Overlay two images. Position the top one with `position: absolute; inset: 0` and start at `clip-path: inset(0 50% 0 0)`. Set the right inset to the percentage remaining beyond the handle. Track one-to-one without a transition. Keep a labelled keyboard-operable slider.

## Drag to dismiss

Capture one active pointer and ignore extras. Write its transform directly. Increase resistance beyond boundaries. Release capture on end or cancellation.

Follow the [release rules](../gestures/SKILL.md#separate-tracking-from-release) for sampling, thresholds, flick reversal, and cancellation. A supported spring can settle with carried velocity. Preserve scrolling, reduced motion, and a non-gesture dismissal control. See skill://gestures for sheets, snap points, and reordering.

## Crossfade

If overlapping states cannot blend cleanly with opacity alone, a small blur around 2–5px can soften the overlap. The upstream's under-20px guidance is a starting limit, not a performance guarantee. Keep the affected area small and measure its paint cost, especially on Safari. Keep readable states and honor reduced motion.

## Programmatic playback

WAAPI can animate a reveal without another dependency:

```js
const playback = element.animate(
  [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0)' }],
  { duration: 250, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'both' },
);
```

Check reduced motion before starting. Handle cancellation and completion without stale callbacks overwriting a newer state. Persist the final semantic state rather than relying solely on a retained animation. WAAPI permits browser-managed playback, but support and the animated property determine actual acceleration. Observe the target browser under the task's workload.
