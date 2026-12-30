<script setup lang="ts">
import type { changesOf } from "~/utils/document";

defineProps<{ changes: ReturnType<typeof changesOf>; replaced?: boolean }>();
</script>

<template>
  <div v-for="(change, i) in changes" :key="i" class="change">
    <p v-if="replaced"><strong>{{ change.lead }}</strong> <span v-html="change.text" /> <strong>Why:</strong> <span v-html="change.why" /></p>
    <div v-else class="grid gap-2">
      <p><strong>{{ change.lead }}</strong> <span v-html="change.text" /></p>
      <p><strong>Why:</strong> <span v-html="change.why" /></p>
    </div>
    <SourceExcerpt v-if="change.excerpt" :excerpt="change.excerpt" />
  </div>
</template>

<style scoped>
.change { display: grid; gap: 10px; }
strong { font-weight: var(--font-weight-semibold); }
</style>
