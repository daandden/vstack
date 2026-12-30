<script setup lang="ts">
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@ui-sdk/vue/dialog";
import { tab } from "~/composables/navigation";

const { title, captionInRow, note, large } = defineProps<{ title: string; captionInRow?: boolean; note?: string; large?: boolean }>();
const trigger = useTemplateRef<{ $el: HTMLButtonElement }>("trigger");
const opened = shallowRef(false);
const zoomed = shallowRef(false);
const mounted = shallowRef(false);
onMounted(() => { mounted.value = true; });
watch(opened, open => { if (!open) zoomed.value = false; });
watch(tab, () => { opened.value = false; });
</script>

<template>
  <div class="figure-embed">
    <Dialog v-model:open="opened">
      <figure class="figure-frame">
        <DialogTrigger ref="trigger" class="decision-visual" :class="{ large }" :aria-label="`Enlarge figure: ${title}`">
          <slot name="media" :enlarged="false" />
        </DialogTrigger>
        <figcaption v-if="!captionInRow">{{ title }}<template v-if="note">{{ " " }}<span v-html="inline(note)" /></template></figcaption>
      </figure>
      <Teleport to="#__nuxt" :disabled="!mounted">
        <DialogBackdrop class="figure-backdrop" />
        <DialogContent :aria-label="title" class="figure-dialog" :class="{ large, zoomed }" :initial-focus="$slots.player ? 'video' : '.figure-zoom'" :final-focus="() => trigger?.$el">
          <header class="dialog-header">
            <slot name="caption"><DialogTitle class="dialog-title">{{ title }}</DialogTitle></slot>
            <span class="controls"><template v-if="zoomed || large">{{ zoomed ? 'drag to move' : 'click to zoom in' }} · </template><DialogClose class="dialog-close" aria-label="Close figure"><kbd>Esc</kbd> close</DialogClose></span>
          </header>
          <slot v-if="$slots.player" name="player" />
          <FigureViewport v-else v-model="zoomed"><slot name="media" :enlarged="true" /></FigureViewport>
          <DialogDescription v-if="$slots.description">
            <template #render="{ props }"><div v-bind="props" class="figure-description grid gap-1.5"><slot name="description" /></div></template>
          </DialogDescription>
          <slot name="source" />
        </DialogContent>
      </Teleport>
    </Dialog>
  </div>
</template>

<style scoped>
.figure-frame { display: grid; gap: 6px; }
.decision-visual { display: grid; grid-template-columns: minmax(0, 1fr); background: var(--color-base); padding: var(--spacing-4); border-radius: 6px; text-align: start; cursor: zoom-in; }
.decision-visual:has(img, video) { background: transparent; padding: 0; }
.decision-visual:has(img) :deep(img) { justify-self: center; }
.decision-visual.large { padding: var(--spacing-3); }
@media (width <= 560px) { .decision-visual { padding: var(--spacing-3); } }
.decision-visual :deep(.diagram) { background: transparent; padding: 0; }
figcaption { color: var(--color-subtext0); font-size: var(--text-small); line-height: var(--leading-small); }
.figure-backdrop { position: fixed; inset: 0; background: var(--color-base); opacity: 0.9; }
.figure-dialog {
  --inset: var(--spacing-4);
  position: fixed;
  inset: var(--inset) 0 auto;
  margin: 0 auto;
  inline-size: min(calc(100% - var(--inset) * 2), 80rem);
  max-block-size: calc(100dvh - var(--inset) * 2);
  padding: 14px var(--spacing-4);
  overflow: auto;
  overscroll-behavior: contain;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
  border: 1px solid var(--color-surface1);
  border-radius: var(--radius-lg);
  background: var(--color-mantle);
  box-shadow: 0 12px 32px oklch(0% 0 none / 35%);
  color: var(--color-text);
  overflow-wrap: anywhere;
  text-wrap: wrap;
}
.figure-dialog.large { --inset: var(--spacing-1); padding: 10px var(--spacing-2); }
.figure-dialog.zoomed { --inset: var(--spacing-2); padding: var(--spacing-3) 14px; }
:global(body:has(.figure-dialog.large.zoomed)) { min-block-size: min(100dvh, 890px); }
.figure-dialog[data-open] { visibility: visible; }
.dialog-header { display: flex; align-items: start; gap: 6px; flex-wrap: wrap; }
.dialog-title { font: inherit; }
.controls { margin-inline-start: auto; color: var(--color-subtext0); font-size: var(--text-small); line-height: var(--leading-small); }
.dialog-close { cursor: pointer; }
.dialog-close kbd { font: inherit; color: inherit; padding-inline: 5px; border: none; background: var(--color-surface0); }
</style>
