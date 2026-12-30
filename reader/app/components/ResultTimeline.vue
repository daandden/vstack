<script setup lang="ts">
import { Button } from "@ui-sdk/vue/button";
import { readerFolds, setReaderFold } from "~/composables/navigation";
import type { ResultView } from "~/utils/flow";
import { timelineFor } from "~/utils/resultRows";

const { r } = defineProps<{ r: ResultView }>();
const timeline = computed(() => timelineFor(r));
const all = computed(() => readerFolds.has(timeline.value.allId));
</script>

<template>
  <div>
    <div :id="timeline.allId">
      <div v-for="row in timeline.rows" :key="row.entry.anchor" :hidden="timeline.summary && !all && row.note" :data-reader-fold-panel="timeline.summary && row.note ? timeline.allId : undefined">
        <ReviewRow v-if="row.expandable" :id="row.entry.anchor" :label="row.title" :count="row.label" :state="row.state" class="event">
          <template #label><time v-if="row.time" :title="row.fullTime">{{ timeline.summary && !all ? row.milestone : row.time }}</time> {{ row.title }}</template>
          <CorrectedContent :id="row.entry.anchor" :notice="row.entry">
            <div v-if="row.detail" class="grid gap-2" v-html="row.detail" />
            <AttachmentFigure v-for="a in row.attachments" :key="a.id" :a="a" :anchor="`${row.entry.anchor}-${a.id}`" />
            <EntryAsks :questions="row.entry.questions" :stage="r.stage" />
          </CorrectedContent>
        </ReviewRow>
        <div v-else :id="`${row.entry.anchor}-row`" class="plain">
          <span :id="row.entry.anchor"><time v-if="row.time" :title="row.fullTime">{{ timeline.summary && !all ? row.milestone : row.time }}</time> {{ row.title }}</span>
          <span :data-state="row.state"><span aria-hidden="true" class="state-dot" />{{ row.label }}</span>
        </div>
      </div>
    </div>
    <Button v-if="timeline.summary" :aria-expanded="all" :aria-controls="timeline.allId" class="all" @click="setReaderFold(timeline.allId, !all)"><span aria-hidden="true">{{ all ? '⌄' : '›' }}</span>{{ all ? 'Show fewer steps' : `Show all ${timeline.rows.length} steps` }}</Button>
  </div>
</template>

<style scoped>
time { font-size: var(--text-small); color: var(--color-subtext0); font-weight: normal; }
.event:has(> [data-open]) { margin-block: 10px; }
.event > :deep(.fold-panel:not([hidden])) { padding-block: 4px 6px; }
.plain, .all { display: grid; grid-template-columns: minmax(0, 1fr) 38%; gap: 0 1ch; padding-block: 4px; align-items: baseline; }
.plain > span { padding-inline-start: var(--indent); }
.plain > [data-state] { color: var(--color-subtext0); padding-inline-start: 1ch; }
.state-dot { margin-inline-end: 6px; vertical-align: 2px; }
.all { grid-template-columns: 1ch auto; cursor: pointer; }
.all span { color: var(--color-subtext0); }
@media (width <= 560px) {
  .plain { grid-template-columns: minmax(0, 1fr); }
  .plain > [data-state] { padding-inline-start: var(--indent); }
}
</style>
