<script setup lang="ts">
import type { MeasureFigure } from '~/utils/measurements';

defineProps<{ id: string; tables: { anchor: string; figure?: MeasureFigure; direction?: string }[] }>();
</script>

<template>
  <ReaderFold v-if="tables.length" :id="id" label="Exact numbers" count="as a table" class="primary-fold exact">
    <template #label><span class="arrow" aria-hidden="true">›</span>Exact numbers</template>
    <template v-for="{ anchor, figure, direction } in tables" :key="anchor">
      <p v-if="direction" class="quiet">{{ direction }}</p>
      <MetricsChart v-if="figure?.kind === 'scatter'" :measurement="figure.measurement" data-only />
      <table v-else-if="figure" class="w-full tabular-nums">
        <caption>{{ figure.caption }}</caption>
        <thead><tr><th scope="col">Date</th><th scope="col">Value ({{ figure.unit }})</th></tr></thead>
        <tbody>
          <tr v-for="row in figure.rows" :key="row.label"><th scope="row">{{ row.label }}</th><td>{{ row.description }}</td></tr>
        </tbody>
      </table>
    </template>
  </ReaderFold>
</template>

<style scoped>
.exact :deep([data-slot="collapsible-trigger"]) {
  display: grid;
  grid-template-columns: 62% minmax(0, 1fr);
  padding-block: var(--spacing-1);
  gap: 0;
}
.exact :deep(.fold-chevron) { display: none; }
.exact :deep(.fold-count) { margin: 0; padding-inline-start: 20px; font: inherit; color: var(--color-subtext0); }
.arrow { display: inline-block; inline-size: var(--indent); color: var(--color-subtext0); }
.exact :deep([data-open]) .arrow { rotate: 90deg; }
.exact :deep(.fold-panel) { padding-inline-start: 0; }
table { margin-block: var(--spacing-2); text-align: start; }
caption, th { text-align: start; color: var(--color-subtext0); font-weight: normal; }
@media (width <= 560px) {
  .exact :deep([data-slot="collapsible-trigger"]) { grid-template-columns: 1fr; }
  .exact :deep(.fold-count) { padding-inline-start: var(--indent); }
}
</style>
