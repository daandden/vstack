<script setup lang="ts">
import { stageWorkName, type Flow } from "~/utils/flow";
import { useElementVisibility } from "@vueuse/core";
import { useReaderState } from "~/composables/reader";
import { catchUpNext } from "#flow/reader-attention.ts";

const { flow, stage, card, earlierOpen, empty } = defineProps<{
  flow: Flow; stage?: string; card?: string; earlierOpen?: boolean; empty?: boolean;
}>();
const { connection } = useReaderState();
const offline = computed(() => connection.value === "reconnecting");
const closed = computed(() => {
  const last = flow.lifecycle.at(-1);
  return last?.event === "closed" ? last : undefined;
});
const starting = computed(() => !!stage && empty && flow.stage.get(stage)?.state === "in-progress");
const waiting = computed(() => {
  return (stage && card ? flow.waiting.byStage.get(stage)?.items.find(({ id }) => id === card) : undefined)
    ?? flow.waiting.oldest;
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
  if (!item) return starting.value || flow.catchUp.agent?.id === stage ? undefined : flow.catchUp.agent?.id;
  if ((item.id === card && !earlierOpen) || (blockerRow.value && blockerVisible && blockerVisible.value)) return;
  return item.id;
});
const next = computed(() => catchUpNext(waiting.value?.title, flow.catchUp.agent && stageWorkName(flow, flow.catchUp.agent), starting.value));
const stageInfo = (id: string) => {
  const label = flow.stage.get(id)?.label;
  return label && { label, waiting: flow.waiting.byStage.has(id) } || undefined;
};
const lastSeen = computed(() => {
  const item = waiting.value;
  if (item && "q" in item) return `Q${item.q.q} was waiting for you`;
  if (item) return `You: ${item.title}`;
  const { actor, action } = next.value;
  return actor ? `${actor} ${action}` : action;
});
</script>

<template>
  <CatchUpLines :goal="flow.catchUp.goal" :now="flow.catchUp.now" :closed="closed?.time" :starting="starting"
    :actor="next.actor" :action="next.action" :target="target && `#${target}`" :last-seen="offline ? lastSeen : undefined" :heading="!stage">
    <template v-if="!stage && flow.path" #path><MattPath :path="flow.path" :stage-info="stageInfo" /></template>
  </CatchUpLines>
</template>
