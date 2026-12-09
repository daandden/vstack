<script setup lang="ts">
import { foldedQuestionOutcome, type QuestionView } from "~/utils/flow";
const { questions } = defineProps<{ questions: QuestionView[] }>();
</script>

<template>
  <ReaderFold v-for="q in questions" :key="q.id" :id="`decided-${q.id}`" :label="q.title" :count="foldedQuestionOutcome(q)" :state="q.answer.state">
    <template #label><span class="row-number">Q{{ q.q }}</span>{{ q.title }}</template>
    <p>{{ foldedQuestionOutcome(q) }}</p>
    <ReaderLink :href="`#${q.id}`">Open Q{{ q.q }} in its Stage →</ReaderLink>
  </ReaderFold>
</template>
