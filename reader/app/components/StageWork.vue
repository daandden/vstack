<script setup lang="ts">
import type { RunningWork } from "~/utils/running";

defineProps<{ work: RunningWork; stage: string }>();
</script>

<template>
  <section v-if="work.map" :id="`${stage}-work`" class="reader-card tickets" aria-label="Where it stands">
    <div class="section-label">Where it stands</div>
    <TicketProgress :map="work.map" />
  </section>
  <section v-for="series in work.checks" :id="series.id" :key="series.id" class="reader-card" :aria-label="series.heading">
    <div class="section-label">{{ series.heading }}</div>
    <template v-for="row in series.rows" :key="row.id">
      <ReviewRow v-if="'older' in row" :id="row.id" :label="row.label" :count="row.count" :state="row.state">
        <CheckRun v-for="run in row.older" :key="run.id" :run="run" />
      </ReviewRow>
      <CheckRun v-else :run="row" />
    </template>
  </section>
</template>

<style>
:is(.stage-view, .overview) .work-line {
  display: grid;
  grid-template-columns: 1ch minmax(0, 1fr) 38%;
  gap: 0 1ch;
  padding-block: var(--spacing-1);
  align-items: baseline;
  overflow-wrap: anywhere;
  text-wrap: wrap;
}
.work-line > :first-child { grid-column: 2; }
.work-line > :last-child { padding-inline-start: calc(1ch + 13px); text-indent: -13px; color: var(--color-subtext0); }
.work-line [data-state="unknown"] { --state: var(--color-subtext0); }
.work-line .state-dot { margin-inline-end: 7px; vertical-align: 2px; }
.work-line > :last-child:not(:has(.state-dot)) { text-indent: 0; }
.work-line small { font-size: var(--text-small); line-height: var(--leading-small); color: var(--color-subtext0); }
:is(.stage-view, .overview) .reader-card:has(> .work-line) > .section-label { margin-block: var(--spacing-1) var(--spacing-2); }
@media (width <= 560px) {
  :is(.stage-view, .overview) .work-line { grid-template-columns: 1ch minmax(0, 1fr); }
  .work-line > :last-child { grid-column: 2; padding-inline-start: 13px; }
  .work-line > :last-child:not(:has(.state-dot)) { padding-inline-start: 0; }
}
</style>
