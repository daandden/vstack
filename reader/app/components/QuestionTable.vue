<script setup lang="ts">
import type { Question } from "#flow/model.ts";

const { table } = defineProps<{ table: NonNullable<Question["table"]> }>();
</script>

<template>
  <table class="question-table">
    <caption>{{ table.columns[0] }}</caption>
    <thead><tr><th v-for="(column, index) in table.columns" :key="index" scope="col">{{ column }}</th></tr></thead>
    <tbody>
      <tr v-for="({ cells }, row) in table.rows" :key="row">
        <th scope="row">{{ cells[0] }}</th>
        <template v-for="(cell, index) in cells" :key="index">
          <td v-if="index"><span>{{ table.columns[index] }}</span><strong>{{ cell }}</strong></td>
        </template>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
.question-table, thead, tbody { display: grid; text-align: start; }
tr { display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; gap: var(--indent); padding: 7px 10px; border-block-end: 1px solid var(--color-surface1); }
tr:has(> :nth-child(3):last-child) { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1.6fr); }
thead tr { background: var(--color-surface0); border: 0; border-radius: var(--radius-sm); font-size: var(--text-small); line-height: 18px; }
th { text-align: inherit; font-weight: inherit; }
thead, strong { font-weight: var(--font-weight-semibold); }
caption, td span { display: none; text-align: start; font: var(--text-small)/var(--leading-small) var(--font-sans); color: var(--color-subtext0); }
@media (width <= 560px) {
  thead { display: none; }
  caption { display: block; margin-block-end: 10px; }
  td span { display: inline; margin-inline-end: 1ch; }
  tbody tr, tbody tr:has(> :nth-child(3):last-child) { grid-auto-flow: row; grid-template-columns: minmax(0, 1fr); gap: 2px; padding: var(--spacing-2) 0; }
}
</style>
