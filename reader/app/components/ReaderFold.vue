<script setup lang="ts">
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/vue/collapsible";
import { current, readerFolds, setReaderFold, shortcutEligible } from "~/composables/navigation";

const { id, label, count, quiet, toggleId, state, stateDot, revealOnLink, activeStop } = defineProps<{
  id: string; label: string; count?: string; quiet?: boolean; toggleId?: string; state?: string; stateDot?: boolean; revealOnLink?: boolean; activeStop?: string;
}>();

function close(event: KeyboardEvent) {
  if (!shortcutEligible(event) || !readerFolds.has(id) || !(event.currentTarget as Element).closest("[data-tab]")) return;
  event.preventDefault();
  setReaderFold(id, false);
}
</script>

<template>
  <Collapsible :id="id" :open="readerFolds.has(id)" @open-change="setReaderFold(id, $event)" class="reader-fold" :class="{ 'quiet-fold': quiet }">
    <CollapsibleTrigger @keydown.esc.self="close" :id="toggleId ?? `${id}-toggle`" :data-stop="quiet || activeStop ? undefined : ''" :data-reload-focus="id" :data-reader-fold-toggle="quiet || revealOnLink ? id : undefined"
      :aria-current="!quiet && current === (activeStop ?? toggleId ?? `${id}-toggle`) ? 'location' : undefined">
      <slot name="chevron" :open="readerFolds.has(id)"><span class="fold-chevron i-lucide-chevron-right" aria-hidden="true" /></slot>
      <span class="fold-label" :title="label"><slot name="label">{{ label }}</slot></span>
      <span v-if="count" class="fold-count" :data-state="state"><span v-if="state || stateDot" class="state-dot" aria-hidden="true" />{{ count }}</span>
      <slot name="state" />
    </CollapsibleTrigger>
    <slot name="beside" />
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
/* A full-width row shares its line, so long recorded text on the right cannot push the page sideways. */
.reader-fold:not(.quiet-fold) > [data-slot="collapsible-trigger"] > .fold-label { min-inline-size: 50%; }
.reader-fold:not(.quiet-fold) > [data-slot="collapsible-trigger"] > .fold-count { flex-shrink: 1; overflow-wrap: anywhere; }
.fold-count[data-state] { color: var(--color-subtext1); }
.fold-panel { padding-inline-start: var(--indent); }
.quiet-fold [data-slot="collapsible-trigger"] { font-size: var(--text-small); line-height: var(--leading-small); min-block-size: var(--leading-small); inline-size: fit-content; }
.quiet-fold [data-slot="collapsible-trigger"][data-open] { min-block-size: var(--spacing-control); color: var(--color-text); font-size: var(--text-body); line-height: var(--leading-body); font-weight: var(--font-weight-semibold); }
.quiet-fold .fold-count { margin-inline-start: 0; color: inherit; font: inherit; }
.quiet-fold .fold-label { white-space: normal; }
</style>
