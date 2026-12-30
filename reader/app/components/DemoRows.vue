<script setup lang="ts">
import { Button } from "@ui-sdk/vue/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/vue/collapsible";
import { useLocalStorage } from "@vueuse/core";
import type { ResultView } from "~/utils/flow";

const { rows, storageKey } = defineProps<{ rows: NonNullable<ResultView['rows']>; storageKey: string }>();
const opened = useLocalStorage(storageKey, new Set([rows[0]!.q]), { initOnMounted: true, writeDefaults: false });
function setOpen(q: number, open: boolean) {
  if (open) opened.value.add(q);
  else opened.value.delete(q);
}
</script>

<template>
  <div class="examples">
    <Collapsible v-for="row in rows" :key="row.q" :open="opened.has(row.q)" @open-change="setOpen(row.q, $event)">
      <CollapsibleTrigger class="example">
        <span aria-hidden="true" class="marker">{{ opened.has(row.q) ? '⌄' : '›' }}</span>
        <span class="number">Q{{ row.q }}</span>
        <span class="title" v-html="inlineLinkLabel(row.title)" />
        <span class="answer"><span class="state-dot" data-state="picked" aria-hidden="true" />You: {{ row.answer }}</span>
      </CollapsibleTrigger>
      <CollapsiblePanel class="detail" v-html="prose(row.detail)" />
    </Collapsible>
  </div>
  <p class="actions">
    <Button @click="opened = new Set(rows.map(row => row.q))">Open all</Button>
    <Button @click="opened.clear()">Close all</Button>
    <span>or click a line</span>
  </p>
</template>

<style scoped>
.examples { padding: var(--spacing-4); background: var(--color-base); border-radius: 6px; }
.example { display: grid; grid-template-columns: 1ch auto minmax(0, 1fr) 38%; align-items: baseline; column-gap: 1ch; padding-block: var(--spacing-1); inline-size: 100%; text-align: start; cursor: pointer; }
.example[data-open] .title { font-weight: var(--font-weight-semibold); }
.marker, .number, .actions { color: var(--color-subtext0); }
.number { min-inline-size: 3.6ch; font-size: var(--text-small); }
.answer { padding-inline-start: 20px; text-indent: -13px; }
.answer .state-dot { margin-inline-end: 6px; vertical-align: 2px; }
.detail { display: grid; gap: var(--spacing-2); padding: var(--spacing-1) 0 var(--spacing-4) var(--indent); }
.actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--spacing-2); font-size: var(--text-small); }
.actions [data-slot="button"] { padding: 3px 10px; background: var(--color-surface0); border-radius: var(--radius-sm); color: var(--color-text); line-height: var(--leading-body); cursor: pointer; }
@media (hover: hover) and (pointer: fine) {
  .example:hover .title { text-decoration: underline; }
  .actions [data-slot="button"]:hover { background: var(--color-surface1); }
}
@media (width <= 560px) {
  .example { grid-template-columns: 1ch auto minmax(0, 1fr); }
  .answer { grid-column: 3; padding-inline-start: 13px; }
}
</style>
