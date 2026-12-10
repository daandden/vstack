<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
const { flow } = useReaderState();
import { askLabel } from "~/utils/flow";

defineProps<{ questions: string[]; stage?: string; inTable?: boolean }>();
const askName = (id: string) => askLabel(flow.value!, id);
const ask = (id: string) => flow.value!.question.get(id);
</script>

<template>
  <p v-if="questions.length" class="flex flex-wrap items-baseline gap-x-[9px] text-flow-subtext" :class="inTable ? 'text-body' : 'text-small'">
    <span v-if="!inTable">Asked in</span>
    <template v-for="(id, i) in questions" :key="id"><span v-if="i" :class="{ 'asked-separator': !inTable }" aria-hidden="true">·</span><ReaderLink :class="inTable ? 'asked-cell-link' : 'asked-link'" :href="`#${id}`">{{ askName(id) }}<template v-if="stage && ask(id)?.stage !== stage"> in {{ flow?.stage.get(ask(id)!.stage)?.label }}</template><template v-if="!inTable"> →</template></ReaderLink></template>
  </p>
</template>

<style scoped>
.asked-link { color: var(--color-subtext1); }
.asked-cell-link { color: var(--color-text); }
.asked-separator { color: var(--color-overlay0); }
</style>
