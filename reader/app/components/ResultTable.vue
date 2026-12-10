<script setup lang="ts">
import {
  getCoreRowModel, getFilteredRowModel, getSortedRowModel, useVueTable,
  type Column, type ColumnDef, type FilterFn, type SortingFn,
} from "@tanstack/vue-table";
import { defaultDocument, useEventListener } from "@vueuse/core";
import { Button } from "@ui-sdk/vue/button";
import { Input } from "@ui-sdk/vue/input";
import type { ResultView } from "~/utils/flow";

type Entry = ResultView["entries"][number];
const props = defineProps<{ r: ResultView }>();
const search = shallowRef("");
const filtersOpen = shallowRef(false);
const labels = computed(() => (props.r.columns ?? []).map((c, i) => ({
  id: `cell${i}`, label: typeof c === "string" ? c : c.label, type: typeof c === "string" ? "text" : c.type ?? "text", index: i,
})));
const cells = (entry: Entry) => entry.cells as string[];
const linked = computed(() => props.r.entries.some(e => e.questions.length));
const numberSort: SortingFn<Entry> = (a, b, id) => {
  const x = a.getValue<string>(id);
  const y = b.getValue<string>(id);
  const nx = x.trim() ? Number(x) : NaN;
  const ny = y.trim() ? Number(y) : NaN;
  const xIsNumber = Number.isFinite(nx);
  const yIsNumber = Number.isFinite(ny);
  if (xIsNumber && yIsNumber) return nx - ny;
  if (xIsNumber !== yIsNumber) return xIsNumber ? -1 : 1;
  return x.localeCompare(y);
};

const allStatuses = "all";
const exactStatus: FilterFn<Entry> = (row, id, value: string) => row.getValue(id) === value;
exactStatus.resolveFilterValue = (value: string) => value.slice(1);

const columns = computed<ColumnDef<Entry>[]>(() => [
  ...labels.value.map((c): ColumnDef<Entry> => ({
    id: c.id,
    accessorFn: entry => cells(entry)[c.index],
    header: c.label,
    filterFn: c.type === "status" ? exactStatus : "includesString",
    sortingFn: c.type === "number" ? numberSort : "text",
  })),
  ...(linked.value ? [{ id: "questions", header: "Asked in" }] : []),
]);
const statuses = computed(() => labels.value.filter(c => c.type === "status").map(c => ({
  id: c.id,
  label: `Filter ${c.label}`,
  title: c.label,
  items: [
    { label: "all values", value: allStatuses },
    ...[...new Set(props.r.entries.map(e => cells(e)[c.index]!))].sort()
      .map(value => ({ label: value || "(empty)", value: `:${value}` })),
  ],
})));

const table = useVueTable({
  get data() { return props.r.entries; },
  get columns() { return columns.value; },
  getRowId: entry => entry.anchor,
  getCoreRowModel: getCoreRowModel(),
  getFilteredRowModel: getFilteredRowModel(),
  getSortedRowModel: getSortedRowModel(),
  state: { get globalFilter() { return search.value; } },
  globalFilterFn: "includesString",
  sortDescFirst: false,
  enableSortingRemoval: false,
});
const rows = computed(() => table.getRowModel().rows);
const count = computed(() => table.getFilteredRowModel().rows.length);
const sortState = (column: Column<Entry>) => {
  const sorted = column.getIsSorted();
  return sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none";
};
function statusValue(id: string) {
  const value: unknown = table.getColumn(id)?.getFilterValue();
  return typeof value === "string" ? value : allStatuses;
}
function setStatus(id: string, value: string | null) {
  table.getColumn(id)?.setFilterValue(value === allStatuses ? undefined : value ?? undefined);
}

