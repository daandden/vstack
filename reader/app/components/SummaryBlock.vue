<script setup lang="ts">
import type { CloseView } from "#flow/model.ts";
import { useReaderState } from "~/composables/reader";
import { decisionNumber } from "~/utils/answerHistory";
const { flow } = useReaderState();

const props = defineProps<{ close: CloseView }>();
const summary = computed(() => flow.value!.summaries.get(props.close.id)!);
const isCorrection = computed(() => props.close.decisions.some(d => d.corrects.length));
</script>

<template>
  <section :id="close.id" class="summary-block grid gap-2.5" :aria-labelledby="`${close.id}-title`" data-stop>
    <h2 :id="`${close.id}-title`">{{ summary.decidedCount }} {{ summary.decidedCount === 1 ? 'question' : 'questions' }} decided in this Stage</h2>
    <div>
      <SummaryDecision v-for="d in close.decisions.slice(0, 4)" :key="d.question" :close-id="close.id" :decision="d" />
      <ReaderFold v-if="close.decisions.length > 4" :id="`${close.id}-more`" :label="`${close.decisions.length - 4} more`">
        <SummaryDecision v-for="d in close.decisions.slice(4)" :key="d.question" :close-id="close.id" :decision="d" />
      </ReaderFold>
      <ReaderFold v-if="summary.assumed.length" :id="`${close.id}-assumed`" :label="`${summary.assumed.length} ${summary.assumed.length === 1 ? 'decision' : 'decisions'} the agent made`" count="Agent decided" state="agent-decided">
        <div v-for="a in summary.assumed" :key="a.id">
          <CorrectedContent :id="`${close.id}-${a.id}`" :notice="a">
            <ReaderLink :href="`#${a.id}`">{{ decisionNumber(a.id) }} {{ a.decision }}</ReaderLink>: <span v-html="inline(a.pick)" /> <span class="quiet">(<span v-html="inline(a.why)" />)</span>
          </CorrectedContent>
        </div>
      </ReaderFold>
      <div v-if="close.extra?.length" :class="{ 'summary-correction': isCorrection }" :data-state="isCorrection ? 'finished' : undefined">
        <span v-if="isCorrection" class="state-dot" aria-hidden="true" />
        <div><p v-for="(e, i) in close.extra" :key="i" v-html="inline(e)" /></div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.summary-correction { display: flex; align-items: baseline; gap: var(--spacing-2); margin-block-start: var(--spacing-3); color: var(--color-subtext1); }
.summary-correction > .state-dot { flex: none; }
</style>
