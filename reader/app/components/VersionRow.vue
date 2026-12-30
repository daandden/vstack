<script setup lang="ts">
import type { olderVersions } from "~/utils/document";

const { row } = defineProps<{ row: NonNullable<ReturnType<typeof olderVersions>>["rows"][number] }>();
const link = computed(() => `Read the whole ${row.name.toLowerCase()}`);
</script>

<template>
  <ReaderFold :id="row.id" :label="row.name" class="history-line linked version">
    <template #chevron="{ open }"><span class="arrow" aria-hidden="true">{{ open ? '⌄' : '›' }}</span></template>
    <template #beside>
      <span class="linked-outcome"><span class="state-dot" aria-hidden="true" /><ReaderLink :href="row.href" :title="link" :aria-label="`${row.outcome}. ${link}`">{{ row.outcome }}</ReaderLink></span>
    </template>
    <RevisionChanges v-if="row.changes.length" :changes="row.changes" replaced />
    <div v-else class="grid gap-2">
      <div v-if="row.summary" class="grid gap-2" v-html="row.summary" />
      <p><ReaderLink :href="row.href">{{ link }}</ReaderLink></p>
    </div>
  </ReaderFold>
</template>

<style scoped>
.linked-outcome { --state: var(--color-subtext0); text-indent: -13px; }
.linked-outcome > a { color: inherit; text-decoration: none; }
.linked-outcome > a:focus-visible { color: var(--color-text); }
@media (hover: hover) and (pointer: fine) {
  .linked-outcome > a:hover { color: var(--color-text); text-decoration: underline; }
}
</style>
