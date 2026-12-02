<script setup lang="ts">
import { current } from "~/composables/navigation";
import { useReaderState } from "~/composables/reader";
import { foldedQuestionOutcome, type QuestionView } from "~/utils/flow";

const { q, card } = defineProps<{ q: QuestionView; card?: boolean }>();
const { flow } = useReaderState();
const disclosure = useTemplateRef<HTMLDetailsElement>("disclosure");
const expanded = shallowRef(false);
const rank = computed(() => flow.value!.waiting.rank.get(q.id));
const outcome = computed(() => {
  const status = foldedQuestionOutcome(q);
  return /^(You|Agent)/.test(status) ? status : status.charAt(0).toLowerCase() + status.slice(1);
});

watch(() => q.open, open => {
  expanded.value = !open && (current.value === q.id || disclosure.value?.contains(document.activeElement) === true);
});
</script>

<template>
  <article v-if="card" :id="q.id" class="question" :data-state="q.answer.state" :data-next="rank" :data-retired="q.retired ? '' : undefined" data-stop>
    <QuestionBlock :q="q" />
  </article>
  <article v-else :id="q.id" class="question grid gap-2.5" :data-fold-target="`${q.id}-fold`" :data-state="q.answer.state" :data-next="rank" :data-retired="q.retired ? '' : undefined" data-stop>
    <details :id="`${q.id}-fold`" ref="disclosure" data-reading-fold :open="q.open || expanded" @toggle="expanded = !q.open && disclosure?.open === true">
      <summary v-show="!q.open" class="history-question" :title="q.title" :aria-current="current === q.id ? 'location' : undefined">
        <span class="i-lucide-chevron-right history-chevron" aria-hidden="true" />
        <span class="history-title"><span class="history-number">Q{{ q.q }} </span>{{ q.title }}</span>
        <span class="history-state">
          <span class="state-dot" aria-hidden="true" />
          <span>{{ outcome }}<template v-if="q.context.correction || q.answer.correction"> · Corrected</template></span>
        </span>
      </summary>
      <QuestionBlock :q="q" />
    </details>
  </article>
</template>

<style scoped>
.history-question { display: flex; align-items: center; inline-size: 100%; min-block-size: var(--spacing-control); gap: var(--spacing-1); border-radius: var(--radius-sm); }
.history-chevron { flex: none; inline-size: 10px; block-size: 10px; color: var(--color-overlay0); }
details[open] > .history-question > .history-chevron { rotate: 90deg; }
.history-number { display: inline-block; min-inline-size: calc(2 * var(--indent)); color: var(--color-subtext0); font-size: var(--text-small); }
.history-question[aria-current="location"] { background: var(--color-surface0); }
.history-question[aria-current="location"] .history-title { font-weight: var(--font-weight-semibold); }
.history-title { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: normal; color: var(--color-text); }
.history-state { display: flex; align-items: center; max-inline-size: 50%; gap: 6px; margin-inline-start: var(--indent); overflow-wrap: anywhere; font-size: var(--text-small); font-weight: normal; }
</style>
