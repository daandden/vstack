<script setup lang="ts">
import { tab } from "~/composables/navigation";
const { flow } = useReaderState();
const progress = computed(() => {
  const f = flow.value!;
  const p = f.progressLists;
  return [p.blocked && `${p.blocked} blocked`, p.tasks.size ? `${p.done} of ${p.work} tasks` : "no tasks yet",
    p.skipped && `${p.skipped} skipped or not applicable`, f.progress.prs.some(pr => pr.state === "merged") && "PR merged",
    f.progress.reached && END_LABELS[f.progress.reached.value]?.toLowerCase()].filter((part): part is string => typeof part === "string");
});
const progressState = computed(() => flow.value!.progressLists.blocked ? 'unresolved' : flow.value!.progress.complete ? 'finished' : undefined);
</script>

<template>
  <section id="overview" v-if="flow" data-tab="overview" :hidden="tab !== 'overview'" aria-label="Overview">
    <FlowCatchUp :flow="flow" />
    <ChangedSinceVisit />
    <section aria-labelledby="overview:status">
      <h2 id="overview:status">Status</h2>
      <ReaderFold id="overview:progress" toggle-id="overview:progress-row" reveal-on-link label="Progress" class="overview-progress">
        <template #state>
          <span class="progress-state" :data-state="progressState">
            <span v-if="progressState" class="state-dot" aria-hidden="true" />
            <span class="progress-count"><template v-for="(part, i) in progress" :key="part"><span v-if="i" class="progress-separator">·</span><span>{{ part }}</span></template></span>
          </span>
        </template>
        <ProgressPanel />
      </ReaderFold>
    </section>
    <WayfinderMap v-if="flow.wayfinder" :tickets="flow.wayfinder.tickets" />
    <OverviewDecided :flow="flow" />
  </section>
</template>

<style scoped>
#overview:not([hidden]) { display: grid; align-content: start; padding-block-start: var(--reader-view-start, var(--spacing-3)); }
#overview :deep(.catch-up-next a), #overview :deep(.fold-label:has(.row-number)) { color: var(--color-text); }
#overview > .catch-up { margin-block-end: var(--spacing-4); }
#overview > :is(section, nav, figure) ~ :is(section, nav, figure) { margin-block-start: var(--spacing-3); }
#overview :deep(.overview-label), #overview > section > h2 { margin-block-end: var(--spacing-1); font: var(--text-small)/var(--leading-small) var(--font-sans); color: var(--color-subtext1); }
#overview :deep(.row-number) { display: inline-block; min-inline-size: 28px; color: var(--color-subtext0); font-size: var(--text-small); font-weight: normal; }
#overview :deep(.fold-count) { max-inline-size: 50%; text-align: end; }
#overview :deep(.fold-panel) { overflow-wrap: anywhere; }
.overview-progress > :deep(.fold-panel) { padding-inline-start: 0; }
.overview-progress :deep(#overview\:progress-row[data-open] .fold-label) { color: var(--color-text); }
.progress-state, .progress-count { display: inline-flex; align-items: center; gap: 9px; }
.progress-state { min-inline-size: 0; font-size: var(--text-small); color: var(--color-subtext1); }
.progress-count { flex-wrap: wrap; justify-content: end; }
.progress-separator { color: var(--color-overlay0); }
</style>
