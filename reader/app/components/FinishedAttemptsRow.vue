<script setup lang="ts">
import { defaultDocument, useEventListener } from "@vueuse/core";
import type { FinishedQuestion } from "~/utils/finished";

const { row } = defineProps<{ row: FinishedQuestion }>();
const { flow } = useReaderState();
const selected = shallowRef<string>();
const active = computed(() => selected.value ?? row.last.id);
useEventListener(defaultDocument, "flow-reveal", (event: Event) => {
  const fragment = (event as CustomEvent<string>).detail;
  const target = flow.value!.aliases.get(fragment) ?? fragment;
  const match = row.blocks.find(b => target === b.id || target.startsWith(`${b.id}-`));
  if (match) selected.value = match.id;
});
</script>

<template>
  <ReaderFold :id="`${row.blocks[0]!.id}-attempt-chain`" :label="`Q${row.last.q} ${row.last.title}`"
    :count="row.change ? undefined : row.outcome" :state="row.story ? 'written' : row.last.answer.state" class="history-line" :class="{ linked: row.change }">
    <template #chevron="{ open }"><span class="arrow" aria-hidden="true">{{ open ? '⌄' : '›' }}</span></template>
    <template #label>
      <span class="history-number">Q{{ row.last.q }}</span>
      <span><span v-html="inlineLinkLabel(row.last.title)" /> <small>{{ row.repetition }}</small></span>
    </template>
    <template v-if="row.change" #beside>
      <span class="linked-outcome answer-outcome" :data-state="row.last.answer.state"><span class="state-dot" aria-hidden="true" />{{ row.outcome }} {{ row.change.text }} <ReaderLink :href="`#${row.change.id}`">{{ row.change.name }}</ReaderLink></span>
    </template>
    <div v-if="row.story" class="story">
      <template v-for="attempt in row.story" :key="attempt.id">
        <p><strong>{{ attempt.when }}</strong> <span v-html="inline(attempt.description)" /></p>
        <div class="exchange">
          <p class="words">You wrote: “{{ attempt.words }}”</p>
          <p v-if="attempt.reason"><strong>What came of it:</strong> <span v-html="inline(attempt.reason)" /></p>
          <p v-else-if="attempt.reading" class="interpretation"><strong>The agent reads this as:</strong> <span v-html="inline(attempt.reading)" /></p>
        </div>
      </template>
    </div>
    <ReaderFold v-if="row.story" :id="`${row.last.id}-options`" label="Options at that time" :count="row.options" class="history-line nested">
      <template #chevron="{ open }"><span class="arrow" aria-hidden="true">{{ open ? '⌄' : '›' }}</span></template>
      <AttemptPages :row="row" :active="active" />
    </ReaderFold>
    <AttemptPages v-else :row="row" :active="active" />
  </ReaderFold>
</template>

<style scoped>
small { font-size: var(--text-small); line-height: var(--leading-small); color: var(--color-subtext0); white-space: nowrap; }
.story { display: grid; gap: var(--spacing-2); margin-block-end: var(--spacing-2); }
.exchange { display: grid; gap: 6px; }
.exchange p { border-inline-start: 2px solid var(--color-subtext0); padding-inline-start: var(--spacing-3); }
.exchange .words { color: var(--color-yellow-text); border-color: currentColor; white-space: pre-wrap; }
.exchange .interpretation { border-color: var(--color-teal-text); }
.interpretation strong { color: var(--color-teal-text); }
.story :deep(code) { padding-inline: var(--spacing-1); }
@media (width <= 560px) { small { white-space: normal; } }
</style>
