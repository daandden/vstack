<script setup lang="ts">
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/vue/collapsible";
import { current, readerFolds, restoreReadingAnchor, setReaderFold } from "~/composables/navigation";

const { id, label, count, quiet, keepCard, toggleId, state, stateDot, revealOnLink, activeStop } = defineProps<{
  id: string; label: string; count?: string; quiet?: boolean; keepCard?: string; toggleId?: string; state?: string; stateDot?: boolean; revealOnLink?: boolean; activeStop?: string;
}>();

async function change(open: boolean) {
  const el = keepCard ? document.getElementById(keepCard) : null;
  const stage = el?.closest<HTMLElement>("[data-tab]");
  const top = el?.getBoundingClientRect().top;
  setReaderFold(id, open);
  if (el && top !== undefined) {
    await nextTick();
    if (stage) {
      stage.style.removeProperty("--stage-scroll-space");
      const missing = innerHeight - top - (stage.getBoundingClientRect().bottom - el.getBoundingClientRect().top);
      if (open && missing > 0) {
        stage.style.setProperty("--stage-scroll-space", `${Math.ceil(missing)}px`);
      }
    }
    restoreReadingAnchor({ el, top });
  }
}
</script>

<template>
  <Collapsible :id="id" :open="readerFolds.has(id)" @open-change="change" class="reader-fold" :class="{ 'quiet-fold': quiet }">
    <CollapsibleTrigger :id="toggleId ?? `${id}-toggle`" :data-stop="quiet || activeStop ? undefined : ''" :data-reload-focus="id" :data-reader-fold-toggle="quiet || revealOnLink ? id : undefined"
      :aria-current="!quiet && current === (activeStop ?? toggleId ?? `${id}-toggle`) ? 'location' : undefined">
      <span class="fold-chevron i-lucide-chevron-right" aria-hidden="true" />
      <span class="fold-label" :title="label"><slot name="label">{{ label }}</slot></span>
      <span v-if="count" class="fold-count" :data-state="state"><span v-if="state || stateDot" class="state-dot" aria-hidden="true" />{{ count }}</span>
      <slot name="state" />
    </CollapsibleTrigger>
    <CollapsiblePanel keep-mounted :data-reader-fold-panel="id" class="fold-panel">
      <slot />
    </CollapsiblePanel>
  </Collapsible>
</template>

<style scoped>
[data-slot="collapsible-trigger"] {
  display: flex;
  align-items: center;
  inline-size: 100%;
  min-block-size: var(--spacing-control);
  gap: var(--spacing-1);
  color: var(--color-subtext1);
  cursor: pointer;
  text-align: start;
  border-radius: var(--radius-sm);
}
.fold-label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fold-chevron {
  flex: none;
  inline-size: 10px;
  block-size: 10px;
  color: var(--color-overlay0);
}
[data-slot="collapsible-trigger"][data-open] > .fold-chevron { rotate: 90deg; }
.primary-fold > [data-slot="collapsible-trigger"] { color: var(--color-text); }
[data-slot="collapsible-trigger"][data-open] { color: var(--color-text); }
[data-slot="collapsible-trigger"]:is([data-open], [aria-current="location"]) > .fold-label { font-weight: var(--font-weight-semibold); }
@media (hover: hover) and (pointer: fine) {
  [data-slot="collapsible-trigger"]:hover { color: var(--color-text); }
}
[data-slot="collapsible-trigger"][aria-current="location"] { background: var(--color-surface0); color: var(--color-text); }
.fold-count { display: inline-flex; flex: none; align-items: center; gap: 6px; margin-inline-start: var(--indent); color: var(--color-subtext0); font-size: var(--text-small); }
.fold-count[data-state] { color: var(--color-subtext1); }
.fold-panel { padding-inline-start: var(--indent); }
.quiet-fold [data-slot="collapsible-trigger"] { font-size: var(--text-small); line-height: var(--leading-small); min-block-size: var(--leading-small); inline-size: fit-content; }
.quiet-fold [data-slot="collapsible-trigger"][data-open] { min-block-size: var(--spacing-control); color: var(--color-text); font-size: var(--text-body); line-height: var(--leading-body); font-weight: var(--font-weight-semibold); }
.quiet-fold .fold-count { margin-inline-start: 0; color: inherit; font: inherit; }
.quiet-fold .fold-label { white-space: normal; }
</style>
