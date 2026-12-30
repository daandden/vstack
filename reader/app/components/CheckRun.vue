<script setup lang="ts">
import type { RunRow } from "~/utils/running";

defineProps<{ run: RunRow }>();
</script>

<template>
  <ReviewRow v-if="run.evidence.length" :id="run.id" :label="run.label" :count="run.count" :state="run.state">
    <ReaderLink v-if="run.question" :href="`#${run.question.id}`">Allowed in {{ run.question.label }}</ReaderLink>
    <p v-for="(line, i) in run.evidence" :key="i" v-html="inline(line)" />
  </ReviewRow>
  <div v-else :id="run.id" class="work-line">
    <span>{{ run.label }}</span>
    <span :data-state="run.state"><span class="state-dot" aria-hidden="true" /><ReaderLink v-if="run.question" :href="`#${run.question.id}`">{{ run.count }}</ReaderLink><template v-else>{{ run.count }}</template></span>
  </div>
</template>

<style scoped>
.work-line a { color: inherit; }
</style>
