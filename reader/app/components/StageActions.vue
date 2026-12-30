<script setup lang="ts">
import type { RunningWork } from "~/utils/running";

defineProps<{ actions: RunningWork["actions"] }>();
const emphasis = (s: string) => inline(s).replace(/<[^>]+>|\*\*([^*<>]+)\*\*/g, (match, text) => text ? `<strong>${text}</strong>` : match);
</script>

<template>
  <template v-for="action in actions" :key="action.id">
    <section :id="action.id" class="reader-card instructions" data-stop :aria-label="action.title">
      <div class="meta">Stuck since {{ action.since }}</div>
      <h2>{{ action.title }}</h2>
      <p v-if="action.description" v-html="inline(action.description)" />
      <ol><li v-for="(step, i) in action.steps" :key="i" v-html="emphasis(step)" /></ol>
      <h3>What the agent already tried</h3>
      <ul><li v-for="(attempt, i) in action.tried" :key="i" v-html="inline(attempt)" /></ul>
      <p v-html="emphasis(action.safe)" />
    </section>
    <section v-if="action.waits.length" class="reader-card" aria-label="Waits for this">
      <div class="section-label">Waits for this</div>
      <div v-for="task in action.waits" :key="task.id" class="work-line">
        <span>{{ task.title }}</span><span data-state="unknown"><span class="state-dot" aria-hidden="true" />{{ task.state }}</span>
      </div>
    </section>
  </template>
</template>

<style scoped>
.instructions { display: grid; gap: 10px; overflow-wrap: anywhere; text-wrap: wrap; }
.meta { color: var(--color-subtext0); }
h2 { font-weight: var(--font-weight-bold); }
h3 { font: inherit; margin-block: 6px -4px; }
h3, .instructions :deep(strong) { font-weight: var(--font-weight-semibold); }
ol { display: grid; gap: 6px; padding-inline-start: 3ch; list-style: decimal; }
ul { display: grid; gap: var(--spacing-1); padding-inline-start: var(--indent); list-style: disc; }
ul li::marker { color: var(--color-subtext0); }
.instructions :deep(code) { padding-inline: var(--spacing-1); font: inherit; }
</style>
