# Diagnose animation performance

Use this reference inside the current diagnosis or implementation task. The existing vstack owner retains probes, edits, review, verification, and evidence. Report findings without applying fixes unless the task authorizes them. This Utility skill creates no executor or separate animation plan.

Apply [the shared rules](RULES.md). List each element, driver, properties, and competing work. Expand Motion shorthands and implicit or explicit `all` into the properties that actually change. Separate the cost per frame from delays in starting that frame.

## Measure the symptom first

Reproduce the actual interaction and workload before editing. Retain the engine and version, viewport, device or emulation, dependency versions, and the steps that trigger stutter. Capture a browser Performance recording, frame intervals, long tasks, or another signal that can distinguish the proposed cause. A screenshot alone cannot establish smoothness.

At 60Hz the frame interval is about 16.7ms. At 120Hz it is about 8.3ms. Measure the actual environment rather than assuming its refresh rate. Desktop CPU throttling approximates CPU pressure, not phone GPU throughput, thermal behavior, or memory constraints. State when a real-device recording remains unavailable.

Before changing the animation driver:
1. Identify the required behavior, outputs, and any explicitly required benchmark pressure.
2. Trace blocking work to those requirements. Remove it only after establishing that it serves none of them. Existing code or comments alone do not make work required.
3. Preserve required work and its results. Reduce its main-thread cost or report a conflict with the performance target.
4. Report removed workload separately from faster retained work.

Example: an empty comparison spin is removable when its load is not required. A calculation must retain its required result.

## Find the cause

| Symptom or observation | Investigate |
| --- | --- |
| Geometry changes on every frame | Layout work from height, width, padding, margins, or positional properties |
| Unexpected properties move | An omitted transition property or `all`. Name only the intended properties. |
| Choppy shadow, color, or corner changes | Paint area and redraw cost |
| Stutter during navigation, loading, or hydration | Long tasks competing with a JavaScript frame loop |
| Hand-rolled React animation | State updates causing a render on every frame |
| Drag cost grows with content | Inherited custom-property updates invalidating descendants, or too many animated nodes |
| Motion shorthand stalls under load | Check the installed version and the actual effect against the [Motion acceleration rules](RULES.md#5-performance) |
| Large blur is slow | Filter area and engine-specific raster cost |
| A visible pixel shift at promotion | Layer changes, then a targeted `will-change` experiment |

Name a falsifiable cause before changing code. If the cause is unclear, follow the existing diagnosis owner's hypothesis and probing contract. Do not label an unexecuted hypothesis confirmed.

### Rendering work and visual equivalence

Layout determines geometry, paint draws pixels, and compositing combines layers. Transform and opacity are good initial choices because they can avoid layout and paint. They do not guarantee a promoted layer or smooth output. A blocked JavaScript frame loop can still stutter while writing only transform.

Other properties depend on engine, value, element, and workload. Filter, clip-path, and background-color may have accelerated paths in some browsers. Test the actual scenario. `box-shadow`, border-radius, and text color often require paint. Height and width can require layout, but a small disclosure can still meet its frame budget. Scaling is not equivalent when text must retain size or adjacent content must reflow.

Opacity alone leaves controls focusable. Use the component's semantic close and focus restoration rather than making opacity the open state. At exit completion, unmount the closed node or hide it so it cannot receive focus or appear in the accessibility tree. Cancel pending cleanup on reopen.

Compare scale with changing padding or size only when scaling the contents and retaining the layout space are correct. A sidebar translation leaves adjacent content in place where a margin change would reflow it. Prefer the cheaper equivalent. Keep percentage translation for unknown sizes even where acceleration varies by engine.

For a shadow, compare a retained shadow faded by opacity or a supported drop-shadow filter against the original, including visual fidelity and measured cost. A filter is not universally cheaper. Keep blur and layer area small. The upstream's under-20px blur advice is a starting point, not an engine-independent threshold.

### Driver and main-thread work

A `requestAnimationFrame` callback competes with other main-thread JavaScript. CSS transitions, CSS keyframes, and WAAPI can hand eligible animations to browser-managed playback. They do not move layout work or arbitrary JavaScript off the main thread. Measure main-thread responsiveness and visible startup separately from steady playback; offloading playback does not prove blocking work or startup stalls are fixed. Test busy-page behavior before claiming acceleration.

Compare an idle run with navigation, data loading, or hydration. A shared-layout tab indicator can stall on navigation even when a CSS transition with the same result runs smoothly. Inspect state updates inside animation, pointer, drag, and scroll handlers. Profile on a real mid-range phone through remote debugging for device claims.

For predetermined motion, prefer an existing CSS or WAAPI path when it removes a frame-loop bottleneck. Preserve dynamic input and interruption requirements. Gesture springs can justify a library even when a simpler predetermined effect would not.

Inspect installed library versions and consult matching documentation before changing APIs. Apply the [Motion acceleration rules](RULES.md#5-performance) and confirm the actual effect under load. This reference requires no library installation.

### React and inherited custom properties

For a hand-rolled animation, compare per-frame state updates with an existing motion value or direct style update through a ref. Preserve declarative functional state and cleanup. Do not move every state change out of React merely because one loop is expensive.

An inherited CSS variable written on a large parent can invalidate styles across descendants. Probe with small and large content, then compare writing the animated element's transform directly. A registered non-inheriting property or a different dependency tree can behave differently, so measure rather than generalizing from the variable name.

### Layer hints last

Use `will-change` only for an observed promotion issue or measured improvement after cheaper causes are ruled out. Target the animated element, not every node or a page-sized container. Release a temporary hint when its use ends. Layers consume memory, and browsers can decline promotion. A hint cannot repair a long task or make layout compositable.

## Reconcile the rules with evidence

Under ADR 0074-emil-derived-skills-are-visible-utility-skills-and-hold-over-good-css, which amends ADR 0051, Emil-derived guidance takes precedence over good-css for CSS and animation. Reconcile disagreements among Emil skills using browser-specific behavior and observed evidence. Within Emil guidance, a broad transform-and-opacity-only rule does not prohibit browser-supported clip-path, filter, or intrinsic-size techniques by itself.

For a disputed technique, record the applicable narrower guidance, target-engine support, observed behavior, measured cost, and any fallback or unavailable engine. Preserve evidence-backed blocking verdicts in the owner's review. One Chromium run does not establish Safari, Firefox, a phone, or every application stack.

## Return evidence to the owner

Order findings by measured cost. Start with layout before paint and busy-page effects before idle ones when prioritizing probes. For diagnosis alone stop after reporting. For an authorized repair repeat the same workload and measurements afterward.

For each finding, give its element and file location, confirmed cause or remaining hypothesis, before and after behavior, workload, numeric measurements with units and samples, and evidence paths. Separate code inspection from executed browser and device proof. Report remaining gaps explicitly.

Observe the final interaction, rapid reversal, cancellation, keyboard, and reduced-motion paths as applicable. Preserve semantic state, focus, and readable content while improving performance. Do not infer success solely from a property swap, a loaded skill, or a fast development machine.
