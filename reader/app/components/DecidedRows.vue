<script setup lang="ts">
import { foldedQuestionOutcome, optionLabel, type QuestionView } from "~/utils/flow";
const { questions } = defineProps<{ questions: QuestionView[] }>();
const outcome = (q: QuestionView) => q.answer.picks ? `You: ${q.answer.picks.map(p => optionLabel(q, p).replace(/^[A-Z]\.\s+/, "")).join(', ')}` : foldedQuestionOutcome(q);
</script>

<template>
  <ReaderFold v-for="q in questions" :key="q.id" :id="`decided-${q.id}`" :label="q.title" :count="outcome(q)" :state="q.answer.state">
    <template #label><span class="row-number">Q{{ q.q }}</span>{{ q.title }}</template>
    <p>{{ outcome(q) }}</p>
    <ReaderLink :href="`#${q.id}`">Open Q{{ q.q }} in its Stage →</ReaderLink>
  </ReaderFold>
</template>
