<script setup lang="ts">
import type { Overview } from "~/utils/overview";

defineProps<{ step: Overview["stands"]["steps"][number] }>();
</script>

<template>
  <template v-if="step.state === 'finished'"><span class="tick" aria-hidden="true">✓</span>{{ " " }}</template><span v-else class="state-dot" aria-hidden="true" /><ReaderLink :href="`#${step.id}`" :aria-label="step.name">{{ step.label }}</ReaderLink>
</template>

<style scoped>
.tick { color: var(--state); }
.state-dot { vertical-align: 2px; margin-inline-end: 7px; }
</style>
