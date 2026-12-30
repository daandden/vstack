<script setup lang="ts">
import type { CloseView } from "#flow/model.ts";
import { foldedQuestionOutcome } from "~/utils/flow";
const { closeId, decision: d } = defineProps<{ closeId: string; decision: CloseView["decisions"][number] }>();
const { flow } = useReaderState();
const q = computed(() => flow.value!.question.get(d.question));
const outcome = computed(() => q.value ? foldedQuestionOutcome(q.value) : PROVENANCE[d.current_answer]);
</script>

<template>
  <ReaderFold :id="`${closeId}-${d.question}-row`" :toggle-id="`${closeId}-${d.question}`" :label="`Q${q?.q} ${d.correction ? q?.title ?? 'Corrected decision' : d.text}`" :count="outcome" :state="d.current_answer" reveal-on-link class="primary-fold">
    <template #label><span class="decision-number">Q{{ q?.q }}</span> {{ d.correction ? q?.title ?? 'Corrected decision' : d.text }}</template>
    <CorrectedContent :id="`${closeId}-${d.question}`" :notice="d">
      <p><a :href="`#${d.question}`">Q{{ q?.q }}</a> <span class="quiet">({{ PROVENANCE[d.answer] }}{{ d.affected ? ", historical summary affected by Correction" : "" }})</span>: <span v-html="inline(d.text)" /></p>
    </CorrectedContent>
    <template v-if="d.affected">
      <p v-if="d.current_text !== d.text">Current summary: <span v-html="inline(d.current_text)" /></p>
      <p>Current answer: {{ PROVENANCE[d.current_answer] }}. <span v-if="d.current_reading?.outcome === 'resolved'" v-html="inline(d.current_reading.decision)" /><span v-else-if="d.current_reading" v-html="inline(d.current_reading.unresolved)" /></p>
      <p v-if="q?.answer.correction"><a :href="`#${q.answer.correction.head.anchor}`">Current corrected reading</a></p>
    </template>
  </ReaderFold>
</template>

<style scoped>
.decision-number { display: inline-block; min-inline-size: calc(1.5 * var(--indent)); color: var(--color-subtext0); font-size: var(--text-small); }
</style>
