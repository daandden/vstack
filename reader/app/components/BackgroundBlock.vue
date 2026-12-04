<script setup lang="ts">
import type { StageView } from "~/utils/flow";

defineProps<{ bg: NonNullable<StageView["background"]> }>();
</script>

<template>
  <section :id="bg.id" class="background grid gap-2.5" :aria-labelledby="`${bg.id}-title`" data-stop>
    <h2 :id="`${bg.id}-title`" v-html="inline(bg.title)" />
    <CorrectedContent :id="bg.id" :notice="bg">
    <p class="text-flow-toned" v-html="inline(bg.summary)" />
    <FigureList :figures="bg.figures" />
    <section v-for="(sec, i) in bg.sections" :key="i" class="grid gap-1.5">
      <h3 v-html="inline(sec.heading)" />
      <div class="grid gap-1.5" v-html="prose(sec.body)" />
    </section>
    <ReaderSources :id="`${bg.id}-sources`" :sources="bg.sourceTexts" />
    </CorrectedContent>
  </section>
</template>
