<script setup lang="ts">
import type { Flow } from '~/utils/flow';

defineProps<{ flow: Flow }>();
</script>

<template>
  <section v-if="flow.topicNotes.length" id="topics-notes-heading" class="topic-notes" aria-label="Notes">
    <TopicBlock v-for="{ topic, anchor } in flow.topicNotes" :key="topic.id" :topic="topic" :anchor="anchor" class="reader-card" />
  </section>
  <p v-else class="quiet">No Topic notes yet.</p>
</template>

<style scoped>
.topic-notes { display: grid; gap: var(--section-gap); }
</style>
