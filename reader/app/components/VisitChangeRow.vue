<script setup lang="ts">
import { readerFolds } from "~/composables/navigation";
import type { changesSinceVisit } from "~/utils/flow";

const { change } = defineProps<{ change: ReturnType<typeof changesSinceVisit>["entries"][number] }>();
const { flow } = useReaderState();
const fold = computed(() => `overview:change:${change.id}`);
const topic = computed(() => change.block.kind === "topic" ? flow.value!.topics.find(t => t.id === change.id) : undefined);
const preview = computed(() => {
  const stage = change.block.stage ? flow.value!.stage.get(change.block.stage) : undefined;
  switch (change.block.kind) {
    case "result": {
      const first = change.result?.doc?.sections[0]?.blocks[0];
      return change.result?.summary || (first && "prose" in first ? first.prose : undefined);
    }
    case "question": {
      const question = flow.value!.question.get(change.id);
      return question && foldedQuestionOutcome(question);
    }
    case "background": return stage?.background?.summary;
    case "assumed": return stage?.assumed.find(a => a.id === change.id)?.pick;
    case "reading": {
      const reading = stage?.readings.find(r => r.id === change.id)?.reading;
      return reading && (reading.outcome === "resolved" ? reading.decision : reading.unresolved);
    }
  }
});
</script>

<template>
  <ReaderFold :id="fold" :label="change.label" :count="`${change.status}${change.historical ? ' · Historical' : ''}`">
    <div v-if="readerFolds.has(fold)" class="grid gap-1 pb-2">
      <TopicBlock v-if="topic" :topic="topic" :anchor="`${fold}-topic`" />
      <p v-else-if="preview" v-html="inline(preview)" />
      <ReaderLink :href="`#${change.destination}`">{{ change.destination === change.id ? 'Open entry' : 'Compare revisions' }}<template v-if="change.stageLabel"> in {{ change.stageLabel }}</template> →</ReaderLink>
    </div>
  </ReaderFold>
</template>
