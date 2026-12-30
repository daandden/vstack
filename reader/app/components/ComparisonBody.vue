<script setup lang="ts">
import type { ComparisonView } from "#flow/model.ts";
import type { Attachment } from "~/utils/flow";
import { comparisonFor } from "~/utils/resultRows";

const { c, shown } = defineProps<{ c: ComparisonView; shown: Map<string, Attachment> }>();
const view = computed(() => comparisonFor(c));
</script>

<template>
  <div :id="c.verdict.anchor" :data-outcome="c.verdict.outcome" class="grid gap-2">
    <p v-if="view.showVerdict"><strong>Verdict</strong> <span>{{ VERDICT_LABELS[c.verdict.outcome] }}<template v-if="view.chosen">:</template></span> <ReaderLink v-if="view.chosen" :href="`#${view.chosen.anchor}`"><span v-html="view.chosen.name" /></ReaderLink></p>
    <div class="grid gap-2" v-html="prose(c.verdict.reason)" />
  </div>
  <p v-if="view.totals.length" class="narrow">Out of {{ view.maximum }}: <template v-for="(side, i) in view.totals" :key="side.ref"><template v-if="i"> · </template><span :class="{ chosen: side.chosen }" v-html="`${side.name}${side.chosen ? ', chosen,' : ''} ${side.total}`" /></template></p>
  <table class="reader-table comparison">
    <thead><tr>
      <th scope="col">{{ c.max_score === undefined ? 'Criterion' : `Up to ${c.max_score} points each` }}</th>
      <th v-for="a in view.alternatives" :id="a.anchor" :key="a.anchor" scope="col" :class="{ chosen: a.chosen }">
        <span v-html="a.name" /><template v-if="view.totals.length"> · {{ a.total }} of {{ view.maximum }}{{ a.chosen ? ', chosen' : '' }}</template><template v-else-if="a.chosen"> · chosen</template>
        <p v-if="a.summary" class="quiet" v-html="inline(a.summary)" />
      </th>
    </tr></thead>
    <tbody>
      <tr v-for="row in view.distinct" :id="row.anchor" :key="row.anchor">
        <th scope="row"><strong v-html="inline(row.name)" /><p v-if="row.description" class="quiet" v-html="inline(row.description)" /></th>
        <td v-for="{ anchor, alternative, assessment, finding } in row.cells" :id="anchor" :key="anchor">
          <span class="cell-label" :class="{ chosen: alternative.chosen }" v-html="alternative.name" />
          <template v-if="assessment">
            <template v-if="assessment.score !== undefined"><strong>{{ assessment.score }} of {{ c.max_score }}</strong><br><span class="narrow"> · </span></template>
            <span class="finding" v-html="finding" />
            <p v-if="assessment.evidence" class="quiet">Evidence <span v-html="inline(assessment.evidence)" /></p>
          </template>
          <template v-else>not assessed</template>
        </td>
      </tr>
    </tbody>
  </table>
  <div v-if="view.shared.length || view.method" class="grid gap-2">
    <p v-if="view.shared.length">
      {{ view.sharedLead }} <template v-for="row in view.shared" :key="row.anchor">{{ row.before }}<span :id="row.anchor">
        <span v-html="row.title" /><span v-for="detail in row.details" :id="detail.anchor" :key="detail.anchor" v-html="detail.html" />
      </span></template>
    </p>
    <div v-if="view.method" class="grid gap-2" v-html="view.method" />
  </div>
  <p v-if="view.sources.length" class="quiet sources"><template v-for="(source, i) in view.sources" :key="i"><template v-if="i"> · </template><span v-html="source" /></template></p>
  <ReaderFold v-for="a in view.sides" :key="a.anchor" :id="`${a.anchor}-evidence`" :label="`Evidence for ${a.name}`">
    <template v-for="id in a.attachments" :key="id">
      <AttachmentFigure v-if="shown.get(id)" :a="shown.get(id)!" :anchor="`${a.anchor}-${id}`" />
    </template>
  </ReaderFold>
</template>

<style scoped>
.narrow { display: none; }
.comparison tr { grid-template-columns: minmax(0, 1.25fr); }
.chosen, .comparison .chosen { color: var(--color-green-text); }
.sources { color: var(--color-subtext0); }
.finding :deep(p:first-child) { display: inline; }
@media (width <= 560px) {
  .comparison thead:has(:target, p) { display: grid; }
  .comparison thead tr { grid-auto-flow: row; gap: 2px; }
  .narrow { display: inline; }
  .narrow > span { display: inline-block; }
  br { display: none; }
}
</style>
