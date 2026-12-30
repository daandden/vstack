<script setup lang="ts">
import { keepPlaceNow } from "~/composables/navigation";
import { derivePele, drawMermaid } from "~/utils/diagram";
import type { Attachment } from "~/utils/flow";

const props = defineProps<({ a: Attachment; source?: never; name?: never } | { a?: never; source: string; name: string }) & { nodeLabels?: ReadonlyMap<string, string>; fit?: boolean; question?: boolean }>();
const src = computed(() => props.a ? `assets/${props.a.file}` : undefined);
const name = computed(() => props.a?.caption ?? props.name);
const mode = ref<"pending" | "drawn" | "image" | "mask" | "failed">("pending");
const error = ref("");
const host = ref<HTMLElement>();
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
    }
    const drawn = !props.a || props.a.type === "mermaid" ? await drawMermaid(text!, props.a?.focus ?? [], {
      nodeLabels: props.nodeLabels, element: props.nodeLabels ? host.value : undefined, question: props.question && !props.fit,
    }) : derivePele(text!);
    if (run !== drawing) return;
    if (typeof drawn === "string") {
      mode.value = drawn;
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
watch(() => [props.source, props.a?.file, props.a?.focus?.join("\n"), props.nodeLabels], draw);
</script>

<template>
  <img v-if="mode === 'image'" class="rounded bg-flow-accented" :src="src" :alt="name">
  <span v-else-if="mode === 'mask'" class="monochrome" :style="{ maskImage: `url(${src})` }">
    <img :src="src" :alt="name">
  </span>
  <p v-else-if="mode === 'failed'" class="flex flex-wrap items-baseline gap-x-3 gap-y-1"><span class="font-semibold text-flow-red">Diagram unavailable</span> {{ error }}</p>
  <div v-else ref="host" class="diagram rounded-md bg-flow-muted px-3 py-2.5" role="img" :aria-label="name" :aria-busy="mode === 'pending'" :data-render="mode" :data-fit="fit ? '' : undefined" tabindex="0" @keydown="!fit && ($event.stopPropagation(), pan($event))" />
</template>

<style scoped>
.monochrome { display: block; background-color: currentColor; mask: center / contain no-repeat; }
.monochrome img { opacity: 0; }
</style>
