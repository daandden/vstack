<script setup lang="ts">
import { readerFolds } from "~/composables/navigation";
import { foldedQuestionOutcome, type QuestionView } from "~/utils/flow";

const { id, question, label } = defineProps<{ id: string; question: QuestionView; label: string }>();
const response = computed(() => question.answer.response);
const words = computed(() => response.value?.status === "answered" ? response.value.text : question.answer.legacy?.other);
</script>

<template>
  <div class="earlier-attempt">
    <ReaderFold :id="id" label="Earlier attempt" :count="foldedQuestionOutcome(question)" :state="question.answer.state" reveal-on-link>
      <ReaderLink :href="`#${question.id}`">{{ label }}, asked earlier</ReaderLink>
      <QuestionAnswer :q="question" :anchor="`${id}-answer`" show-pick />
    </ReaderFold>
    <p v-if="words !== undefined && !readerFolds.has(id)" class="earlier-words">{{ words }}</p>
  </div>
</template>

<style scoped>
.earlier-attempt { border-block-start: 1px solid var(--color-surface0); padding-block-start: var(--spacing-2); }
.earlier-words { padding-inline-start: var(--indent); padding-block-end: var(--spacing-1); white-space: pre-wrap; color: var(--color-subtext1); }
</style>
