<script setup lang="ts">
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/vue/collapsible";
import type { Attachment } from "~/utils/flow";

const { a, id } = defineProps<{ a?: Attachment; id?: string }>();
const facts = computed(() => a && sourceFacts(a));
</script>

<template>
  <Collapsible :id="id" class="figure-source">
    <CollapsibleTrigger class="source-trigger"><span class="i-lucide-chevron-right" aria-hidden="true" />Source</CollapsibleTrigger>
    <CollapsiblePanel class="source-content">
    <dl class="source-facts">
      <template v-if="a && facts">
        <dt>Kind</dt><dd>{{ TYPE_LABELS[a.type] }}<template v-if="a.type === 'mermaid'">, drawn by Pele</template></dd>
        <dt>{{ facts.state }}</dt><dd><time :datetime="a.time">{{ formatTime(a.time) }}</time><template v-if="facts.revision"> · revision {{ facts.revision }}</template></dd>
        <template v-if="facts.from"><dt>From</dt><dd>{{ facts.from }}</dd></template>
      </template>
      <dt>Origin</dt><dd v-html="inline(a?.origin ?? 'unknown')" />
    </dl>
    <p v-if="!a || a.type === 'image' || a.type === 'svg'" class="quiet">{{ UNKNOWN_EXAMPLE }}</p>
    </CollapsiblePanel>
  </Collapsible>
</template>

<style scoped>
.source-trigger { display: flex; align-items: center; gap: var(--spacing-1); min-block-size: var(--spacing-control); cursor: pointer; font-weight: var(--font-weight-semibold); }
.source-trigger > span { inline-size: 10px; block-size: 10px; color: var(--color-overlay0); }
.source-trigger[data-open] > span { rotate: 90deg; }
.source-content { padding-inline-start: var(--indent); padding-block-end: var(--spacing-2); }
.source-facts { display: grid; grid-template-columns: min(7rem, 40%) minmax(0, 1fr); row-gap: var(--spacing-1); }
.source-facts > dt { font-size: var(--text-small); color: var(--color-subtext1); }
.source-facts time { font: inherit; color: inherit; }
</style>
