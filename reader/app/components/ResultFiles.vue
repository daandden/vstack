<script setup lang="ts">
import { readerFolds } from "~/composables/navigation";
import { useReaderState } from "~/composables/reader";
import type { filesFor } from "~/utils/resultFiles";

defineProps<{ files: ReturnType<typeof filesFor>['files'] }>();
const { flow } = useReaderState();
</script>

<template>
  <section class="files" aria-label="Files">
    <div class="files-label">Files</div>
    <div v-for="{ a, anchor, download, status, missing, viewer } in files" :id="anchor" :key="anchor" class="file">
      <ReaderFold :id="`${anchor}-row`" :label="a.caption" class="primary-fold" reveal-on-link>
        <template #label>
          <span class="marker" aria-hidden="true">{{ download ? '' : readerFolds.has(`${anchor}-row`) ? '⌄' : '›' }}</span>
          <span>{{ a.caption }}</span>
        </template>
        <template v-if="status" #state>
          <span class="status"><span v-if="missing" class="state-dot" data-state="failed" aria-hidden="true" /><span v-html="status" /></span>
        </template>
        <ArtifactView v-if="viewer" :a="a" :anchor="anchor" :heading="a.caption" :runtime="flow!.runtimes[a.id]" />
        <template v-else>
          <div v-if="a.description" v-html="prose(a.description)" />
          <div v-if="a.launch" :id="`${anchor}-instructions`" v-html="prose(a.launch)" />
          <a v-if="a.url" :href="a.url" rel="noreferrer">{{ a.url }}</a>
        </template>
        <FigureSource :id="`${anchor}-source`" :a="a" />
      </ReaderFold>
      <a v-if="download" class="download" :href="download.href" :download="download.name">{{ download.name }}<template v-if="download.size"> · {{ download.size }}</template> →</a>
    </div>
  </section>
</template>

<style scoped>
.files { margin-block-start: var(--spacing-1); overflow-wrap: anywhere; text-wrap: wrap; }
.files-label { margin-block-end: var(--spacing-2); font-size: var(--text-small); line-height: var(--leading-small); color: var(--color-subtext0); }
.file, .file > .reader-fold > :deep([data-slot="collapsible-trigger"]) { display: grid; grid-template-columns: minmax(0, 1fr) 38%; }
.file > .reader-fold { grid-column: 1 / -1; grid-row: 1; }
.file > .reader-fold > :deep([data-slot="collapsible-trigger"]) { align-items: baseline; gap: 0 1ch; padding-block: var(--spacing-1); }
.file > .reader-fold > :deep([data-slot="collapsible-trigger"] > .fold-chevron) { display: none; }
.file > .reader-fold > :deep([data-slot="collapsible-trigger"] > .fold-label) { display: grid; grid-template-columns: 1ch minmax(0, 1fr); gap: 1ch; white-space: normal; overflow: visible; }
.file > .reader-fold > :deep(.fold-panel) { padding-block-end: var(--spacing-2); }
.marker, .status { color: var(--color-subtext0); font-weight: normal; }
.status, .download { padding-inline-start: 20px; }
.status:has(.state-dot) { text-indent: -13px; }
.state-dot { margin-inline-end: 6px; vertical-align: 2px; }
.download { grid-column: 2; grid-row: 1; align-self: start; padding-block: var(--spacing-1); }
@media (width <= 560px) {
  .file, .file > .reader-fold > :deep([data-slot="collapsible-trigger"]) { grid-template-columns: minmax(0, 1fr); }
  .status, .download { grid-column: 1; grid-row: auto; padding-inline-start: var(--indent); }
  .status:has(.state-dot) { padding-inline-start: 27px; }
}
</style>
