<script setup lang="ts">
import type { CorrectionNotice, CorrectionLink } from "#flow/model.ts";

const { notice } = defineProps<{ notice: CorrectionNotice }>();
const { flow } = useReaderState();
function earlierClaim(target: CorrectionLink) {
  if (target.id !== target.result) return;
  const result = flow.value?.stage.get(target.stage)?.results.find(r => r.id === target.result);
  const snapshot = result?.anchor === target.anchor ? result : result?.history.find(r => r.anchor === target.anchor);
  return snapshot?.summary;
}
const replacements = computed(() => notice.corrects.map(relation => ({ relation, claim: earlierClaim(relation.target) })));
</script>

<template>
  <aside v-if="notice.correction" aria-label="Correction notice" class="correction-warning">
    <p data-state="failed"><span class="state-dot" aria-hidden="true" />Corrected by revision {{ notice.correction.replacement.revision }}. Do not rely on this one.</p>
    <ReaderLink :href="`#${notice.correction.head.anchor}`">Open revision {{ notice.correction.head.revision }}, the current one <span aria-hidden="true">→</span></ReaderLink>
  </aside>
  <aside v-for="{ relation, claim } in replacements" :key="relation.id" aria-label="Corrects earlier content" class="correction-backlink" data-state="finished">
    <span class="state-dot" aria-hidden="true" />
    <p>Corrects revision {{ relation.target.revision }}<template v-if="relation.target.edit !== undefined">, edit {{ relation.target.edit }}</template><template v-if="claim">, which said <ReaderLink :href="`#${relation.target.anchor}`"><span v-html="inlineLinkLabel(claim)" /></ReaderLink>{{ /[.!?]$/.test(claim) ? "" : "." }}</template><template v-else>: <ReaderLink :href="`#${relation.target.anchor}`"><span v-html="inlineLinkLabel(relation.target.title)" /></ReaderLink>.</template> Reason: {{ relation.reason }}</p>
  </aside>
</template>

<style scoped>
.correction-backlink a { color: inherit; }
.correction-warning { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: var(--spacing-1) var(--indent); color: var(--color-subtext1); overflow-wrap: anywhere; }
.correction-warning > a { color: var(--color-subtext1); font-size: var(--text-small); line-height: var(--leading-small); }
.correction-warning > a:focus-visible { color: var(--color-text); }
@media (hover: hover) and (pointer: fine) {
  .correction-warning > a:hover { color: var(--color-text); }
}
.correction-warning .state-dot { margin-inline-end: var(--spacing-2); }
.correction-backlink { display: flex; gap: var(--spacing-2); color: var(--color-subtext1); overflow-wrap: anywhere; }
.correction-backlink > .state-dot { flex: none; align-self: start; margin-block-start: 0.5em; }
.correction-backlink > p { max-inline-size: 100ch; text-wrap: wrap; }
</style>
