<script setup lang="ts">
import { readerFolds } from "~/composables/navigation";
import { useReaderState } from "~/composables/reader";
import { askLabel, foldedQuestionOutcome, isDecided, type QuestionView } from "~/utils/flow";
import { roundKey } from "~/utils/round";

const { q, card } = defineProps<{ q: QuestionView; card?: boolean }>();
const { flow } = useReaderState();
const rank = computed(() => flow.value!.waiting.rank.get(q.id));
const fold = computed(() => `${q.id}-fold`);
const full = computed(() => `${q.id}-full`);
const answered = computed(() => isDecided(q));
const round = inject(roundKey, undefined);
const outcome = computed(() => {
  if (!q.open || q.answer.state !== "open") return foldedQuestionOutcome(q);
  return round?.value?.links.some(link => link.id === q.id) ? "not sent yet" : "waiting";
});
const latest = computed(() => flow.value!.latestAttempt.get(q.id));
const pickInRow = computed(() => !!q.answer.picks && !latest.value);
const status = computed(() => q.answer.correction ? "unresolved" : q.retired || q.asked_again_by.length || (q.answer.response && q.answer.response.status !== "answered") ? "open" : q.answer.state);
</script>

<template>
  <article :id="q.id" class="question" :data-state="q.open && q.answer.state === 'open' ? 'waiting' : q.answer.state" :data-next="rank" :data-retired="q.retired ? '' : undefined"
    :data-fold-target="!card ? `${fold}-toggle` : undefined" :data-reader-fold-target="!card && !answered ? full : undefined" data-stop>
    <QuestionBlock v-if="card" :q="q" />
    <ReaderFold v-else :id="fold" :label="`Q${q.q} ${q.title}`" :count="`${outcome}${q.asked_again_by.length ? ' · asked again' : ''}${q.context.correction ? ' · corrected' : ''}`"
      :role="pickInRow ? 'region' : undefined" :aria-label="pickInRow ? 'Current outcome' : undefined"
      :state="status" :active-stop="q.id" class="question-history" :class="{ 'primary-fold': !q.asked_again_by.length }" reveal-on-link>
      <template v-if="flow?.stage.get(q.stage)?.state === 'finished'" #chevron="{ open }"><span class="arrow" aria-hidden="true">{{ open ? '⌄' : '›' }}</span></template>
      <template #label><span class="history-number">Q{{ q.q }}</span> <span v-html="inlineLinkLabel(q.title)" /></template>
      <QuestionBlock v-if="answered" :q="q" :in-row="pickInRow" />
      <template v-else>
        <div v-if="!readerFolds.has(full)" class="history-answer">
          <QuestionAnswer :q="q" :anchor="`${q.id}-history-answer`" show-pick compact />
          <ReaderLink v-if="latest" :href="`#${latest.id}`">Latest attempt: {{ askLabel(flow!, latest.id) }}<template v-if="latest.stage !== q.stage"> in {{ flow!.stage.get(latest.stage)?.label }}</template></ReaderLink>
        </div>
        <ReaderFold :id="full" label="Full question" quiet>
          <QuestionBlock :q="q" />
        </ReaderFold>
      </template>
    </ReaderFold>
  </article>
</template>

<style scoped>
.history-number { display: inline-block; min-inline-size: calc(1.5 * var(--indent)); color: var(--color-subtext0); font-size: var(--text-small); font-weight: normal; }
.question-history[role="region"] :deep([data-open] > .fold-label) { white-space: normal; overflow-wrap: anywhere; }
.question-history :deep(.fold-count) { max-inline-size: 48%; overflow-wrap: anywhere; }
.question-history :deep(.state-dot) { flex: none; }
.history-answer { display: grid; gap: var(--spacing-1); padding-block-end: var(--spacing-1); }
</style>
