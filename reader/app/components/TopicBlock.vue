<script setup lang="ts">
import type { Flow } from "~/utils/flow";

defineProps<{ topic: Flow["topics"][number] }>();
</script>

<template>
  <article :id="topic.id" class="topic grid gap-2.5" data-stop>
    <CorrectionNotice :notice="topic" />
    <h2 v-html="inline(topic.title)" />
    <p class="text-flow-toned" v-html="inline(topic.summary)" />
    <EntryAsks :questions="topic.questions" :stage="topic.stage" />
    <div class="grid gap-1.5" v-html="prose(topic.body)" />
    <ReaderSources :id="`${topic.id}-sources`" :sources="topic.sourceTexts" />
  </article>
</template>
