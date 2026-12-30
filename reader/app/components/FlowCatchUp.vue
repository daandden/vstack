<script setup lang="ts">
import type { ReaderPage } from "~/utils/flow";

const { page, update } = defineProps<{ page: ReaderPage; update?: string }>();
</script>

<template>
  <header class="catch-up" aria-label="Catch-up">
    <p class="narrow-view">{{ page.view }}</p>
    <p v-if="page.goal" class="goal">Goal: {{ page.goal }}</p>
    <p role="status" :data-state="page.status.state">
      <span class="state-dot" aria-hidden="true" /><strong>{{ page.status.lead }}</strong><template v-if="page.status.detail">{{ " " }}<span>{{ page.status.detail }}</span></template>
      <span v-if="update" class="quiet"> {{ update }}</span>
    </p>
  </header>
</template>

<style scoped>
.catch-up { display: grid; gap: var(--spacing-1); overflow-wrap: anywhere; text-wrap: wrap; }
.narrow-view, .goal { color: var(--color-subtext0); }
.narrow-view { display: none; font-size: var(--text-small); line-height: var(--leading-small); }
.catch-up strong { font-weight: var(--font-weight-semibold); }
.catch-up .state-dot { vertical-align: 2px; margin-inline-end: 1ch; }
@media (width <= 560px) {
  .narrow-view { display: block; }
}
</style>
