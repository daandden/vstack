<script setup lang="ts">
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/vue/collapsible";
import type { Attachment } from "~/utils/flow";

const { a, id } = defineProps<{ a?: Attachment; id?: string }>();
const facts = computed(() => a && sourceFacts(a));
</script>

<template>
  <Collapsible :id="id" class="figure-source">
    <CollapsibleTrigger v-if="$slots.default" class="caption-source" aria-label="Source" title="Source"><slot /></CollapsibleTrigger>
    <CollapsibleTrigger v-else class="source-trigger"><span class="i-lucide-chevron-right" aria-hidden="true" />Source</CollapsibleTrigger>
    <CollapsiblePanel class="source-content">
    <dl class="source-facts">
      <template v-if="a && facts">
        <dt>Kind</dt><dd>{{ TYPE_LABELS[a.type] }}<template v-if="a.type === 'mermaid'">, drawn by Pele</template></dd>
        <dt>{{ facts.state }}</dt><dd><time :datetime="a.time">{{ formatTime(a.time) }}</time><template v-if="facts.revision"> · revision {{ facts.revision }}</template></dd>
        <template v-if="facts.from"><dt>From</dt><dd>{{ facts.from }}</dd></template>
      </template>
      <template v-if="a?.narrow"><dt>Narrow source</dt><dd>{{ a.narrow.from.path }} · revision {{ a.narrow.revision.slice(0, 12) }}</dd></template>
      <dt>Origin</dt><dd v-html="inline(a?.origin ?? 'unknown')" />
    </dl>
    <p v-if="!a || a.type === 'image' || a.type === 'svg'" class="quiet">{{ UNKNOWN_EXAMPLE }}</p>
    </CollapsiblePanel>
  </Collapsible>
</template>

<style scoped>
.figure-source:has(.caption-source) { max-inline-size: 88ch; }
.caption-source { text-align: start; cursor: pointer; }
.caption-source:focus-visible { text-decoration: underline; }
@media (hover: hover) and (pointer: fine) { .caption-source:hover { text-decoration: underline; } }
.source-trigger { display: flex; align-items: center; gap: var(--spacing-1); min-block-size: var(--spacing-control); cursor: pointer; font-weight: var(--font-weight-semibold); }
.source-trigger > span { inline-size: 10px; block-size: 10px; color: var(--color-overlay0); }
.source-trigger[data-open] > span { rotate: 90deg; }
.source-content { padding-inline-start: var(--indent); padding-block-end: var(--spacing-2); }
.source-facts { display: grid; grid-template-columns: min(7rem, 40%) minmax(0, 1fr); row-gap: var(--spacing-1); }
.source-facts > dt { font-size: var(--text-small); color: var(--color-subtext0); }
.source-facts time { font: inherit; color: inherit; }
</style>
