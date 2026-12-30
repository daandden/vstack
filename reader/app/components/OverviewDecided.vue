<script setup lang="ts">
import { readerFolds } from "~/composables/navigation";
import type { Overview } from "~/utils/overview";

defineProps<{ decided: Overview["decided"] }>();
</script>

<template>
  <HistoryCard id="overview:decided" data-stop :aria-label="decided.heading">
    <div class="section-label">{{ decided.heading }}</div>
    <template v-for="row in decided.rows" :key="row.id">
      <DecidedRow v-if="row.type === 'question'" :question="row.question" />
      <ReaderFold v-else :id="row.id" reveal-on-link :label="row.label" :state="row.state" class="history-line"
        :count="row.result && !readerFolds.has(row.id) ? `${row.count}: ${row.result}` : row.count">
        <template #chevron="{ open }"><span class="arrow" aria-hidden="true">{{ open ? '⌄' : '›' }}</span></template>
        <DecidedRow v-for="question in row.questions" :key="question.id" :question="question" nested />
        <ReaderLink v-if="!row.questions.length" :href="`#${row.stage}`">Open {{ row.label }} →</ReaderLink>
      </ReaderFold>
    </template>
    <ReaderFold v-if="decided.agent" id="overview:agent-decisions" reveal-on-link label="Agent decisions" :count="decided.agent.count" state="agent-decided" class="history-line">
      <template #chevron="{ open }"><span class="arrow" aria-hidden="true">{{ open ? '⌄' : '›' }}</span></template>
      <div v-for="row in decided.agent.rows" :key="row.id" class="work-line agent">
        <ReaderLink :href="`#${row.id}`"><span class="history-number">{{ row.number }}</span> <span v-html="inlineLinkLabel(row.decision)" /></ReaderLink>
        <span data-state="agent-decided"><span class="state-dot" aria-hidden="true" /><ReaderLink v-if="row.reopened" :href="`#${row.reopened.id}`">{{ row.reopened.label }}</ReaderLink><span v-else v-html="inlineLinkLabel(row.pick)" /></span>
      </div>
    </ReaderFold>
  </HistoryCard>
</template>

<style scoped>
.history-line > :deep([data-slot="collapsible-trigger"]) [data-state="answers"] { --state: var(--color-yellow-text); }
.agent > a:first-child { color: inherit; }
</style>
