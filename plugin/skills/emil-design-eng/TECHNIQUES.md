# Component and rendering techniques

Use with the [build sequence](SKILL.md) and [component recipes](RECIPES.md).

## Perceived response and component defaults

A 180ms select can respond sooner than a 400ms one. At 200ms ease-out shows progress earlier than ease-in. Within a tooltip group, skip both delay and animation after the first opens. A faster spinner changes perceived waiting time, not completion. Preserve real pending, error, empty, and interrupted states.

Use Sonner's component lessons without adding its library. A single host and a small call site can avoid repeated setup. Favor defaults over extra options. Give reusable components distinctive, discoverable names and, when documentation is in scope, working examples people can try and copy. Match timing to the component: a restrained notification can use slower `ease` where a keyboard command cannot. Pause dismissal while the document is hidden, bridge hover gaps in a stack with pseudo-elements, and keep pointer capture during drag.

## Transform and clip geometry

Percentage translation follows the element's own size. `translateY(100%)` hides a variable-height drawer. Scale affects children too, including labels and icons. Set the origin to the physical anchor. For a 3D orbit put `transform-style: preserve-3d` on the wrapper. Rotate about Y, translate in Z, and counter-rotate the child to keep its face oriented toward the viewer. `rotateX()` can supply tilt. Check flattening and remove decorative motion under reduced motion.

`clip-path: inset(top right bottom left)` clips inward from each side. `inset(0 100% 0 0)` hides the full width from the right. `inset(0)` reveals it without changing layout. This suits progress overlays, active-tab color, image reveals, and comparison sliders. A clip is not semantic hiding.

For list updates, watch height and opacity together. Tune their timing on real insertions and removals. When two states still overlap visibly after easing and duration changes, compare a transient 2px blur. Keep the area small, start below 20px, and measure, especially on Safari. Omit blur if it hurts legibility or performance.

## Entry and springs

A supported `@starting-style` can replace an extra render that sets a mount flag. Keep the resting style functional without it. Check the actual display lifecycle. Only use a framework mount fallback such as `data-mounted` set in a React effect if needed.

A retargetable spring can carry velocity through a reversal. Check whether the installed API uses duration and bounce or mass, stiffness, and damping. For decorative mouse tracking with a compatible installed Motion version, derive rotation from a motion value and smooth the result:

```jsx
const rotation = useTransform(mouseX, x => x * 0.1);
const springRotation = useSpring(rotation, { stiffness: 100, damping: 10 });
```

Here `mouseX` tracks `pointermove`. Keep direct manipulation one-to-one during tracking. Do not smooth a functional graph the user needs to read. For dismissal, resist beyond bounds, capture one pointer, ignore extras, and handle lost capture. Use the [drag recipe](RECIPES.md#drag-to-dismiss) and the [gesture release rules](../gestures/SKILL.md#separate-tracking-from-release) for velocity, thresholds, and cancellation. Preserve native scrolling and keyboard alternatives.

## Rendering and diagnosis

Layout properties can force geometry and paint work. CSS or WAAPI can play eligible effects during competing script work. JavaScript frame loops compete with that work. Browser support, content, layers, shape, and engine determine actual acceleration. Prefer live transform writes on the moving element when an inherited variable on a large parent invalidates descendant styles. Compare under load before claiming a regression.

For Motion, check the installed version and effect against the [acceleration rules](../improve-animations/RULES.md#5-performance). For dropped frames use the performance guide in skill://improve-animations. Compare a tab indicator during navigation against idle playback, not just its CSS.

Use the owner's Verify and diagnosis tools. Slow playback by a factor of two to five or step through frames to inspect abrupt stops, doubled colors, wrong origins, and timing drift. Restore production timings. A fresh look can help but need not delay delivery. Keep engine, workload, device or emulation, and trace evidence. For claims about physical gestures use a real device and remote browser tools. Record unavailable checks separately.
