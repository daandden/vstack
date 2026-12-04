<script setup lang="ts">
import type { Flow } from "~/utils/flow";

defineProps<{ topic: Flow["topics"][number] }>();
</script>

<template>
  <article :id="topic.id" class="topic grid gap-2.5" data-stop>
    <h2 v-html="inline(topic.title)" />
    <CorrectedContent :id="topic.id" :notice="topic">
    <p class="text-flow-toned" v-html="inline(topic.summary)" />
    <EntryAsks :questions="topic.questions" :stage="topic.stage" />
    <div class="grid gap-1.5" v-html="prose(topic.body)" />
    <ReaderSources :id="`${topic.id}-sources`" :sources="topic.sourceTexts" />
    </CorrectedContent>
  </article>
</template>
