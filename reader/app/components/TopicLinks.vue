<script setup lang="ts">
import type { Flow } from "~/utils/flow";

const { flow } = defineProps<{ flow: Flow }>();
</script>

<template>
  <section v-if="flow.topicNotes.length" aria-labelledby="topics-notes-heading">
    <h2 id="topics-notes-heading" class="quiet mbe-1 font-normal [font-family:inherit]">Notes · {{ flow.topicNotes.length }}</h2>
    <ReaderFold v-for="{ topic, anchor, askedIn } in flow.topicNotes" :key="topic.id"
      :id="anchor" :label="topic.title" :count="askedIn" reveal-on-link class="primary-fold">
      <TopicBlock :topic="topic" :anchor="`${anchor}-note`" class="reader-card" />
    </ReaderFold>
  </section>
  <p v-else class="quiet">No Topic notes yet.</p>
</template>
