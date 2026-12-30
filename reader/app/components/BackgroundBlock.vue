<script setup lang="ts">
import type { StageView } from "~/utils/flow";

defineProps<{ bg: NonNullable<StageView["background"]>; compact?: boolean }>();
</script>

<template>
  <section :id="bg.id" class="background grid gap-1" :class="{ compact }" :aria-labelledby="`${bg.id}-title`" data-stop>
    <span v-if="compact" :id="`${bg.id}-title`" class="anchor" :aria-label="bg.title" />
    <h2 v-else :id="`${bg.id}-title`" v-html="inline(bg.title)" />
    <CorrectedContent :id="bg.id" :notice="bg">
    <p v-html="inline(bg.summary)" />
    <FigureList :figures="bg.figures" />
    <section v-for="(sec, i) in bg.sections" :key="i" class="background-section grid gap-1">
      <h3 v-html="inline(sec.heading)" />
      <div class="grid gap-1" :class="{ 'max-w-[680px]': !compact }" v-html="prose(sec.body)" />
    </section>
    <span v-if="compact && !bg.sourceTexts.length" :id="`${bg.id}-sources`" class="anchor" />
    <ReaderSources v-else :id="`${bg.id}-sources`" :sources="bg.sourceTexts" />
    </CorrectedContent>
  </section>
</template>

<style scoped>
.background-section { margin-block-start: var(--spacing-3); }
.background-section + .background-section { margin-block-start: var(--spacing-1); }
.background-section h3 { font: inherit; font-weight: var(--font-weight-semibold); }
.background-section:last-of-type { margin-block-end: var(--spacing-2); }
.anchor { position: absolute; }
.compact .background-section { margin-block-start: 10px; gap: var(--spacing-1); margin-block-end: 0; }
.compact :deep(.bullets) { gap: var(--spacing-1); list-style: disc; }
.compact :deep(.bullets li::before) { content: none; }
.compact :deep(.bullets li::marker) { color: var(--color-subtext0); }
</style>
