<script setup lang="ts">
import type { ResultView } from "~/utils/flow";

defineProps<{ rows: NonNullable<ResultView["review"]> }>();
/** The summary names the file; the finding below keeps its full path. */
const fileName = (location: string) => location.replace(/^(`?)(?:[^\s/\\,`]+[/\\])+/, "$1");
</script>

<template>
  <div class="relative overflow-x-auto">
    <table aria-label="Review summary" class="review-table w-full border-collapse tabular-nums [&_th]:text-small [&_th]:text-flow-subtext [&_th]:pe-2 [&_th]:py-1 [&_thead_th]:border-be [&_thead_th]:border-flow-line [&_thead_th]:font-normal [&_thead_th]:leading-[var(--leading-small)] [&_th]:text-start [&_th]:align-top [&_td]:pe-2 [&_td]:py-1 [&_td]:text-start [&_td]:align-top">
      <thead>
        <tr><th scope="col">Axis</th><th scope="col">Status</th><th scope="col">Finding</th><th scope="col">Where</th><th scope="col">Outcome</th></tr>
      </thead>
      <tbody>
        <tr v-for="(row, i) in rows" :key="i">
          <th scope="row" class="whitespace-nowrap text-body! font-normal! text-flow-text!">{{ AXIS_LABELS[row.axis] }}</th>
          <td><span class="meta" :data-state="row.status === 'findings' ? 'failed' : row.status === 'clean' ? 'finished' : row.status === 'blocked' ? 'blocked' : 'unknown'"><span class="state-dot" aria-hidden="true" />{{ REVIEW_LABELS[row.status] }}</span><p v-if="row.reason" v-html="inline(row.reason)" /></td>
          <td><a v-if="row.target" class="text-flow-text" :href="`#${row.target}`" v-html="inline(row.finding ?? '')" /><template v-else>none</template></td>
          <td><span v-if="row.location" :title="row.location" v-html="inline(fileName(row.location))" /><span v-else class="whitespace-nowrap">does not apply</span></td>
          <td class="whitespace-nowrap">{{ row.blocking === undefined ? "does not apply" : row.blocking ? "blocking" : "suggested" }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.review-table { min-inline-size: 38rem; table-layout: fixed; overflow-wrap: anywhere; }
.review-table thead th:nth-child(1) { inline-size: 14.8%; }
.review-table thead th:nth-child(2) { inline-size: 14.3%; }
.review-table thead th:nth-child(3) { inline-size: 31.6%; }
.review-table thead th:nth-child(4) { inline-size: 21.4%; }
</style>
