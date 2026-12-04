<script setup lang="ts">
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@ui-sdk/vue/dialog";
import { Toggle } from "@ui-sdk/vue/toggle";
import { VISUAL_KINDS } from "#flow/fields.ts";
import type { Figure } from "#flow/model.ts";
import { tab } from "~/composables/navigation";
import { useReaderState } from "~/composables/reader";

const { figure, todayLetter } = defineProps<{ figure: Figure; todayLetter?: string }>();
const { flow } = useReaderState();
const attachment = computed(() => "attachment" in figure ? flow.value!.attachments.find(a => a.id === figure.attachment) : undefined);
const title = computed(() => attachment.value ? withoutQuestionNumber(attachment.value.caption) : figure.kind ? VISUAL_KINDS[figure.kind] : "Historical figure");
const figures = computed(() => [figure]);
const trigger = useTemplateRef<{ $el: HTMLButtonElement }>("trigger");
const viewport = useTemplateRef<HTMLElement>("viewport");
const opened = shallowRef(false);
const zoom = shallowRef(1);
const levels = [[1, "Fit"], [1.5, "150%"], [2, "200%"]] as const;

function openFromMedia(event: MouseEvent) {
  const target = event.target;
  if (!(target instanceof Element) || !target.closest(".visual, .diagram, img, svg")) return;
  if (target.closest("a[href], button")) return;
  trigger.value?.$el.click();
}

function setZoom(next: number) {
  const el = viewport.value;
  if (!el || zoom.value === next) return;
  const old = zoom.value;
  const x = el.scrollLeft;
  const y = el.scrollTop;
  zoom.value = next;
  void nextTick(() => {
    if (zoom.value !== next) return;
    el.scrollTo({
      left: next === 1 ? 0 : (x + el.clientWidth / 2) * next / old - el.clientWidth / 2,
      top: next === 1 ? 0 : (y + el.clientHeight / 2) * next / old - el.clientHeight / 2,
      behavior: "instant",
    });
  });
}

function pan(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const el = viewport.value!;
  const x = event.key === "ArrowLeft" ? -40 : event.key === "ArrowRight" ? 40 : 0;
  const y = event.key === "ArrowUp" ? -40 : event.key === "ArrowDown" ? 40 : 0;
  if (!x && !y) return;
  event.stopPropagation();
  if (!(x && el.scrollWidth > el.clientWidth || y && el.scrollHeight > el.clientHeight)) return;
  event.preventDefault();
  el.scrollBy({ left: x, top: y, behavior: "instant" });
}

watch(opened, open => { if (!open) zoom.value = 1; });
watch(tab, () => { opened.value = false; });
</script>

<template>
  <div class="figure-embed">
  <Dialog v-model:open="opened">
    <div class="grid min-w-0 gap-1">
      <div class="decision-visual grid" @click="openFromMedia">
        <FigureList :figures="figures" part="inline" :today-letter="todayLetter" />
      </div>
      <div class="caption-row">
        <span>{{ title }}</span>
        <DialogTrigger ref="trigger" data-reader-button="quiet" :aria-label="`Enlarge figure: ${title}`">
          Enlarge <span aria-hidden="true">→</span>
        </DialogTrigger>
      </div>
    </div>
    <DialogBackdrop class="figure-backdrop" />
    <DialogContent :aria-label="title" class="figure-dialog" :final-focus="() => trigger?.$el" @keydown.capture="pan">
      <header class="dialog-header">
        <DialogTitle class="dialog-title">{{ title }}</DialogTitle>
        <DialogClose class="dialog-close" aria-label="Close figure">Close <span class="ms-2" aria-hidden="true">Esc</span></DialogClose>
      </header>
      <div ref="viewport" class="figure-viewport" tabindex="0" aria-label="Figure viewport">
        <div class="figure-scale" :style="{ '--figure-scale': zoom }">
          <FigureList :figures="figures" part="enlarged" :today-letter="todayLetter" />
        </div>
      </div>
      <div class="zoom-row">
        <Toggle v-for="[value, label] in levels" :key="value" :pressed="zoom === value" @pressed-change="setZoom(value)">{{ label }}</Toggle>
        <p class="quiet">Arrow keys move the figure when it is larger than the window.</p>
      </div>
      <DialogDescription v-if="attachment?.description">
        <template #render="{ props }"><div v-bind="props" class="figure-description grid gap-1.5" v-html="prose(attachment.description)" /></template>
      </DialogDescription>
      <FigureList :figures="figures" part="source" />
    </DialogContent>
  </Dialog>
  </div>
</template>

<style scoped>
.decision-visual { background: var(--color-base); padding: var(--spacing-2); border-radius: 6px; }
.decision-visual :deep(:is(.visual, .diagram, img)) { cursor: zoom-in; }
.decision-visual :deep(.diagram) { background: transparent; padding: 0; }
.caption-row { display: flex; justify-content: space-between; align-items: baseline; gap: var(--spacing-2); color: var(--color-subtext1); font-size: var(--text-small); line-height: var(--leading-small); }
.caption-row > [data-slot="dialog-trigger"] { padding: 0; min-block-size: var(--leading-small); font: inherit; white-space: nowrap; }
.figure-backdrop { position: fixed; inset: 0; background: linear-gradient(color-mix(in oklch, var(--color-mantle) 65%, transparent) var(--bar), var(--color-mantle) var(--bar)); }
.figure-dialog {
  position: fixed;
  inset: calc(var(--bar) + 20px) 0 auto;
  margin: 0 auto;
  inline-size: min(calc(100% - var(--spacing-6) * 2), 80rem);
  max-block-size: calc(100dvh - var(--bar) - 40px);
  padding: calc(var(--spacing-4) - 1px);
  overflow: auto;
  overscroll-behavior: contain;
  display: grid;
  gap: var(--spacing-2);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-lg);
  background: var(--color-mantle);
  color: var(--color-text);
  overflow-wrap: anywhere;
}
.figure-dialog[data-open] { visibility: visible; }
.dialog-header, .zoom-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--spacing-1) var(--spacing-2); }
.dialog-header { min-block-size: var(--spacing-control); justify-content: space-between; }
.dialog-title { font: inherit; font-weight: var(--font-weight-semibold); }
.dialog-close { align-self: stretch; padding-inline: var(--spacing-3); border-radius: var(--radius-sm); cursor: pointer; }
.figure-viewport { border-radius: 6px; background: var(--color-base); padding: var(--spacing-2); max-block-size: 55dvh; overflow: auto; overscroll-behavior: contain; }
.figure-scale { inline-size: calc(100% * var(--figure-scale)); }
.figure-scale :deep(img) { inline-size: 100%; }
.figure-scale :deep(.diagram) { padding: 0; background: transparent; }
.zoom-row { font-size: var(--text-small); }
.zoom-row > button { min-block-size: var(--spacing-control); padding-inline: var(--spacing-3); border: 1px solid transparent; border-radius: var(--radius-sm); color: var(--color-subtext1); font-size: var(--text-body); line-height: var(--leading-body); cursor: pointer; }
.zoom-row > [data-pressed] { border-color: var(--color-surface1); color: var(--color-text); }
</style>
