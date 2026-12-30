<script setup lang="ts">
import type { quizFor } from "~/utils/quiz";

defineProps<{ quiz: NonNullable<ReturnType<typeof quizFor>> }>();
</script>

<template>
  <p v-if="quiz.optional">You can skip this quiz. It does not approve any work.</p>
  <div v-for="q in quiz.rows" :id="q.id" :key="q.id" class="quiz-question">
    <p v-if="q.prompt"><strong v-html="inline(q.prompt)" /></p>
    <p v-if="q.context" v-html="inline(q.context)" />
    <ol v-if="q.choices" class="choices">
      <li v-for="choice in q.choices" :key="choice.ref" class="choice">
        <span class="letter" :class="{ picked: choice.picked }">{{ choice.letter }}</span>
        <div class="grid min-w-0 gap-1">
          <p><strong v-html="inline(choice.label)" /><span v-if="choice.correct" class="right">right</span></p>
          <p v-if="choice.note" v-html="inline(choice.note)" />
        </div>
      </li>
    </ol>
    <p v-if="q.answer">{{ q.answer }} <span v-if="q.now">{{ q.now }} </span><span v-if="q.explanation" v-html="inline(q.explanation)" /></p>
  </div>
  <p v-for="a in quiz.earlier" :key="a.id">{{ a.text }}</p>
</template>

<style scoped>
.quiz-question:has(> p > strong) { margin-block-start: 10px; }
.choices { display: grid; gap: var(--spacing-4); margin-block-start: var(--spacing-2); list-style: none; padding: 0; }
.quiz-question > p + :not(.choices) { margin-block-start: var(--spacing-2); }
.quiz-question > p:not(:has(strong)) + .choices { margin-block-start: 18px; }
.choice { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: var(--spacing-2); }
.letter {
  margin-block-start: 1px; block-size: 18px; border-radius: var(--radius-sm); background: var(--color-surface0);
  font-size: var(--text-small); line-height: 18px; font-weight: var(--font-weight-semibold); text-align: center;
}
.picked { color: var(--color-mantle); background: var(--color-yellow); }
.right { margin-inline-start: var(--spacing-2); font-size: var(--text-small); font-weight: var(--font-weight-semibold); color: var(--color-green-text); }
</style>
