<script setup lang="ts">
import type { FinishedSections } from "~/utils/finished";
import type { StageView } from "~/utils/flow";

defineProps<{ history: FinishedSections; stage: StageView }>();
</script>

<template>
  <div v-if="history.rows.length" :class="history.hasRounds ? 'reader-card history' : 'finished-history'">
    <template v-for="item in history.rows" :key="item.id">
      <RoundHeader v-if="item.type === 'round'" :round="item.round" />
      <template v-else-if="item.type === 'question'">
        <FinishedAttemptsRow v-if="item.repeated" :row="item.repeated" />
        <ReadingEntry v-else :block="item.block" :position="item.block.position" />
      </template>
      <ReadingEntry v-else-if="item.expanded" :block="item.block" :position="item.block.position" />
      <StageEntryRow v-else :block="item.block" finished :summary="item.summary" />
    </template>
  </div>
  <div v-if="history.decisions.length || history.background" class="reader-card history">
    <ReaderFold v-if="history.decisions.length" :id="history.aliases[0]!" label="Agent decisions" :count="history.count" state="agent-decided" class="history-line">
      <template #chevron="{ open }"><span class="arrow" aria-hidden="true">{{ open ? '⌄' : '›' }}</span></template>
      <span v-for="alias in history.aliases.slice(1)" :id="alias" :key="alias" />
      <p class="instructions">To change one, tell the agent in chat, for example “D2: ask me”. While a question is open, the picker note works too.</p>
      <article v-for="{ pick, number, choice, detail, reopened } in history.decisions" :id="pick.id" :key="pick.id" :data-reading="pick.id" data-stop :data-fold-target="`${pick.id}-fold-toggle`">
        <ReaderFold :id="`${pick.id}-fold`" :label="pick.decision" :count="reopened ? undefined : choice" state="agent-decided" :active-stop="pick.id" class="history-line nested" :class="{ linked: reopened }" reveal-on-link>
          <template #chevron="{ open }"><span class="arrow" aria-hidden="true">{{ open ? '⌄' : '›' }}</span></template>
          <template #label><span class="history-number">{{ number }}</span> <span v-html="inlineLinkLabel(pick.decision)" /></template>
          <template v-if="reopened" #beside>
            <span class="linked-outcome" :data-state="reopened.state"><span class="state-dot" aria-hidden="true" />{{ reopened.text }} <ReaderLink :href="`#${reopened.id}`">{{ reopened.name }}</ReaderLink></span>
          </template>
          <CorrectedContent :id="pick.id" :notice="pick">
            <span v-if="stage.assumed[0]?.id === pick.id" :id="`${stage.id}-assumed`" />
            <p><template v-if="reopened"><span v-html="inline(choice)" />{{ ' ' }}</template><template v-if="detail"><span v-html="inline(detail)" />{{ ' ' }}</template><strong>Why:</strong> <span v-html="inline(pick.why)" /></p>
          </CorrectedContent>
        </ReaderFold>
      </article>
    </ReaderFold>
    <ReaderFold v-if="history.background" :id="`${history.background.id}-row`" label="Background" class="history-line background-row">
      <template #chevron="{ open }"><span class="arrow" aria-hidden="true">{{ open ? '⌄' : '›' }}</span></template>
      <BackgroundBlock :bg="history.background" compact />
    </ReaderFold>
  </div>
</template>

<style scoped>
.finished-history > .entry + .entry { margin-block-start: var(--section-gap); }
.history { --outcome: 38%; overflow-wrap: anywhere; text-wrap: wrap; }
.history :deep(.round-header) { display: block; margin-block: var(--spacing-1) var(--spacing-2); color: var(--color-subtext0); }
.history :deep(.round-header:not(:first-child)) { margin-block-start: 14px; }
.history :deep(.round-title) { display: inline; }
.history :deep(strong) { font-weight: var(--font-weight-semibold); }
.history :deep(.entry:has(> .question)) { padding-block: 0; }
.history :deep(:is(.history-line, .question-history, .finished-row) > [data-slot="collapsible-trigger"]) {
  display: grid;
  grid-template-columns: 1ch minmax(0, 1fr) minmax(0, var(--outcome));
  column-gap: 1ch;
  align-items: baseline;
  padding-block: var(--spacing-1);
  color: var(--color-text);
  text-wrap: wrap;
}
.history :deep(.arrow) { color: var(--color-subtext0); }
.history :deep(.fold-label) { white-space: normal; overflow-wrap: anywhere; }
.history :deep([data-slot="collapsible-trigger"][aria-current]:not(:focus-visible)) { background: transparent; }
.history :deep([aria-current]:not(:focus-visible, [data-open]) > .fold-label) { font-weight: normal; }
.history :deep(.fold-label:has(> .history-number)) { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 1ch; }
.history :deep(.history-number) { color: var(--color-subtext0); font-weight: normal; font-size: var(--text-small); min-inline-size: 3.6ch; }
.history :deep(.fold-label code) { padding-inline: var(--spacing-1); }
.history :deep(.fold-count), .history :deep(.linked-outcome) {
  display: block;
  max-inline-size: none;
  padding-inline-start: calc(1ch + 13px);
  margin: 0;
  color: var(--color-subtext0);
  font: inherit;
  overflow-wrap: anywhere;
}
.history :deep(.fold-count[data-state]), .history :deep(.linked-outcome) { text-indent: -13px; }
.history :deep(.fold-count[data-state="picked"]), .history :deep(.fold-count[data-state="written"]) { color: var(--color-text); }
.history :deep(.state-dot) { margin-inline-end: 7px; vertical-align: 2px; }
.history :deep(:is(.history-line, .question-history) > .fold-panel:not([hidden])) { padding-block: var(--spacing-1) var(--spacing-4); }
.history :deep(.background-row > .fold-panel:not([hidden])) { padding-block-end: 0; }
.history :deep(.nested) { --outcome: calc(38% + .76ch); }
.history :deep(.linked) { display: grid; grid-template-columns: minmax(0, 1fr) var(--outcome); gap: 0 1ch; align-items: baseline; }
.history :deep(.linked-outcome) { padding-block: var(--spacing-1); }
.history :deep(.linked-outcome.answer-outcome[data-state="picked"]) { color: var(--color-text); }
.history :deep(.linked > [data-slot="collapsible-trigger"]) { grid-template-columns: 1ch minmax(0, 1fr); }
.history :deep(.linked > .fold-panel) { grid-column: 1 / -1; }
.instructions { margin-block-end: var(--spacing-2); }
@media (width <= 560px) {
  .history :deep(:is(.history-line, .question-history, .finished-row) > [data-slot="collapsible-trigger"]) { grid-template-columns: 1ch minmax(0, 1fr); }
  .history :deep(.linked) { display: block; }
  .history :deep(.fold-count), .history :deep(.linked-outcome) { grid-column: 2; padding-inline-start: 13px; }
  .history :deep(.linked-outcome) { margin-inline-start: var(--indent); }
}
</style>
