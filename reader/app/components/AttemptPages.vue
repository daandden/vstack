<script setup lang="ts">
import type { FinishedQuestion } from "~/utils/finished";
import { askLabel } from "~/utils/flow";

const { flow } = useReaderState();
defineProps<{ row: FinishedQuestion; active: string }>();
</script>

<template>
  <nav aria-label="Question attempts" class="meta pbe-2">
    <ReaderLink v-for="block in row.blocks" :key="block.id" :href="`#${block.id}`" :aria-current="block.id === active ? 'location' : undefined">
      {{ askLabel(flow!, block.id) }}
    </ReaderLink>
  </nav>
  <div v-for="block in row.blocks" :key="block.id" :hidden="block.id !== active">
    <ReadingEntry :block="block" :position="block.position" row-content />
  </div>
</template>

<style scoped>
[aria-current] { font-weight: var(--font-weight-semibold); }
</style>
