<script setup lang="ts">
import { openDocument, readerFolds, stageCards, tab } from "~/composables/navigation";
import { useReaderState } from "~/composables/reader";
import { roundKey } from "~/utils/round";
import { openedDocument } from "~/utils/document";
import { stageView, type StageView } from "~/utils/flow";

const { stage, separateResult } = defineProps<{ stage: StageView; separateResult?: string }>();
const { flow, pickers } = useReaderState();
const f = computed(() => flow.value!);
const entries = computed(() => stageView(f.value, stage.id, stageCards.get(stage.id), pickers.value));
const opened = computed(() => openedDocument(f.value, openDocument.value, stage.id));
provide(roundKey, computed(() => entries.value.round));
const earlier = computed(() => `${stage.id}-earlier`);
const later = computed(() => `${stage.id}-later`);
const openCount = computed(() => f.value.waiting.byStage.get(stage.id)?.count ?? 0);
const empty = computed(() => !entries.value.card && !entries.value.answers.length && !entries.value.earlierCount && !entries.value.later.length);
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
    <WholeDocument v-if="opened" :opened="opened" />
    <p v-if="separateResult">{{ separateResult }}</p>
    <StageActions v-if="entries.work" :actions="entries.work.actions" />
    <section v-if="entries.history && (stage.meaning || entries.history.changes.length)" :id="`${stage.id}-meaning`" class="reader-card meaning" aria-label="What it means now">
      <div class="section-label">What it means now</div>
      <ul>
        <li v-for="line in stage.meaning" :key="line" v-html="inline(line)" />
        <li v-for="change in entries.history.changes" :key="change.id">
          Changed after this stage: <ReaderLink :href="`#${change.id}`"><span v-html="inlineLinkLabel(change.text)" /></ReaderLink>
        </li>
      </ul>
    </section>
    <ReadingEntry v-if="entries.questionFirst && entries.card" :key="entries.card.id" :block="entries.card" :position="entries.card.position" card />
    <StageWork v-if="entries.work" :work="entries.work" :stage="stage.id" />
    <section v-if="entries.answerHeading || entries.answers.length" class="answers" :class="{ 'reader-card': !entries.singleAnswer }" :aria-label="entries.answerHeading ?? 'Answers'">
      <div v-if="entries.answerHeading" class="section-label">{{ entries.answerHeading }}</div>
      <ReviewRow v-if="entries.older" :id="entries.older.id" :label="entries.older.label" :count="entries.older.count" state="picked">
        <AnswerRow v-for="row in entries.older.group" :key="row.q.id" v-bind="row" />
      </ReviewRow>
      <AnswerRow v-for="row in entries.answers" :key="row.q.id" v-bind="row" />
      <ReaderLink v-for="row in entries.round?.earlier" :key="row.id" class="pending" :href="`#${row.id}`">
        <span>{{ row.label }}</span><span class="quiet" data-state="waiting">not sent yet</span>
      </ReaderLink>
      <ReviewRow v-for="task in entries.work?.completed" :key="task.id" :id="task.id" :label="task.label" :count="task.count" state="finished">
        <p v-for="line in task.evidence" :key="line" v-html="inline(line)" />
      </ReviewRow>
      <ReviewRow v-for="{ block, label, count } in entries.timelines" :key="block.id" :id="`${block.id}-summary`" :label="label" :count="count" state="in-progress">
        <ReadingEntry :block="block" :position="block.position" row-content />
      </ReviewRow>
    </section>
    <FinishedReading v-if="entries.additional" :history="entries.additional" :stage="stage" />
    <section v-if="entries.unanswered.length" class="reader-card answers" aria-label="Without an answer">
      <div class="section-label">{{ entries.card ? "Also without an answer" : "Without an answer" }}</div>
      <AnswerRow v-for="row in entries.unanswered" :key="row.q.id" v-bind="row" />
    </section>
    <div v-if="stage.parent || stage.children.length" class="meta flex flex-wrap gap-x-3">
      <span v-if="stage.parent">Continues <ReaderLink :href="`#${stage.parent}`">{{ stageLabel(stage.parent) }} <span aria-hidden="true">→</span></ReaderLink></span>
      <span v-if="stage.children.length">Continued in <template v-for="(id, i) in stage.children" :key="id">{{ i ? ", " : "" }}<ReaderLink :href="`#${id}`">{{ stageLabel(id) }} <span aria-hidden="true">→</span></ReaderLink></template></span>
    </div>
    <template v-if="entries.history">
      <h3 v-if="entries.history.historical" :id="`${stage.id}-historical`" class="boundary quiet">Older entries, order not recorded</h3>
      <FinishedReading v-if="entries.history.historical" :history="entries.history.historical" :stage="stage" />
      <h3 v-if="entries.history.historical && entries.history.published" :id="`${stage.id}-publication`" class="boundary quiet">In order of publication</h3>
      <FinishedReading v-if="entries.history.published" :history="entries.history.published" :stage="stage" />
    </template>
    <ReaderFold v-else-if="entries.earlierCount" :id="earlier" label="Earlier in this Stage" :count="earlierCount" class="earlier"
      :hidden="entries.earlierInContents && !readerFolds.has(earlier)">
      <h3 v-if="entries.earlierHistorical.length" :id="`${stage.id}-historical`" class="boundary quiet pbs-3">
        Older entries, order not recorded
      </h3>
      <StageReading :sections="entries.earlierHistorical" :show-rounds="showHistoricalRounds" />
      <h3 v-if="entries.earlierHistorical.length && entries.earlierPublished.length" :id="`${stage.id}-publication`" class="boundary quiet pbs-2">In order of publication</h3>
      <StageReading :sections="entries.earlierPublished" :show-rounds="showPublicationRounds" />
    </ReaderFold>
    <ReadingEntry v-if="!entries.questionFirst && entries.card" :key="entries.card.id" :block="entries.card" :position="entries.card.position" card />
    <ReaderFold v-if="entries.later.length" :id="later" label="Later in this Stage"
      :count="entries.laterWaiting ? `${entries.laterWaiting} waiting for you` : `${entries.later.length} ${entries.later.length === 1 ? 'entry' : 'entries'}`"
      :state="entries.laterWaiting ? 'waiting' : undefined">
      <StageEntryRow v-for="{ block, title } in entries.later" :key="block.id" :block="block" :title="title" :class="{ 'primary-fold': block.kind === 'question' }" />
    </ReaderFold>
    <p v-if="!f.closed && openCount === 0 && (!empty || f.waiting.count) && !entries.answers.length && !entries.answerHeading && !entries.work && stage.state !== 'finished' && !entries.showsResultStatus" class="quiet" role="status">This Stage has no open questions.</p>
    <p v-if="empty && stage.state !== 'in-progress' && !stage.result" class="quiet">Nothing recorded yet.</p>
  </section>
</template>

<style scoped>
.stage-view:not([hidden]) {
  display: grid;
  min-block-size: 1lh;
  align-content: start;
  gap: var(--section-gap);
}
.stage-view:has(> .whole-document) > :not(.whole-document) { display: none; }
.pending { display: flex; align-items: baseline; gap: var(--indent); min-block-size: var(--spacing-control); overflow-wrap: anywhere; }
.pending .quiet { margin-inline-start: auto; flex: none; color: var(--color-peach); }
.boundary { font-family: inherit; font-weight: normal; }
.earlier > :deep(.fold-panel:not([hidden])) { padding-block-end: var(--spacing-2); }
.answers > .section-label { margin-block: var(--spacing-1) var(--spacing-2); }
.meaning .section-label { margin-block: var(--spacing-1) var(--spacing-2); }
.meaning ul { display: grid; gap: var(--spacing-1); list-style: disc; padding-inline-start: var(--indent); overflow-wrap: anywhere; }
.meaning li::marker { color: var(--color-subtext0); }
.meaning a { color: inherit; }
.meaning :deep(code) { padding-inline: var(--spacing-1); }
</style>
