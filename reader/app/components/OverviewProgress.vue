<script setup lang="ts">
import { readerFolds } from "~/composables/navigation";

const { flow } = useReaderState();
const id = "overview:progress";
// The Overview leaves these records out until a link or the Contents menu opens them.
const opened = shallowRef(false);
watch(() => readerFolds.has(id), open => { if (open) opened.value = true; }, { immediate: true, flush: "sync" });
const progress = computed(() => {
  const f = flow.value!;
  const p = f.progressLists;
  const parts: { label: string; detail?: boolean }[] = [];
  if (p.blocked) parts.push({ label: `${p.blocked} blocked` });
  parts.push({ label: p.tasks.size ? `${p.done} of ${p.work} tasks` : "no tasks yet", detail: !f.progress.complete });
  if (p.skipped) parts.push({ label: `${p.skipped} skipped or not applicable` });
  if (f.progress.prs.some(pr => pr.state === "merged")) parts.push({ label: "PR merged", detail: true });
  if (f.progress.reached) {
    const label = inlineEndLabel(f.progress.reached.value);
    if (label) parts.push({ label, detail: true });
  }
  return parts;
});
const progressState = computed(() => flow.value!.progressLists.blocked ? 'unresolved' : flow.value!.progress.complete ? 'finished' : undefined);
</script>

<template>
  <section v-show="opened" class="reader-card progress-card" aria-label="Reported work">
    <ReaderFold :id="id" toggle-id="overview:progress-row" reveal-on-link label="Progress" class="overview-progress" :class="{ 'primary-fold': flow!.progress.complete }">
      <template #state>
        <span class="progress-state" :data-state="progressState">
          <span v-if="progressState" class="state-dot" aria-hidden="true" />
          <span class="progress-count"><template v-for="(part, i) in progress" :key="part.label"><span v-if="i" class="progress-separator">·</span><span :class="{ 'text-flow-subtext': part.detail }">{{ part.label }}</span></template></span>
        </span>
      </template>
      <ProgressPanel />
    </ReaderFold>
  </section>
</template>

<style scoped>
.progress-card :deep(.overview-label) { margin-block-end: var(--spacing-1); font: var(--text-small)/var(--leading-small) var(--font-sans); color: var(--color-subtext1); }
.progress-card :deep(.fold-count) { max-inline-size: 50%; text-align: end; }
.progress-card :deep(.fold-panel) { overflow-wrap: anywhere; }
.overview-progress > :deep(.fold-panel) { padding-inline-start: 0; }
.progress-state, .progress-count { display: inline-flex; align-items: center; gap: 9px; }
.progress-state { min-inline-size: 0; font-size: var(--text-small); color: var(--color-subtext1); }
.progress-count { flex-wrap: wrap; justify-content: end; }
.progress-separator { color: var(--color-overlay0); }
</style>