const filename = /^(?:[^\s/\\`]+[/\\])*[^\s/\\`]+\.[a-z][a-z\d]*$/i;
const valueClass = (value = "") => filename.test(value.startsWith("`") && value.endsWith("`") ? value.slice(1, -1) : value) ? "whitespace-nowrap" : undefined;
const STATUS_STATES: Readonly<Record<string, string>> = {
  works: "succeeded", finished: "finished", passed: "succeeded", closed: "closed", merged: "finished",
  active: "in-progress", open: "in-progress", reopened: "reopened", waiting: "waiting", pending: "unknown",
  failed: "failed", blocked: "blocked", unresolved: "unresolved", picked: "picked", interpreted: "resolved",
  retired: "retired", "not started": "not-started", skipped: "skipped", unknown: "unknown",
};
function statusState(value = "") {
  const key = value.trim().toLowerCase();
  if (Object.hasOwn(STATUS_STATES, key)) return STATUS_STATES[key];
}

useEventListener(defaultDocument, "flow-reveal", (event: Event) => {
  const id: unknown = (event as CustomEvent<unknown>).detail;
  if (typeof id !== "string" || !Object.hasOwn(table.getCoreRowModel().rowsById, id)) return;
  if (!Object.hasOwn(table.getFilteredRowModel().rowsById, id)) {
    search.value = "";
    table.resetColumnFilters();
  }
});
</script>

<template>
  <div class="grid min-w-0 gap-1">
    <div class="flex items-center justify-between gap-2 text-small">
      <p role="status" aria-live="polite" aria-atomic="true" class="text-flow-subtext tabular-nums">{{ count }} of {{ r.entries.length }} rows</p>
      <Button class="filter-toggle order-first" :aria-expanded="filtersOpen" :aria-controls="`${r.anchor}-filters`" @click="filtersOpen = !filtersOpen">
        <span class="filter-chevron i-lucide-chevron-right" aria-hidden="true" />
        Filters
      </Button>
    </div>
    <div v-show="filtersOpen" :id="`${r.anchor}-filters`" class="flex flex-wrap items-center gap-2 mbe-1 ps-[var(--indent)] text-small">
      <div class="w-75 max-w-full">
        <Input
          :id="`${r.anchor}-search`"
          v-model="search"
          type="text"
          placeholder="Search this table"
          class="table-search"
          aria-label="Filter rows"
        />
      </div>
      <div v-for="c in statuses" :key="c.id" class="w-50 max-w-full">
        <ReaderSelect
          :id="`${r.anchor}-${c.id}`"
          :label="c.label"
          :prefix="`${c.title}: `"
          class="table-status w-full"
          :model-value="statusValue(c.id)"
          :items="c.items"
          @update:model-value="setStatus(c.id, $event)"
        />
      </div>
      <Button v-if="search || statuses.some(c => statusValue(c.id) !== allStatuses)" data-reader-button="quiet" @click="search = ''; table.resetColumnFilters()">Clear</Button>
    </div>
    <div class="w-full overflow-auto mbs-1">
    <table class="w-full border-collapse tabular-nums">
      <caption data-slot="table-caption" class="sr-only">{{ r.title }}</caption>
      <thead data-slot="table-header" class="result-head">
        <tr v-for="group in table.getHeaderGroups()" :key="group.id" data-slot="table-row">
          <th
            v-for="({ id, column }, i) in group.headers"
            :key="id"
            data-slot="table-head"
            scope="col"
            :aria-sort="column.getCanSort() ? sortState(column) : undefined"
            class="result-cell text-flow-subtext"
            :class="{ 'result-number': labels[i]?.type === 'number', 'status-column': labels[i]?.type === 'status', 'asked-column': column.id === 'questions' }"
          >
            <Button v-if="column.getCanSort()" class="sort-button" :aria-label="`Sort by ${column.columnDef.header}`" @click="column.toggleSorting()">
              <span v-html="inline(String(column.columnDef.header))" />
              <span v-if="column.getIsSorted()" class="sort-mark" aria-hidden="true">{{ column.getIsSorted() === 'asc' ? '↑' : '↓' }}</span>
            </Button>
            <template v-else>{{ column.columnDef.header }}</template>
          </th>
        </tr>
      </thead>
      <tbody data-slot="table-body">
        <template v-for="row in rows" :key="row.id">
          <tr v-if="row.original.correction" data-slot="table-row" class="result-row">
            <td :id="row.id" :colspan="columns.length" data-slot="table-cell" class="result-cell">
              <CorrectedContent :id="row.id" :notice="row.original">
                <dl class="grid gap-1">
                  <template v-for="cell in row.getVisibleCells()" :key="cell.id">
                    <template v-if="cell.column.id !== 'questions'">
                      <dt class="quiet">{{ cell.column.columnDef.header }}</dt>
                      <dd v-html="inline(cell.getValue<string>() ?? '')" />
                    </template>
                  </template>
                </dl>
                <EntryAsks :questions="row.original.questions" :stage="r.stage" />
              </CorrectedContent>
            </td>
          </tr>
          <tr v-else data-slot="table-row" class="result-row">
            <td v-for="(cell, i) in row.getVisibleCells()" :key="cell.id" data-slot="table-cell" class="result-cell" :class="{ 'result-number': labels[i]?.type === 'number' }">
              <template v-if="cell.column.id === 'questions'">
                <EntryAsks :questions="row.original.questions" :stage="r.stage" in-table />
              </template>
              <div v-else :id="i === 0 ? row.id : undefined" :class="{ 'min-h-[1lh]': i === 0 }">
                <CorrectionNotice v-if="i === 0" :notice="row.original" />
                <span v-if="labels[i]?.type === 'status'" class="result-status" :data-state="statusState(cell.getValue<string>())">
                  <span v-if="statusState(cell.getValue<string>())" class="state-dot" aria-hidden="true" />
                  <span v-html="inline(cell.getValue<string>() ?? '')" />
                </span>
                <span v-else :class="valueClass(cell.getValue<string>())" v-html="inline(cell.getValue<string>() ?? '')" />
              </div>
            </td>
          </tr>
        </template>
        <tr v-if="!rows.length" data-slot="table-row">
          <td :colspan="columns.length" data-slot="table-cell" class="py-1 text-start text-small leading-small text-flow-subtext">No matching rows.</td>
        </tr>
      </tbody>
    </table>
    </div>
  </div>
</template>

<style scoped>
.filter-toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--spacing-1);
  color: var(--color-subtext1);
  font-size: var(--text-body);
  background: transparent;
  font-weight: var(--font-weight-semibold);
}
.filter-toggle[aria-expanded=true] { color: var(--color-text); }

