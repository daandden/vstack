<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
import { foldedQuestionOutcome, type ReadingBlock } from "~/utils/flow";

const { block, title } = defineProps<{ block: ReadingBlock & { position?: number }; title: string }>();
const { flow } = useReaderState();
const question = computed(() => flow.value!.question.get(block.id));
</script>

<template>
  <ReaderFold :id="`${block.id}-row`" :label="question ? `Q${question.q} ${title}` : title">
    <template v-if="question" #label><span class="row-number">Q{{ question.q }}</span> {{ title }}</template>
    <template v-if="question" #state>
      <span class="row-state" :data-state="question.open ? 'waiting' : question.answer.state">
        <span class="state-dot" aria-hidden="true" />{{ question.open ? 'waiting for you' : foldedQuestionOutcome(question) }}
      </span>
    </template>
    <ReadingEntry :block="block" :position="block.position" row-content />
  </ReaderFold>
</template>

<style scoped>
.row-number { margin-inline-end: var(--indent); color: var(--color-subtext0); }
.row-state { display: flex; align-items: center; gap: var(--spacing-1); color: var(--color-subtext1); font-size: var(--text-small); }
</style>
