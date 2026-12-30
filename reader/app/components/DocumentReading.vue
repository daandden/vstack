<script setup lang="ts">
import type { DocumentPage } from "~/utils/document";
import type { ResultView } from "~/utils/flow";

/** The whole text of one version, with its attachments and sources. */
const { r, page } = defineProps<{ r: ResultView; page: DocumentPage }>();
const attachments = computed(() => filesFor(r, new Map(r.shown.map(a => [a.id, a]))));
const sources = computed(() => [...(page.tracker ? [] : [canonicalSource(r)]), ...(r.doc?.sourceTexts ?? []).map(text => inline(text))].filter(Boolean));
</script>

<template>
  <AttachmentFigure v-if="attachments.lead" :a="attachments.lead.a" :anchor="attachments.lead.anchor" class="media" />
  <DocumentBody :r="r" :doc="r.doc!" />
  <AttachmentFigure v-for="item in attachments.media" :key="item.anchor" :a="item.a" :anchor="item.anchor" class="media" />
  <ResultFiles v-if="attachments.files.length" :files="attachments.files" />
  <ReaderFold v-if="sources.length" :id="r.doc!.sourcesAnchor" label="Sources" :count="`· ${sources.length}`" quiet>
    <ul class="bullets"><li v-for="(source, i) in sources" :key="i" v-html="source" /></ul>
  </ReaderFold>
</template>

<style scoped>
.media { margin-block: var(--spacing-1); }
.media :deep(img) { background: transparent; border-radius: 6px; }
</style>
