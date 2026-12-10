<script setup lang="ts">
import { readerFolds, stageCards, tab } from "~/composables/navigation";
import { useReaderState } from "~/composables/reader";
import { stageView, type StageView } from "~/utils/flow";

const { stage } = defineProps<{ stage: StageView }>();
const { flow } = useReaderState();
const f = computed(() => flow.value!);
const entries = computed(() => stageView(f.value, stage.id, stageCards.get(stage.id)));
const earlier = computed(() => `${stage.id}-earlier`);
const later = computed(() => `${stage.id}-later`);
const openCount = computed(() => f.value.waiting.byStage.get(stage.id)?.count ?? 0);
const empty = computed(() => !entries.value.card && !entries.value.earlierCount && !entries.value.later.length);
const stageLabel = (id: string) => f.value.stage.get(id)?.label ?? id;
const earlierCount = computed(() => {
  const { earlierCount: count, decidedCount } = entries.value;
  const hasWaitingCard = entries.value.card && f.value.question.get(entries.value.card.id)?.open;
  return `${count} ${count === 1 ? "entry" : "entries"}${decidedCount && (hasWaitingCard || readerFolds.has(earlier.value)) ? ` · ${decidedCount} decided` : ""}`;
});
const roundCount = (sections: typeof entries.value.earlierHistorical) => sections.filter(part => part.type === "round").length;
const showPublicationRounds = computed(() => !entries.value.earlierHistorical.length || roundCount(entries.value.earlierPublished) > 1);
const showHistoricalRounds = computed(() => roundCount(entries.value.earlierHistorical) > 1);
</script>

<template>
  <section :id="stage.id" class="stage-view" :data-tab="stage.id" :data-state="stage.state" :hidden="tab !== stage.id" :aria-label="stage.label">
    <FlowCatchUp :flow="f" :stage="stage.id" :card="entries.card?.id" :earlier-open="readerFolds.has(earlier)" :empty="empty" />
    <div v-if="stage.parent || stage.children.length" class="meta flex flex-wrap gap-x-3">
      <span v-if="stage.parent">Continues <ReaderLink :href="`#${stage.parent}`">{{ stageLabel(stage.parent) }} <span aria-hidden="true">→</span></ReaderLink></span>
      <span v-if="stage.children.length">Continued in <template v-for="(id, i) in stage.children" :key="id">{{ i ? ", " : "" }}<ReaderLink :href="`#${id}`">{{ stageLabel(id) }} <span aria-hidden="true">→</span></ReaderLink></template></span>
    </div>
    <div v-if="stage.state === 'finished'" class="finished-history">
      <h3 v-if="entries.earlierHistorical.length" :id="`${stage.id}-historical`" class="boundary quiet pbe-1">Older entries, order not recorded</h3>
      <StageReading :sections="entries.earlierHistorical" :show-rounds="showHistoricalRounds" finished />
      <h3 v-if="entries.earlierHistorical.length && entries.earlierPublished.length" :id="`${stage.id}-publication`" class="boundary quiet pbs-3 pbe-1">In order of publication</h3>
      <StageReading :sections="entries.earlierPublished" :show-rounds="showPublicationRounds" finished />
    </div>
    <ReaderFold v-else-if="entries.earlierCount" :id="earlier" label="Earlier in this Stage" :count="earlierCount" :keep-card="entries.card?.id" class="earlier">
      <h3 v-if="entries.earlierHistorical.length" :id="`${stage.id}-historical`" class="boundary quiet pbs-3">
        Older entries, order not recorded
      </h3>
      <StageReading :sections="entries.earlierHistorical" :show-rounds="showHistoricalRounds" />
      <h3 v-if="entries.earlierHistorical.length && entries.earlierPublished.length" :id="`${stage.id}-publication`" class="boundary quiet pbs-2">In order of publication</h3>
      <StageReading :sections="entries.earlierPublished" :show-rounds="showPublicationRounds" />
    </ReaderFold>
    <ReadingEntry v-if="entries.card" :key="entries.card.id" :block="entries.card" :position="entries.card.position" card />
    <ReaderFold v-if="entries.later.length" :id="later" label="Later in this Stage"
      :count="entries.laterWaiting ? `${entries.laterWaiting} waiting for you` : `${entries.later.length} ${entries.later.length === 1 ? 'entry' : 'entries'}`"
      :state="entries.laterWaiting ? 'waiting' : undefined">
      <StageEntryRow v-for="{ block, title } in entries.later" :key="block.id" :block="block" :title="title" :class="{ 'primary-fold': block.kind === 'question' }" />
    </ReaderFold>
    <p v-if="openCount === 0 && stage.state !== 'finished'" class="quiet" role="status">This Stage has no open questions.</p>
    <p v-if="empty && stage.state !== 'in-progress'" class="quiet">Nothing recorded yet.</p>
  </section>
</template>

<style scoped>
.stage-view:not([hidden]) {
  display: grid;
  align-content: start;
  gap: var(--spacing-4);
  padding-block-start: var(--reader-view-start, var(--spacing-3));
  padding-block-end: var(--stage-scroll-space, 0px);
  overflow-anchor: none;
}
.boundary { font-family: inherit; font-weight: normal; }
.earlier > :deep(.fold-panel:not([hidden])) { padding-block-end: var(--spacing-2); }
</style>
