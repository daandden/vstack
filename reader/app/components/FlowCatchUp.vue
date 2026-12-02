<script setup lang="ts">
import { stageWorkName, type Flow } from "~/utils/flow";
import { useElementVisibility } from "@vueuse/core";

const { flow, stage, card, earlierOpen } = defineProps<{
  flow: Flow; stage?: string; card?: string; earlierOpen?: boolean;
}>();
const waiting = computed(() => {
  const local = stage ? flow.waiting.byStage.get(stage)?.items : undefined;
  return local?.find(({ q }) => q.id === card) ?? local?.[0] ?? flow.waiting.oldest;
});
const blockerRow = shallowRef<HTMLElement | null>(null);
const blockerVisible = !stage && useElementVisibility(blockerRow);
if (!stage) onMounted(() => {
  watch(waiting, item => {
    blockerRow.value = item && "blocker" in item ? document.getElementById(item.id) : null;
  }, { immediate: true, flush: "post" });
});
const target = computed(() => {
  const item = waiting.value;
  if (!item) return flow.catchUp.agent?.id === stage ? undefined : flow.catchUp.agent?.id;
  if ((item.id === card && !earlierOpen) || (blockerRow.value && blockerVisible && blockerVisible.value)) return;
  return item.id;
});
const actor = computed(() => waiting.value ? "You" : flow.catchUp.agent ? "Agent" : undefined);
const action = computed(() => waiting.value?.title ?? (flow.catchUp.agent
  ? `working on ${stageWorkName(flow, flow.catchUp.agent)}` : "Nothing is waiting on you"));
</script>

<template>
  <dl class="catch-up" aria-label="Catch-up">
    <dt>Goal</dt><dd><strong v-if="stage">{{ flow.catchUp.goal }}</strong><h1 v-else>{{ flow.catchUp.goal }}</h1></dd>
    <template v-if="flow.catchUp.now"><dt>Now</dt><dd class="catch-up-now" v-html="inline(flow.catchUp.now)" /></template>
    <dt>Next</dt>
    <dd class="catch-up-next" :data-state="waiting ? 'waiting' : actor ? 'in-progress' : 'finished'">
      <span class="state-dot" aria-hidden="true" />
      <strong v-if="actor">{{ actor }}</strong>
      <ReaderLink v-if="target" :href="`#${target}`">{{ action }} <span aria-hidden="true">→</span></ReaderLink>
      <span v-else>{{ action }}</span>
    </dd>
    <template v-if="!stage && flow.path"><dt>Path</dt><dd><MattPath :flow="flow" /></dd></template>
  </dl>
</template>

<style scoped>
.catch-up h1 { font: inherit; font-weight: var(--font-weight-semibold); }
.catch-up { display: grid; grid-template-columns: 42px minmax(0, 1fr); row-gap: 2px; overflow-wrap: anywhere; }
.catch-up dt { font-size: var(--text-small); color: var(--color-subtext0); }
.catch-up strong { font-weight: var(--font-weight-semibold); }
.catch-up-now { color: var(--color-subtext1); }
.catch-up-next { display: flex; align-items: baseline; gap: var(--spacing-2); }
</style>
