<script setup lang="ts">
import type { ReadingSection } from "~/utils/flow";

withDefaults(defineProps<{ sections: ReadingSection[]; finished?: boolean; showRounds?: boolean }>(), { showRounds: true });
</script>

<template>
  <template v-for="part in sections" :key="part.id">
    <section v-if="part.type === 'round'" :aria-labelledby="showRounds ? `${part.id}-title` : undefined" class="round-history">
      <RoundHeader v-if="showRounds" :round="part.round" :through="part.through" />
      <template v-else><span :id="part.round.id" /><span v-for="member in part.through" :id="member.id" :key="member.id" /></template>
      <template v-for="b in part.blocks" :key="b.id">
        <FinishedAttemptsRow v-if="part.attempts?.has(b.id)" :attempts="part.attempts.get(b.id)!" />
        <StageEntryRow v-else-if="b.kind !== 'question'" :block="b" :finished="finished" />
        <ReadingEntry v-else :block="b" :position="b.position" />
      </template>
    </section>
    <ReaderFold v-else-if="part.type === 'assumed'" :id="`${part.id}-batch`" :label="`${part.count} ${part.count === 1 ? 'decision' : 'decisions'} the agent made`" count="Agent decided" state="agent-decided" class="assumed-history">
      <p class="quiet text-small text-flow-subtext">Not your answers. To reopen one, name it in a picker note.</p>
      <ReadingEntry v-for="b in part.blocks" :key="b.id" :block="b" :position="b.position" />
    </ReaderFold>
    <StageEntryRow v-else-if="part.block.kind !== 'question' && !part.expanded" :block="part.block" :finished="finished" />
    <ReadingEntry v-else :block="part.block" :position="part.block.position" />
  </template>
</template>

<style scoped>
.entry:has(> :deep([data-shape="script"])) + .entry { margin-block-start: var(--section-gap); }
.round-history:not(:first-child) { margin-block-start: var(--spacing-3); }
.boundary + .round-history { margin-block-start: 0; }
.assumed-history:has(> [data-open]) + .round-history { margin-block-start: calc(var(--spacing-3) + var(--spacing-2)); }
.round-history > header { margin-block-end: var(--spacing-1); }
.round-history :deep(.entry) { padding-block: 0; }
.assumed-history :deep([data-reading]) { padding-block: var(--spacing-1); }
.assumed-history :deep([data-reading] > .meta) { display: none; }
.assumed-history :deep(.fold-panel > [data-reading]:last-child) { padding-block-end: 0; }
.assumed-history :deep(.assumed h2) { font: inherit; font-weight: var(--font-weight-semibold); }
.assumed-history :deep(.assumed) { gap: var(--spacing-1); }
</style>
