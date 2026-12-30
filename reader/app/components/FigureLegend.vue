<script setup lang="ts">
import type { Legend } from "~/utils/diagram-grid";
defineProps<{ entries: Legend }>();
</script>

<template>
  <p class="legend"><template v-for="(entry, i) in entries" :key="entry.label">{{ i ? " " : "" }}<span><span class="line" :style="{ borderColor: entry.colour }" />{{ entry.label }}</span></template></p>
</template>

<style scoped>
.legend { font: var(--text-small)/var(--leading-small) var(--font-sans); color: var(--color-subtext0); text-align: start; }
.legend > span { display: inline-block; max-inline-size: 100%; }
.legend > span + span { margin-inline-start: calc(18px - 1ch); }
.line { display: inline-block; vertical-align: 4px; margin-inline-end: 6px; inline-size: 18px; border-block-start: 2px solid; }
</style>
