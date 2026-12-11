<script setup lang="ts">
import type { ComparisonView } from "#flow/model.ts";
import type { Attachment } from "~/utils/flow";

const props = defineProps<{ c: ComparisonView; shown: Map<string, Attachment> }>();
const chosen = computed(() => props.c.alternatives.find((a) => a.ref === props.c.verdict.alternative));
const cells = (criterion: string) => props.c.cells.filter((x) => x.criterion === criterion);
const sides = computed(() => props.c.alternatives.filter((a) => a.attachments?.length));
</script>

<template>
  <div class="grid gap-3">
    <section :id="c.verdict.anchor" class="grid grid-cols-[minmax(4rem,6rem)_minmax(0,1fr)] items-baseline gap-x-4" :data-outcome="c.verdict.outcome">
      <p class="text-small text-flow-subtext">Verdict</p>
      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1 [overflow-wrap:anywhere]">
        <p class="verdict-value"><span class="meta" :data-state="c.verdict.outcome === 'chosen' ? 'finished' : 'unknown'"><span class="state-dot" aria-hidden="true" />{{ VERDICT_LABELS[c.verdict.outcome] }}<template v-if="chosen">:</template></span><a v-if="chosen" class="text-flow-text no-underline" :href="`#${chosen.anchor}`" v-html="inline(chosen.name)" /></p>
        <div class="grid gap-1.5 text-flow-toned" v-html="prose(c.verdict.reason)" />
      </div>
    </section>
    <div class="relative overflow-x-auto">
      <table class="comparison-grid w-full border-collapse tabular-nums [&_th]:min-w-40 [&_td]:min-w-40 [&_th]:text-small [&_th]:text-flow-subtext [&_th]:py-1 [&_thead_th]:border-be [&_thead_th]:border-flow-line [&_thead_th]:font-normal [&_thead_th]:leading-[var(--leading-small)] [&_th]:text-start [&_th]:align-top [&_td]:py-1 [&_td]:text-start [&_td]:align-top [&_tr:target]:bg-flow-accented">
        <thead>
          <tr>
            <th scope="col">Criterion</th>
            <th v-for="a in c.alternatives" :id="a.anchor" :key="a.anchor" scope="col" :data-chosen="a.ref === c.verdict.alternative ? '' : undefined">
              <span v-html="inline(a.name)" /><span v-if="a.ref === c.verdict.alternative"> · chosen</span>
              <p v-if="a.summary" class="text-small text-flow-subtext" v-html="inline(a.summary)" />
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="k in c.criteria" :id="k.anchor" :key="k.anchor">
            <th scope="row" class="text-body! font-normal! text-flow-text!"><span v-html="inline(k.name)" /><p v-if="k.description" class="text-small text-flow-subtext" v-html="inline(k.description)" /></th>
            <td v-for="x in cells(k.ref)" :id="x.anchor" :key="x.anchor" :data-gap="x.assessment ? undefined : ''">
              <span v-if="!x.assessment">not assessed</span>
              <template v-else>
                <div class="grid gap-1.5" v-html="prose(x.assessment.finding)" />
                <p v-if="x.assessment.evidence" class="text-small text-flow-subtext"><span class="font-semibold">Evidence</span> <span v-html="inline(x.assessment.evidence)" /></p>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="sides.length" class="border-bs border-flow-line pbs-2">
      <ReaderFold v-for="a in sides" :key="a.anchor" :id="`${a.anchor}-evidence`" :label="`Evidence for ${a.name}`">
        <template v-for="id in a.attachments" :key="id">
          <AttachmentFigure v-if="shown.get(id)" :a="shown.get(id)!" :anchor="`${a.anchor}-${id}`" />
        </template>
      </ReaderFold>
    </div>
  </div>
</template>

<style scoped>
.verdict-value { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 1ch; font-size: var(--text-small); }
.comparison-grid { overflow-wrap: anywhere; }
.comparison-grid th:first-child { inline-size: 27.5%; }
.comparison-grid:has(th:nth-child(3):last-child) { table-layout: fixed; min-inline-size: 34rem; }
.comparison-grid th:nth-child(2):nth-last-child(2) { inline-size: 37.75%; }
.comparison-grid :is(td, th) { padding-inline-end: var(--spacing-2); }
</style>
