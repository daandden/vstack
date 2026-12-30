<script setup lang="ts">
import { readerFolds } from "~/composables/navigation";
import type { DecidedQuestion } from "~/utils/overview";

defineProps<{ question: DecidedQuestion; nested?: boolean }>();
</script>

<template>
  <ReaderFold :id="question.id" :label="question.title" class="history-line" :class="{ nested, linked: question.change }">
    <template #chevron="{ open }"><span class="arrow" aria-hidden="true">{{ open ? '⌄' : '›' }}</span></template>
    <template #label>
      <span v-if="question.number" class="history-number">{{ question.number }}</span>
      <span><span v-html="inlineLinkLabel(question.title)" /><template v-if="question.repetition ?? question.ticket">{{ " " }}<small :class="{ repetition: question.repetition }">{{ question.repetition ?? question.ticket }}</small></template></span>
    </template>
    <template v-if="!question.change" #state>
      <span class="fold-count" :data-state="question.state"><span class="state-dot" aria-hidden="true" /><span v-html="inlineLinkLabel(question.outcome)" /></span>
    </template>
    <template v-else #beside>
      <span class="linked-outcome answer-outcome" :data-state="question.state"><span class="state-dot" aria-hidden="true" /><span v-html="inlineLinkLabel(question.outcome)" /> {{ question.change.text }} <ReaderLink :href="`#${question.change.id}`">{{ question.change.name }}</ReaderLink></span>
    </template>
    <div v-if="readerFolds.has(question.id)" class="detail">
      <div class="grid gap-2" v-html="prose(question.description)" />
      <ReaderLink :href="`#${question.link.id}`">{{ question.link.label }} →</ReaderLink>
    </div>
  </ReaderFold>
</template>

<style scoped>
small { font-size: var(--text-small); line-height: var(--leading-small); color: var(--color-subtext0); }
.repetition { white-space: nowrap; }
:is(.fold-count, .linked-outcome):is([data-state="picked"], [data-state="written"]) { --state: var(--color-yellow-text); }
.detail { display: grid; gap: var(--spacing-2); justify-items: start; }
</style>
