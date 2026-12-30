<script setup lang="ts">
import type { Cites } from "~/utils/format";

defineProps<{ table: { columns: string[]; rows: { cells: string[] }[] }; cites: Cites; label: string }>();
</script>

<template>
  <table class="reader-table document-table" :aria-label="label">
    <caption v-html="inline(table.columns[0]!)" />
    <thead><tr><th v-for="(column, i) in table.columns" :key="i" scope="col" v-html="inline(column)" /></tr></thead>
    <tbody>
      <tr v-for="({ cells }, row) in table.rows" :key="row">
        <td v-for="(cell, i) in cells" :key="i"><template v-if="i"><span class="cell-label" v-html="inline(table.columns[i]!)" />{{ " " }}</template><span v-html="bold(inline(cell, cites))" /></td>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
@media (width > 560px) {
  .document-table :deep(tr:has(> :nth-child(2):last-child)) { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); }
}
</style>
