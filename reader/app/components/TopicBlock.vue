<script setup lang="ts">
import { useReaderState } from '~/composables/reader';
import type { Flow } from '~/utils/flow';
import { topicPage } from '~/utils/measurements';

const { topic, anchor } = defineProps<{ topic: Flow['topics'][number]; anchor?: string }>();
const { flow } = useReaderState();
const id = computed(() => anchor ?? topic.id);
const page = computed(() => topicPage(flow.value!, topic, id.value));
</script>

<template>
  <article :id="id" class="topic" data-stop>
    <div v-if="topic.questions.length || topic.sourceTexts.length" :id="`${id}-sources`" class="provenance">
      <template v-if="page.links.length">Used for {{ ' ' }}<template v-for="link in page.links" :key="link.id">
        <span v-if="link.before" class="join">{{ link.before }}</span><ReaderLink :href="`#${link.id}`" :aria-label="link.label">{{ link.text }}</ReaderLink>
      </template>{{ ' ' }}</template>
      <template v-for="(source, i) in topic.sourceTexts" :key="source"><span v-if="i">, </span><span v-html="inline(source)" /></template>
    </div>
    <h2 v-html="inline(topic.title)" />
    <CorrectedContent :id="id" :notice="topic">
      <p v-if="page.inlineBody"><span v-html="inline(topic.summary)" /> <span v-html="inline(topic.body)" /></p>
      <template v-else>
        <p v-html="inline(topic.summary)" />
        <div class="grid gap-2" v-html="prose(topic.body)" />
      </template>
      <template v-for="chart in page.charts" :key="chart.anchor">
        <p v-if="chart.finding"><strong>{{ chart.finding.title }}</strong> {{ chart.finding.detail }}</p>
        <MeasureFigure :figure="chart.figure" />
      </template>
      <ExactNumbers :id="`${id}-numbers`" :tables="page.tables" />
    </CorrectedContent>
  </article>
</template>

<style scoped>
.topic { display: grid; gap: 10px; text-wrap: wrap; }
.topic h2 { text-wrap: wrap; font-weight: var(--font-weight-bold); }
.provenance { font-size: var(--text-small); line-height: var(--leading-small); color: var(--color-subtext0); }
.join { color: var(--color-blue); }
</style>
