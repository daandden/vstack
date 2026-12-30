<script setup lang="ts">
import { readerFolds } from "~/composables/navigation";

defineProps<{ id: string; label: string; count?: string; state?: string }>();
</script>

<template>
  <ReaderFold :id="`${id}-row`" :toggle-id="id" :label="label" :count="count" :state="state" reveal-on-link class="review-row primary-fold">
    <template #label>
      <span aria-hidden="true" class="marker">{{ readerFolds.has(`${id}-row`) ? '⌄' : '›' }}</span>
      <span><slot name="label">{{ label }}</slot></span>
    </template>
    <slot />
  </ReaderFold>
</template>

<style scoped>
.review-row { container-type: inline-size; }
.review-row > :deep([data-slot="collapsible-trigger"]) {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 38%;
  align-items: start;
  gap: 0 1ch;
  padding-block: var(--spacing-1);
  text-wrap: wrap;
}
.review-row > :deep([data-slot="collapsible-trigger"] > .fold-chevron) { display: none; }
.review-row > :deep([data-slot="collapsible-trigger"] > .fold-label) {
  display: grid;
  grid-template-columns: 1ch minmax(0, 1fr);
  gap: 1ch;
  white-space: normal;
  overflow: visible;
  overflow-wrap: anywhere;
}
.review-row > :deep([data-slot="collapsible-trigger"] > .fold-label:last-child) { grid-column: 1 / -1; }
.marker { color: var(--color-subtext0); font-weight: normal; }
.review-row > :deep([data-slot="collapsible-trigger"] > .fold-count) {
  margin-inline-start: 1ch;
  font-size: var(--text-body);
  color: var(--color-subtext0);
}
.review-row :deep([data-state="unknown"]) { --state: var(--color-subtext0); }
.review-row > :deep(.fold-panel:not([hidden])) { display: grid; gap: var(--spacing-2); padding-block: var(--spacing-1) var(--spacing-4); }
.review-row:last-child > :deep(.fold-panel) { padding-block-end: 0; }
@container (max-width: 532px) {
  .review-row > :deep([data-slot="collapsible-trigger"] > .fold-label) { grid-column: 1 / -1; }
  .review-row > :deep([data-slot="collapsible-trigger"] > .fold-count) { grid-column: 1 / -1; margin-inline-start: var(--indent); }
}
</style>
