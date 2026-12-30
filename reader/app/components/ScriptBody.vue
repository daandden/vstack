<script setup lang="ts">
import type { ResultView } from "~/utils/flow";

defineProps<{ script: NonNullable<ResultView['script']>; summary?: string }>();
</script>

<template>
  <div class="grid gap-2">
    <div v-if="summary" class="grid gap-2" v-html="prose(summary)" />
    <p><strong>What it leaves behind:</strong> <span v-html="inline(script.leaves)" /></p>
    <p v-if="script.before"><strong>Before you start:</strong> <span v-html="inline(script.before)" /></p>
  </div>
  <pre class="commands">{{ script.commands }}</pre>
  <p><strong>It worked when</strong> <span v-html="inline(script.worked)" /></p>
</template>

<style scoped>
.commands { padding: 10px 12px; border-radius: 6px; background: var(--color-base); font-size: 13px; line-height: 19px; font-variant-ligatures: none; }
</style>
