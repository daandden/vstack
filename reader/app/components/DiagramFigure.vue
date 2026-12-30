<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";
import type { DiagramGroup } from "~/utils/diagram-parts";
import { figureView, type Legend } from "~/utils/diagram-grid";
import { keepPlaceNow, readingAnchor, restoreReadingAnchor } from "~/composables/navigation";
import { derivePele, drawMermaid } from "~/utils/diagram";
import type { Attachment } from "~/utils/flow";

import type { TicketMap } from "~/utils/running";
const props = defineProps<({ a: Attachment; source?: never; name?: never } | { a?: never; source: string; name: string }) & { nodeLabels?: ReadonlyMap<string, string>; tickets?: TicketMap["nodes"]; fit?: boolean; question?: boolean }>();
const compact = useMediaQuery("(width <= 560px)");
const narrow = computed(() => compact.value && !props.fit && !props.nodeLabels && !props.tickets && (!props.a || props.a.type === "mermaid"));
const src = computed(() => props.a ? `assets/${narrow.value && props.a.narrow ? props.a.narrow.file : props.a.file}` : undefined);
const parts = shallowRef<DiagramGroup[]>();
const view = inject(figureView, undefined);
const legend = view?.legend ?? shallowRef<Legend>([]);
const rows = shallowRef(false);
const columns = shallowRef(false);
const name = computed(() => props.a?.caption ?? props.name);
const mode = ref<"pending" | "drawn" | "image" | "mask" | "failed">("pending");
const error = ref("");
const host = ref<HTMLElement>();
const grid = shallowRef<{ svg: SVGSVGElement; width: number; height: number }>();
watchEffect(() => {
  if (!grid.value || !view) return;
  const { svg, width, height } = grid.value;
  const zoomed = view.zoomed.value;
  const detail = Math.min(520, width / 1.5);
  svg.setAttribute("viewBox", zoomed ? `-4 -2 ${detail} ${height + 2}` : `0 0 ${width} ${height}`);
  svg.setAttribute("preserveAspectRatio", zoomed ? "xMinYMin slice" : "xMidYMid meet");
  view.scale.value = (width + 4) / detail;
});
const BASE = ":host { display: block; inline-size: fit-content; max-inline-size: 100%; overflow-x: auto; }\nsvg { display: block; max-inline-size: none; block-size: auto; }\n:host([data-fit]) { inline-size: 100%; }\n:host([data-fit]) svg { inline-size: 100%; }\ntext { font-variant-ligatures: none; }";

let drawing = 0;
async function draw() {
  const run = ++drawing;
  mode.value = "pending";
  try {
    let text = props.source;
    if (props.a) {
      const r = await fetch(new URL(src.value!, location.href), { cache: "no-store", credentials: "same-origin" });
      if (!r.ok) throw new Error(`the Local Flow host answered ${r.status} for the diagram`);
      text = await r.text();
      if (run !== drawing) return;
    }
    const drawn = !props.a || props.a.type === "mermaid" ? await drawMermaid(text!, props.a?.focus ?? [], {
      nodeLabels: props.nodeLabels, element: props.nodeLabels ? host.value : undefined, question: props.question, enlarged: props.fit,
      narrow: narrow.value, tickets: props.tickets,
    }) : derivePele(text!);
    if (run !== drawing) return;
    if (typeof drawn === "string") {
      mode.value = drawn;
      return;
    }
    const place = readingAnchor();
    parts.value = drawn.parts;
    columns.value = !!drawn.columns;
    rows.value = !!drawn.rows;
    legend.value = drawn.legend ?? [];
    if (parts.value) {
      mode.value = "drawn";
      await nextTick();
      restoreReadingAnchor(place);
      return;
    }
    await nextTick();
    const el = host.value;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `${BASE}\n${drawn.css}`;
    drawn.svg.setAttribute("aria-hidden", "true");
    drawn.svg.style.removeProperty("max-width");
    keepPlaceNow(() => root.replaceChildren(style, document.adoptNode(drawn.svg)));
    const { width, height } = drawn.svg.viewBox.baseVal;
    grid.value = view && drawn.legend ? { svg: drawn.svg, width, height } : undefined;
    mode.value = "drawn";
  } catch (e) {
    if (run !== drawing) return;
    error.value = (e as Error).message;
    mode.value = "failed";
  }
}
function pan(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const el = host.value;
  if (!el) return;
  const x = event.key === "ArrowLeft" ? -40 : event.key === "ArrowRight" ? 40 : 0;
  const y = event.key === "ArrowUp" ? -40 : event.key === "ArrowDown" ? 40 : 0;
  if (!(x && el.scrollWidth > el.clientWidth || y && el.scrollHeight > el.clientHeight)) return;
  event.preventDefault();
  el.scrollBy({ left: x, top: y, behavior: "instant" });
}
onMounted(draw);
watch([() => props.source, src, narrow, () => props.a?.focus?.join("\n"), () => props.nodeLabels, () => props.tickets], draw);
</script>

<template>
  <img v-if="mode === 'image'" class="rounded bg-flow-accented" :src="src" :alt="name">
  <span v-else-if="mode === 'mask'" class="monochrome" :style="{ maskImage: `url(${src})` }">
    <img :src="src" :alt="name">
  </span>
  <p v-else-if="mode === 'failed'" class="flex flex-wrap items-baseline gap-x-3 gap-y-1"><span class="font-semibold text-flow-red">Diagram unavailable</span> {{ error }}</p>
  <div v-else-if="parts" class="diagram w-full" role="img" :aria-label="name" tabindex="-1" @keydown.stop>
    <DiagramParts :groups="parts" :columns="columns" />
  </div>
  <div v-else ref="host" class="diagram rounded-md bg-flow-muted px-3 py-2.5" :class="{ 'diagram-rows': rows, 'diagram-grid': legend.length }" role="img" :aria-label="name" :aria-busy="mode === 'pending'" :data-render="mode" :data-fit="fit ? '' : undefined" :tabindex="fit ? -1 : 0" @keydown="!fit && ($event.stopPropagation(), pan($event))" />
  <FigureLegend v-if="!view && legend.length" :entries="legend" class="mt-1" />
</template>

<style scoped>
.monochrome { display: block; background-color: currentColor; mask: center / contain no-repeat; }
.monochrome img { opacity: 0; }
</style>
