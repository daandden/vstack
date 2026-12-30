<script setup lang="ts">
import { Toggle } from "@ui-sdk/vue/toggle";
import { useResizeObserver } from "@vueuse/core";
import { figureView, type Legend } from "~/utils/diagram-grid";

const zoomed = defineModel<boolean>({ required: true });
const legend = shallowRef<Legend>([]);
const scale = shallowRef(1.6);
provide(figureView, { zoomed, legend, scale });
const viewport = useTemplateRef<HTMLElement>("viewport");
const drawing = useTemplateRef<HTMLElement>("drawing");
const position = shallowRef({ x: 0, y: 0, width: 1, height: 1 });
const nodes = shallowRef<DOMRect[]>([]);
const thumbnail = shallowRef<string>();
const percent = (value: number) => `${Math.round(value * 100)}%`;
const description = computed(() => `Left ${percent(position.value.x)}, top ${percent(position.value.y)}. Use arrow keys to move.`);

function locate() {
  const el = viewport.value;
  if (!el || !zoomed.value) return;
  position.value = { x: el.scrollLeft / el.scrollWidth, y: el.scrollTop / el.scrollHeight,
    width: el.clientWidth / el.scrollWidth, height: el.clientHeight / el.scrollHeight };
}
function measure() {
  const content = drawing.value;
  if (!content || !zoomed.value) return;
  const boxes = content.querySelector(".diagram")?.shadowRoot?.querySelectorAll(".pele-node");
  thumbnail.value = content.querySelector("img")?.currentSrc;
  const { x, y, width, height } = content.getBoundingClientRect();
  nodes.value = Array.from(boxes ?? [], node => {
    const rect = node.getBoundingClientRect();
    return new DOMRect((rect.x - x) / width, (rect.y - y) / height, rect.width / width, rect.height / height);
  });
  locate();
}
useResizeObserver(viewport, locate);
useResizeObserver(drawing, measure);
watch(zoomed, () => {
  viewport.value?.scrollTo(0, 0);
  measure();
}, { flush: "post" });

let drag: { id: number; x: number; y: number } | undefined;
let moved = false;
function start(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return;
  moved = false;
  if (!zoomed.value) return;
  const el = viewport.value!;
  drag = { id: event.pointerId, x: el.scrollLeft + event.clientX, y: el.scrollTop + event.clientY };
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}
function move(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return;
  const el = viewport.value!;
  const x = drag.x - event.clientX, y = drag.y - event.clientY;
  if (!moved && Math.hypot(x - el.scrollLeft, y - el.scrollTop) < 4) return;
  moved = true;
  el.scrollTo(x, y);
}
function end(event: PointerEvent) {
  if (drag?.id === event.pointerId) drag = undefined;
}
function suppressDragClick(event: MouseEvent) {
  if (moved && event.detail) {
    event.stopPropagation();
    event.preventDefault();
  }
}
function pan(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const x = event.key === "ArrowLeft" ? -40 : event.key === "ArrowRight" ? 40 : 0;
  const y = event.key === "ArrowUp" ? -40 : event.key === "ArrowDown" ? 40 : 0;
  if (!x && !y) return;
  event.stopPropagation();
  event.preventDefault();
  viewport.value!.scrollBy(x, y);
}
</script>

<template>
  <div ref="viewport" class="figure-viewport" aria-label="Figure viewport" @keydown.capture="pan" @scroll="locate" @click.capture="suppressDragClick">
    <Toggle v-model:pressed="zoomed" aria-label="Zoom figure" class="figure-zoom" :style="{ '--scale': scale }" @dragstart.prevent
      @pointerdown="start" @pointermove="move" @pointerup="end" @pointercancel="end" @lostpointercapture="end">
      <div ref="drawing" class="drawing"><slot /></div>
    </Toggle>
  </div>
  <div v-if="zoomed || legend.length" class="figure-key">
    <FigureLegend v-if="legend.length" :entries="legend" />
    <svg v-if="zoomed" class="position-map" role="img" aria-label="Figure position" :aria-description="description" viewBox="0 0 150 84">
      <image v-if="thumbnail" :href="thumbnail" width="150" height="84" preserveAspectRatio="none" />
      <rect v-for="node in nodes" :key="`${node.x}:${node.y}`" :x="node.x * 150" :y="node.y * 84" :width="node.width * 150" :height="node.height * 84" rx="2" />
      <rect class="position" :x="position.x * 150 + 1" :y="position.y * 84 + 1" :width="Math.max(1, position.width * 150 - 2)" :height="Math.max(1, position.height * 84 - 2)" rx="1" />
    </svg>
  </div>
</template>

<style scoped>
.figure-viewport { overflow: auto; max-block-size: 80dvh; overscroll-behavior: contain; scrollbar-width: none; }
.figure-viewport:has(.diagram-grid) { container-type: inline-size; }
.figure-viewport:has(.diagram-rows) { padding: var(--spacing-6); border-radius: 6px; background: var(--color-base); }
.figure-viewport:has(.diagram-rows) .figure-zoom[data-pressed] { zoom: var(--scale); }
.figure-zoom { display: block; inline-size: 100%; cursor: zoom-in; user-select: none; text-align: start; }
.figure-zoom[data-pressed] { inline-size: calc(var(--scale) * 100%); cursor: grab; touch-action: pinch-zoom; }
.figure-zoom[data-pressed]:active { cursor: grabbing; }
.figure-viewport:has(:focus-visible) { outline: 2px solid var(--color-blue); }
.figure-zoom:focus-visible { outline: none; }
.drawing :deep(img) { inline-size: 100%; }
.drawing :deep(.diagram) { padding: 0; background: transparent; }
.figure-key { display: flex; align-items: end; flex-wrap: wrap; gap: var(--spacing-4); }
.figure-key > :only-child:not(svg) { width: 100%; }
.position-map { width: min(150px, 40%); margin-inline-start: auto; fill: var(--color-surface0); }
.position { fill: none; stroke: var(--color-blue); stroke-width: 1.5; }
</style>
