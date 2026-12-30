<script setup lang="ts">
import type { MeasureFigure } from '~/utils/measurements';

defineProps<{ figure: MeasureFigure }>();
</script>

<template>
  <div class="canvas">
    <p class="caption" v-html="inline(figure.caption)" />
    <dl v-if="figure.kind === 'bars' && !figure.dated" class="bars" :class="{ compact: figure.rows.length > 5 }">
      <template v-for="row in figure.rows" :key="row.label">
        <dt>{{ row.label }}</dt>
        <dd v-if="row.missing" class="missing">{{ row.description }}</dd>
        <dd v-else :title="row.description">
          <span class="measure-fill" :class="{ marked: row.marked }" :style="{ inlineSize: `${row.fraction * 100}%` }" aria-hidden="true" />
          <span class="amount" :class="{ marked: row.marked }" aria-hidden="true">{{ row.valueText }}</span>
          <span class="sr-only">{{ row.description }}</span>
        </dd>
      </template>
    </dl>
    <template v-else>
      <MeasurePlot :figure="figure" />
      <template v-if="figure.kind === 'bars'">
        <p v-for="row in figure.missing" :key="row.label">{{ row.label }}: {{ row.description }}</p>
      </template>
    </template>
  </div>
</template>

<style scoped>
.canvas {
  display: grid;
  gap: var(--spacing-2);
  padding: var(--spacing-4);
  border-radius: 6px;
  background: var(--color-base);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.caption { font-size: var(--text-small); color: var(--color-subtext0); line-height: var(--leading-small); }
.bars {
  display: grid;
  grid-template-columns: min(19ch, 46%) minmax(0, 1fr) minmax(4ch, max-content);
  align-items: center;
  gap: var(--spacing-1) var(--spacing-3);
}
.bars.compact { grid-template-columns: fit-content(46%) minmax(0, 1fr) minmax(3ch, max-content); }
.bars dd { grid-column: 2 / -1; display: grid; grid-template-columns: subgrid; align-items: center; }
.bars .missing { display: block; color: var(--color-subtext0); }
.measure-fill { block-size: var(--spacing-3); border-radius: 2px; background: var(--color-subtext0); }
.measure-fill.marked { background: var(--color-blue); border-start-end-radius: 0; border-end-end-radius: 0; }
.amount.marked { font-weight: var(--font-weight-semibold); }
.amount { text-align: end; }
@media (width <= 560px) {
  .canvas { padding: var(--spacing-3); }
}
</style>
