<script setup lang="ts">
import { defaultDocument, useEventListener } from "@vueuse/core";
import { askLabel, foldedQuestionOutcome, type ReadingBlock } from "~/utils/flow";

const { attempts } = defineProps<{ attempts: (ReadingBlock & { position?: number })[] }>();
const { flow } = useReaderState();
const last = computed(() => flow.value!.question.get(attempts.at(-1)!.id)!);
const selected = shallowRef<string>();
const active = computed(() => selected.value ?? last.value.id);
const repeatedQuestion = computed(() => attempts.length === 2 && attempts.every(block => {
  const ask = flow.value!.question.get(block.id)!;
  return ask.answer.reading?.outcome === "question" && ask.asked_again_by.length;
}));
const outcome = computed(() => `${repeatedQuestion.value ? "You asked a question twice" : foldedQuestionOutcome(last.value)}${last.value.asked_again_by.length ? " · asked again" : ""}`);

useEventListener(defaultDocument, "flow-reveal", (event: Event) => {
  const fragment = (event as CustomEvent<string>).detail;
  const target = flow.value!.aliases.get(fragment) ?? fragment;
  const match = attempts.find(b => target === b.id || target.startsWith(`${b.id}-`));
  if (match) selected.value = match.id;
});
</script>

<template>
  <ReaderFold :id="`${attempts[0]!.id}-attempt-chain`" :label="`Q${last.q} ${last.title}`" :count="outcome"
    :state="last.asked_again_by.length ? 'open' : last.answer.state" class="attempt-chain">
    <template #label><span class="history-number">Q{{ last.q }}</span> {{ last.title }}</template>
    <nav aria-label="Question attempts" class="meta">
      <ReaderLink v-for="block in attempts" :key="block.id" :href="`#${block.id}`" :aria-current="block.id === active ? 'location' : undefined">
        {{ askLabel(flow!, block.id) }}
      </ReaderLink>
    </nav>
    <div v-for="block in attempts" :key="block.id" :hidden="block.id !== active">
      <ReadingEntry :block="block" :position="block.position" row-content />
    </div>
  </ReaderFold>
</template>

<style scoped>
.history-number { display: inline-block; min-inline-size: calc(1.5 * var(--indent)); color: var(--color-subtext0); font-size: var(--text-small); font-weight: normal; }
.attempt-chain :deep(.fold-label) { color: var(--color-text); }
.attempt-chain :deep([data-open] > .fold-label) { font-weight: var(--font-weight-semibold); }
.attempt-chain :deep(.fold-count) { max-inline-size: 48%; overflow-wrap: anywhere; }
.attempt-chain .meta { padding-block-end: var(--spacing-2); }
.attempt-chain .meta [aria-current] { font-weight: var(--font-weight-semibold); }
</style>
