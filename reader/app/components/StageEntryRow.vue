<script setup lang="ts">
import { readerFolds } from "~/composables/navigation";
import { useReaderState } from "~/composables/reader";
import { foldedQuestionOutcome, type ReadingBlock } from "~/utils/flow";

const { block, title, finished, summary } = defineProps<{ block: ReadingBlock & { position?: number }; title?: string; finished?: boolean; summary?: string }>();
const { flow } = useReaderState();
const question = computed(() => flow.value!.question.get(block.id));
const questionStatus = computed(() => {
  const q = question.value;
  if (!q) return;
  return q.open ? "waiting" : foldedQuestionOutcome(q);
});
const stage = computed(() => block.stage ? flow.value!.stage.get(block.stage) : undefined);
const result = computed(() => stage.value?.results.find(r => r.id === block.id));
const label = computed(() => {
  if (question.value && title) return `Q${question.value.q} ${title}`;
  if (title) return title;
  if (block.kind === "background") return `Background · ${stage.value?.background?.title ?? ""}`;
  if (block.kind === "result") return result.value?.title ?? "Result";
  if (block.kind === "topic") return `Topic note · ${flow.value!.topics.find(topic => topic.id === block.id)?.title ?? ""}`;
  if (block.kind === "reading") return `Corrected answer reading · Q${flow.value!.question.get(stage.value?.readings.find(reading => reading.id === block.id)?.question ?? "")?.q ?? ""}`;
  if (block.kind === "close") {
    const count = flow.value!.summaries.get(block.id)?.decidedCount ?? 0;
    return `Summary · ${count} ${count === 1 ? "question" : "questions"} decided`;
  }
  return block.id;
});
</script>

<template>
  <ReaderFold :id="`${block.id}-row`" :label="label" :count="result && !finished ? `${SHAPE_LABELS[result.shape]} · revision ${result.revision}` : readerFolds.has(`${block.id}-row`) ? undefined : summary"
    :class="{ 'finished-row': finished }">
    <template v-if="finished" #chevron="{ open }"><span class="arrow" aria-hidden="true">{{ open ? '⌄' : '›' }}</span></template>
    <template v-if="question" #label><span class="row-number">Q{{ question.q }}</span>{{ title }}</template>
    <template v-if="question" #state>
      <span class="row-state" :data-state="question.open ? 'waiting' : question.answer.state">
        <span class="state-dot" aria-hidden="true" />{{ questionStatus }}
      </span>
    </template>
    <ReadingEntry :block="block" :position="block.position" row-content />
  </ReaderFold>
</template>

<style scoped>
.finished-row > :deep(.fold-panel) { padding-inline-start: 0; }
/* Old Results can have paragraphs here. The opened row shows them in full. */
.finished-row > :deep([data-slot="collapsible-trigger"] > .fold-count) { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row-number { display: inline-block; min-inline-size: calc(2 * var(--indent)); color: var(--color-subtext0); font-size: var(--text-small); font-weight: normal; }
.row-state { display: flex; align-items: center; gap: var(--spacing-1); color: var(--color-subtext1); font-size: var(--text-small); }
</style>
