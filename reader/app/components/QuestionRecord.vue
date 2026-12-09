<script setup lang="ts">
import { questionWait, useReadingClock } from "~/composables/reading-clock";
import { readerFolds } from "~/composables/navigation";
import { useReaderState } from "~/composables/reader";
import { askLabel, foldedQuestionOutcome, type QuestionView } from "~/utils/flow";

const { q, card } = defineProps<{ q: QuestionView; card?: boolean }>();
const { flow } = useReaderState();
const rank = computed(() => flow.value!.waiting.rank.get(q.id));
const fold = computed(() => `${q.id}-fold`);
const full = computed(() => `${q.id}-full`);
const clock = useReadingClock();
const outcome = computed(() => q.open && q.answer.state === "open" ? questionWait(flow.value!.rounds.get(q.round)?.time, clock.value) : foldedQuestionOutcome(q));
const latest = computed(() => flow.value!.latestAttempt.get(q.id));
const status = computed(() => q.answer.correction ? "unresolved" : q.retired || q.asked_again_by.length || (q.answer.response && q.answer.response.status !== "answered") ? "open" : q.answer.state);
</script>

<template>
  <article :id="q.id" class="question" :data-state="q.open && q.answer.state === 'open' ? 'waiting' : q.answer.state" :data-next="rank" :data-retired="q.retired ? '' : undefined"
    :data-fold-target="!card ? `${fold}-toggle` : undefined" :data-reader-fold-target="!card ? full : undefined" data-stop>
    <QuestionBlock v-if="card" :q="q" />
    <ReaderFold v-else :id="fold" :label="`Q${q.q} ${q.title}`" :count="`${outcome}${q.asked_again_by.length ? ' · asked again' : ''}${q.context.correction ? ' · corrected' : ''}`"
      :state="status" :active-stop="q.id" class="question-history" reveal-on-link>
      <template #label><span class="history-number">Q{{ q.q }}</span> {{ q.title }}</template>
      <div v-if="!readerFolds.has(full)" class="history-answer">
        <QuestionAnswer :q="q" :anchor="`${q.id}-history-answer`" show-pick />
        <ReaderLink v-if="latest" :href="`#${latest.id}`">Latest attempt: {{ askLabel(flow!, latest.id) }}<template v-if="latest.stage !== q.stage"> in {{ flow!.stage.get(latest.stage)?.label }}</template></ReaderLink>
      </div>
      <ReaderFold :id="full" label="Full question" quiet>
        <QuestionBlock :q="q" />
      </ReaderFold>
    </ReaderFold>
  </article>
</template>

<style scoped>
.history-number { display: inline-block; min-inline-size: calc(1.5 * var(--indent)); color: var(--color-subtext0); font-size: var(--text-small); }
.question-history :deep(.fold-label) { color: var(--color-text); }
.question-history :deep([data-open] > .fold-label) { font-weight: var(--font-weight-semibold); }
.question-history :deep(.fold-count) { max-inline-size: 48%; overflow-wrap: anywhere; }
.question-history :deep(.state-dot) { flex: none; }
.history-answer { display: grid; gap: var(--spacing-1); padding-block-end: var(--spacing-1); }
</style>
