<script setup lang="ts">
import type { Flow } from "~/utils/flow";

const { topic, anchor } = defineProps<{ topic: Flow["topics"][number]; anchor?: string }>();
const id = computed(() => anchor ?? topic.id);
</script>

<template>
  <article :id="id" class="topic grid gap-1" data-stop>
    <h2 v-html="inline(topic.title)" />
    <CorrectedContent :id="id" :notice="topic">
    <p class="topic-summary text-flow-toned" v-html="inline(topic.summary)" />
    <EntryAsks :questions="topic.questions" :stage="topic.stage" />
    <div class="grid max-w-[680px] gap-1.5" v-html="prose(topic.body)" />
    <ReaderSources :id="`${id}-sources`" :sources="topic.sourceTexts" />
    </CorrectedContent>
  </article>
</template>

<style scoped>
.topic-summary ~ * { margin-block-start: 6px; }
</style>
