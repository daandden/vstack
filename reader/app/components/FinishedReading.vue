<script setup lang="ts">
import type { FinishedSections } from "~/utils/finished";
import type { StageView } from "~/utils/flow";
import HistoryCard from "./HistoryCard.vue";

defineProps<{ history: FinishedSections; stage: StageView }>();
</script>

<template>
  <component :is="history.hasRounds ? HistoryCard : 'div'" v-if="history.rows.length" :class="{ 'finished-history': !history.hasRounds }">
    <template v-for="item in history.rows" :key="item.id">
      <RoundHeader v-if="item.type === 'round'" :round="item.round" />
      <template v-else-if="item.type === 'question'">
        <FinishedAttemptsRow v-if="item.repeated" :row="item.repeated" />
        <ReadingEntry v-else :block="item.block" :position="item.block.position" />
      </template>
      <ReadingEntry v-else-if="item.expanded" :block="item.block" :position="item.block.position" />
      <StageEntryRow v-else :block="item.block" finished :summary="item.summary" />
    </template>
  </component>
  <HistoryCard v-if="history.decisions.length || history.background">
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
  </HistoryCard>
</template>

<style scoped>
.finished-history > .entry + .entry { margin-block-start: var(--section-gap); }
.instructions { margin-block-end: var(--spacing-2); }
</style>
