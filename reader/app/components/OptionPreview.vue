<script setup lang="ts">
import type { Figure } from "#flow/model.ts";

const { preview } = defineProps<{ preview: Figure }>();
const lines = computed(() => {
  if (!("text" in preview)) return;
  const text = preview.text.split("\n");
  const separator = text.lastIndexOf("");
  return text.map((line, i) => ({
    text: (i ? "\n" : "") + line,
    kind: /^https?:\/\//.test(line) ? "url" : i === 0 ? "heading" : separator > 0 && i > separator ? "hint" : undefined,
  }));
});
</script>

<template>
  <pre v-if="lines" :id="preview.id" class="preview"><span v-for="(line, i) in lines" :key="i" :class="line.kind">{{ line.text }}</span></pre>
  <QuestionFigure v-else :figure="preview" class="preview" caption-in-row />
</template>

<style scoped>
.preview { margin-block-start: var(--spacing-2); }
pre.preview { padding: 10px var(--spacing-3); background: var(--color-base); border-radius: 6px; font: 13px/19px var(--font-sans); font-variant-ligatures: none; }
.heading { font-weight: var(--font-weight-semibold); }
.url { color: var(--color-blue); }
.hint { color: var(--color-subtext0); }
</style>
