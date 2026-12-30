<script setup lang="ts">
import type { Figure } from "#flow/model.ts";
import type { ResultView } from "~/utils/flow";

defineProps<{ r: ResultView }>();
const str = (v: unknown) => v as string;
const figures = (v: unknown) => v as Figure[] | undefined;
</script>

<template>
  <ResultTable v-if="r.shape === 'table'" :r="r" />
  <ol v-else-if="r.shape === 'code'" class="grid list-none gap-2.5 ps-0">
    <CodeEntry v-for="e in r.entries" :key="e.anchor" :e="e" />
  </ol>
  <ResultTimeline v-else-if="r.shape === 'timeline'" :r="r" />
  <div v-else-if="r.shape === 'ledger'">
    <ReaderFold v-for="e in r.entries" :id="`${e.anchor}-row`" :toggle-id="e.anchor" :key="e.anchor" :label="`${entryTag(r.shape, e.id)}  ${str(e.claim)}`" :count="CLAIM_LABELS[str(e.status)]" :state="e.status === 'unproven' || e.status === 'cleared' ? 'unknown' : str(e.status)" reveal-on-link class="result-entry primary-fold">
      <template #label><span class="result-row-id">{{ entryTag(r.shape, e.id) }}</span>{{ ' ' + str(e.claim) }}</template>
      <CorrectedContent :id="e.anchor" :notice="e">
      <dl class="result-details">
        <dt>Evidence</dt><dd v-html="inline(str(e.evidence))" />
        <dt>Missing proof</dt><dd v-html="inline(str(e.missing_proof))" />
        <dt>Consequence</dt><dd v-html="inline(str(e.consequence))" />
      </dl>
      <EntryAsks :questions="e.questions" />
      </CorrectedContent>
    </ReaderFold>
  </div>
  <div v-else>
    <ReaderFold v-for="e in r.entries" :id="`${e.anchor}-row`" :toggle-id="e.anchor" :key="e.anchor" :label="`${entryTag(r.shape, e.id)}  ${str(e.title)}`" :count="e.blocking ? 'blocking' : 'suggested'" :state="e.blocking ? 'blocked' : 'suggested'" reveal-on-link class="result-entry primary-fold">
      <template #label><span class="result-row-id">{{ entryTag(r.shape, e.id) }}</span>{{ ' ' + str(e.title) }}</template>
      <CorrectedContent :id="e.anchor" :notice="e">
      <p v-if="!/^finding$/i.test(str(e.label))" class="quiet" v-html="inline(str(e.label))" />
      <dl class="result-details">
        <dt>Impact</dt><dd v-html="inline(str(e.impact))" />
        <dt>Action</dt><dd v-html="inline(str(e.action))" />
        <dt>Evidence</dt><dd :id="`${e.anchor}-evidence`" class="text-flow-toned" v-html="inline(str(e.evidence))" />
      </dl>
      <FigureList :figures="figures(e.figures)" />
      <EntryAsks :questions="e.questions" />
      </CorrectedContent>
    </ReaderFold>
  </div>
</template>

<style scoped>
.result-row-id { display: inline-block; min-inline-size: calc(2 * var(--indent) - var(--text-body) / 2); font-size: var(--text-small); font-weight: normal; color: var(--color-subtext0); }
.result-entry > :deep(.fold-panel:not([hidden])) { display: grid; gap: var(--spacing-1); padding-block-end: var(--spacing-2); }
.result-details { display: grid; grid-template-columns: min(7rem, 32%) minmax(0, 1fr); row-gap: var(--spacing-1); }
.result-details > dt { font-size: var(--text-small); line-height: var(--leading-body); color: var(--color-subtext0); }
</style>
