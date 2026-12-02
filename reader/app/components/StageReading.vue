<script setup lang="ts">
import type { ReadingSection } from "~/utils/flow";

defineProps<{ sections: ReadingSection[] }>();
</script>

<template>
  <template v-for="part in sections" :key="part.id">
    <section v-if="part.type === 'round'" :aria-labelledby="`${part.id}-title`" class="entry grid pbs-entry [&+.entry]:border-bs [&+.entry]:border-flow-line">
      <RoundHeader :round="part.round" :numbers="part.numbers" />
      <ReadingEntry v-for="b in part.blocks" :key="b.id" :block="b" :position="b.position" />
    </section>
    <details v-else-if="part.type === 'assumed'" :id="`${part.id}-batch`" class="entry py-1 [&+.entry]:border-bs [&+.entry]:border-flow-line" data-reading-fold data-stop>
      <summary class="min-h-8 py-1 [overflow-wrap:anywhere]">
        <span class="text-flow-text">{{ part.count }} {{ part.count === 1 ? "decision" : "decisions" }} the agent made</span>
        <span class="text-small font-normal text-flow-subtext"> · To reopen one, name it in a picker note.</span>
      </summary>
      <ReadingEntry v-for="b in part.blocks" :key="b.id" :block="b" :position="b.position" />
    </details>
    <ReadingEntry v-else :block="part.block" :position="part.block.position" />
  </template>
</template>
