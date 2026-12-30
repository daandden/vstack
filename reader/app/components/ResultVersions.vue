<script setup lang="ts">
import type { ResultView } from "~/utils/flow";
import { olderVersions } from "~/utils/document";

const { r } = defineProps<{ r: ResultView }>();
const older = computed(() => olderVersions(r));
</script>

<template>
  <HistoryCard v-if="older" class="versions" aria-label="Earlier versions, do not use">
    <div class="section-label">Earlier versions, do not use</div>
    <VersionRow v-for="row in older.rows" :key="row.id" :row="row" />
    <ReviewRow v-if="older.more" :id="`${r.id}-older-versions`" :label="older.more">
      <VersionRow v-for="row in older.rest" :key="row.id" :row="row" />
    </ReviewRow>
  </HistoryCard>
</template>

<style scoped>
.versions > .section-label { margin-block: var(--spacing-1) var(--spacing-2); }
</style>
