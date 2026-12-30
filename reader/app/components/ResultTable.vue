<script setup lang="ts">
import type { ResultView } from "~/utils/flow";
import { tableFor } from "~/utils/resultRows";

const { r } = defineProps<{ r: ResultView }>();
const table = computed(() => tableFor(r));
</script>

<template>
  <table class="reader-table tabular-nums" :class="{ tickets: table.tickets }" :aria-label="r.title">
    <caption v-if="!table.tickets">{{ table.columns[0]?.label }}</caption>
    <thead><tr>
      <th v-for="(column, i) in table.columns" :key="i" scope="col" :class="{ number: column.type === 'number' }" v-html="inline(column.label)" />
      <th v-if="table.linked" scope="col">Asked in</th>
    </tr></thead>
    <tbody>
      <tr v-for="{ entry, cells, ticket } in table.rows" :id="entry.anchor" :key="entry.anchor">
        <td v-if="entry.correction" :colspan="table.columns.length + Number(table.linked)">
          <CorrectedContent :id="entry.anchor" :notice="entry">
            <dl class="grid gap-1">
              <template v-for="(cell, i) in cells" :key="i">
                <dt class="quiet">{{ cell.label }}</dt><dd v-html="cell.value" />
              </template>
            </dl>
            <EntryAsks :questions="entry.questions" :stage="r.stage" />
          </CorrectedContent>
        </td>
        <template v-else>
          <td v-if="ticket" class="ticket" :colspan="table.columns.length">
            <p><strong v-html="ticket.name" /></p><p class="quiet" v-html="ticket.facts" /><p v-html="ticket.description" />
          </td>
          <td v-for="(cell, i) in cells" :key="i" :class="{ number: cell.type === 'number', 'ticket-column': ticket }">
            <CorrectionNotice v-if="!i" :notice="entry" />
            <template v-if="i"><span class="cell-label" v-html="inline(cell.label)" />{{ " " }}</template>
            <span v-if="cell.type === 'status'" class="status" :data-state="cell.state"><span v-if="cell.state" class="state-dot" aria-hidden="true" /><span v-html="cell.value" /></span>
            <span v-else v-html="cell.value" />
          </td>
          <td v-if="table.linked"><span v-if="entry.questions.length" class="cell-label">Asked in</span><EntryAsks :questions="entry.questions" :stage="r.stage" in-table /></td>
        </template>
      </tr>
    </tbody>
  </table>
</template>

<style scoped>
td:first-child { min-block-size: 1lh; }
.status { display: inline-flex; align-items: baseline; gap: 6px; vertical-align: top; color: var(--color-subtext1); }
.ticket { display: none; }
@media (width > 560px) {
  .reader-table .number { text-align: end; }
  .tickets tr { grid-template-columns: 36px minmax(0, 1.4fr) minmax(0, 2.4fr) 84px 52px; }
  td[colspan] { grid-column: 1 / -1; }
}
@media (width <= 560px) {
  .ticket-column { display: none; }
  .ticket { display: grid; gap: 2px; }
  .tickets tbody { gap: var(--spacing-4); margin-block-start: 6px; }
  .tickets tbody tr { padding: 0; border: 0; }
  .ticket .quiet { color: var(--color-subtext0); font-size: var(--text-small); line-height: var(--leading-small); }
}
</style>
