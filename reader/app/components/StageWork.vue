<script setup lang="ts">
import type { RunningWork } from "~/utils/running";

defineProps<{ work: RunningWork }>();
</script>

<template>
  <section v-if="work.map" class="reader-card tickets" aria-label="Where it stands">
    <div class="section-label">Where it stands</div>
    <EnlargeFigure title="Ticket dependencies" caption-in-row>
      <template #media="{ enlarged }">
        <DiagramFigure :source="work.map.source" :name="work.map.name" :tickets="work.map.nodes" :fit="enlarged" />
      </template>
    </EnlargeFigure>
    <div v-for="node in work.map.nodes" :key="node.id" class="work-line">
      <span>{{ node.title }}</span><span :data-colour="node.colour"><span class="state-dot" aria-hidden="true" />{{ node.status }}{{ node.after }}</span>
    </div>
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

<style scoped>
.tickets :deep(.decision-visual) { padding: 0; background: transparent; }
.tickets .work-line { display: none; }
[data-colour="green"] { --state: var(--color-green); }
[data-colour="blue"] { --state: var(--color-blue); }
[data-colour="subtext0"] { --state: var(--color-subtext0); }
@media (width <= 560px) {
  .tickets :deep(.figure-embed) { display: none; }
  .tickets .work-line { display: grid; }
}
</style>

<style>
.stage-view .work-line {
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
.stage-view .reader-card:has(> .work-line) > .section-label { margin-block: var(--spacing-1) var(--spacing-2); }
@media (width <= 560px) {
  .stage-view .work-line { grid-template-columns: 1ch minmax(0, 1fr); }
  .work-line > :last-child { grid-column: 2; padding-inline-start: 13px; }
}
</style>
