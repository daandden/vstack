<script setup lang="ts">
import type { ResultView } from "~/utils/flow";
import { excerptFor } from "~/utils/review";

const { e } = defineProps<{ e: ResultView["entries"][number] }>();
const excerpt = computed(() => excerptFor(e));
</script>

<template>
  <li :id="e.anchor" class="grid gap-2.5">
    <CorrectedContent :id="e.anchor" :notice="e">
      <SourceExcerpt :excerpt="excerpt" />
      <div v-if="e.note" class="grid gap-2" v-html="prose(e.note as string)" />
      <EntryAsks :questions="e.questions" />
    </CorrectedContent>
  </li>
</template>
