<script setup lang="ts">
import type { questionFor } from "~/utils/question";

const { attempt, owner } = defineProps<{ owner: string; attempt: ReturnType<typeof questionFor>["previous"][number] }>();
</script>

<template>
  <div class="earlier-attempt">
    <p v-if="attempt.picks"><a :href="`#${attempt.question.id}`">You picked: {{ attempt.picks }}</a></p>
    <p v-if="attempt.words !== undefined"><a :href="`#${attempt.question.id}`">You wrote: “{{ attempt.words }}”</a></p>
    <p v-else-if="!attempt.picks" class="unanswered"><a :href="`#${attempt.question.id}`">{{ attempt.status }}</a></p>
    <PickNotes v-if="attempt.notes" :notes="attempt.notes" :owner="`${owner}-${attempt.question.id}`" />
    <p v-if="attempt.outcome" class="outcome"><strong>What came of it:</strong> <span v-html="inline(attempt.outcome)" /></p>
    <QuestionAnswer v-if="attempt.question.answer.correction" :q="attempt.question" :anchor="`${owner}-${attempt.question.id}-earlier-reading`" compact />
  </div>
</template>

<style scoped>
.earlier-attempt { display: grid; gap: 6px; }
.earlier-attempt p { padding-inline-start: var(--spacing-3); border-inline-start: 2px solid var(--color-yellow); }
.earlier-attempt a { color: var(--color-yellow-text); white-space: pre-wrap; }
.earlier-attempt a:hover { text-decoration: underline; }
.earlier-attempt .unanswered a { color: var(--color-subtext0); }
.outcome strong { font-weight: var(--font-weight-semibold); }
.earlier-attempt :is(.outcome, .unanswered) { border-color: var(--color-subtext0); }
</style>
