<script setup lang="ts">
import type { ResultView } from "~/utils/flow";
import { documentPage } from "~/utils/document";

const { r } = defineProps<{ r: ResultView }>();
const page = computed(() => documentPage(r));
const title = computed(() => page.value.changes.find(change => change.title)?.title ?? r.title);
</script>

<template>
  <section :id="r.anchor" class="result document" :class="{ 'reader-card': r.history.length }" data-shape="document" :aria-labelledby="`${r.anchor}-title`" data-stop>
    <header>
      <DocumentMeta :page="page" />
      <h2 :id="`${r.anchor}-title`" v-html="inline(title)" />
      <EntryAsks :questions="r.questions" :stage="r.stage" />
    </header>
    <CorrectedContent :id="r.anchor" :notice="r">
      <RevisionChanges v-if="page.changes.length" :changes="page.changes" />
      <div v-else-if="page.summary" class="grid gap-2" v-html="page.summary" />
      <div v-if="page.whole" class="whole"><ReaderLink :href="`#${page.whole.id}`"><span aria-hidden="true">›</span><span>{{ page.whole.link }}</span></ReaderLink></div>
      <DocumentReading v-else :r="r" :page="page" />
    </CorrectedContent>
  </section>
  <ResultVersions :r="r" />
</template>

<style scoped>
.whole { padding-block: var(--spacing-1); }
.whole > a { display: grid; grid-template-columns: 1ch minmax(0, 1fr); gap: 1ch; color: var(--color-text); text-decoration: none; }
.whole > a > span:first-child { color: var(--color-subtext0); }
@media (hover: hover) and (pointer: fine) {
  .whole > a:hover { text-decoration: underline; }
}
</style>

<style>
.document, .document > header { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; text-wrap: wrap; overflow-wrap: anywhere; }
.document h2 { font-weight: var(--font-weight-bold); text-wrap: pretty; }
.document strong { font-weight: var(--font-weight-semibold); }
</style>