.filter-chevron {
  flex: none;
  inline-size: 10px;
  block-size: 10px;
  color: var(--color-overlay0);
}

.filter-toggle[aria-expanded=true] .filter-chevron { rotate: 90deg; }

.table-search {
  font-size: var(--text-small);
}
.table-search:not(:focus), :deep(.table-status:not(:focus, [data-open])) { border-color: var(--color-surface1); }
:deep(.table-status) { font-size: var(--text-body); }

.result-head {
  border-block-end: 1px solid var(--color-surface0);
}

.result-row:has(:target) {
  background: var(--color-surface0);
}

.result-cell {
  font-size: var(--text-body);
  line-height: var(--leading-body);
  padding-block: var(--spacing-1);
  padding-inline: var(--spacing-2);
  vertical-align: top;
  text-align: start;
  overflow-wrap: break-word;
}
.result-cell:not(.result-number) { padding-inline-start: 0; }

.asked-column { width: 30%; }
.status-column { width: 20%; }
.result-head tr:has(.asked-column, .status-column) > :first-child:not(.status-column) { width: 27.5%; }

.result-status {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  vertical-align: top;
  color: var(--color-subtext1);
  font-size: var(--text-small);
}

.result-head .result-cell {
  font-size: var(--text-small);
  line-height: var(--leading-small);
  font-weight: normal;
}

.result-number {
  text-align: end;
}

.result-number .sort-button {
  margin-inline: 0 calc(-1 * var(--spacing-2));
  text-align: end;
  flex-direction: row-reverse;
}

.sort-button {
  justify-content: start;
  gap: var(--spacing-1);
  white-space: normal;
}
.sort-mark { margin-inline-start: 1ch; }
</style>
