<script setup lang="ts">
import { stageWorkName, type Flow } from "~/utils/flow";

const { flow, stage, card, earlierOpen } = defineProps<{
  flow: Flow; stage: string; card?: string; earlierOpen: boolean;
}>();
const waiting = computed(() => {
  const local = flow.waiting.byStage.get(stage)?.items;
  return local?.find(({ q }) => q.id === card) ?? local?.[0] ?? flow.waiting.oldest;
});
const target = computed(() => waiting.value
  ? (waiting.value.q.id !== card || earlierOpen ? waiting.value.q.id : undefined)
  : flow.catchUp.agent?.id === stage ? undefined : flow.catchUp.agent?.id);
const actor = computed(() => waiting.value ? "You" : flow.catchUp.agent ? "Agent" : undefined);
const action = computed(() => waiting.value?.q.title ?? (flow.catchUp.agent
  ? `working on ${stageWorkName(flow, flow.catchUp.agent)}` : "Nothing is waiting on you"));
</script>

<template>
  <dl class="catch-up" aria-label="Catch-up">
    <dt>Goal</dt><dd><strong>{{ flow.catchUp.goal }}</strong></dd>
    <template v-if="flow.catchUp.now"><dt>Now</dt><dd class="catch-up-now" v-html="inline(flow.catchUp.now)" /></template>
    <dt>Next</dt>
    <dd class="catch-up-next" :data-state="waiting ? 'waiting' : actor ? 'in-progress' : undefined">
      <span v-if="actor" class="state-dot" aria-hidden="true" />
      <strong v-if="actor">{{ actor }}</strong>
      <a v-if="target" :href="`#${target}`">{{ action }} <span aria-hidden="true">→</span></a>
      <span v-else>{{ action }}</span>
    </dd>
  </dl>
</template>

<style scoped>
.catch-up { display: grid; grid-template-columns: 42px minmax(0, 1fr); row-gap: 2px; overflow-wrap: anywhere; }
.catch-up dt { font-size: var(--text-small); color: var(--color-subtext0); }
.catch-up strong { font-weight: var(--font-weight-semibold); }
.catch-up-now { color: var(--color-subtext1); }
.catch-up-next { display: flex; align-items: baseline; gap: var(--spacing-2); }
</style>
