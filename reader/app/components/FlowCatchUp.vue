<script setup lang="ts">
import { stageWorkName, type Flow } from "~/utils/flow";
import { useElementVisibility } from "@vueuse/core";
import { useReaderState } from "~/composables/reader";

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
const actor = computed(() => waiting.value ? "You" : flow.catchUp.agent ? "Agent" : undefined);
const action = computed(() => waiting.value?.title ?? (starting.value ? "is starting this Stage" : flow.catchUp.agent
  ? `working on ${stageWorkName(flow, flow.catchUp.agent)}` : "Nothing is waiting on you"));
const lastSeen = computed(() => {
  const item = waiting.value;
  if (item && "q" in item) return `Q${item.q.q} was waiting for you`;
  if (item) return `You: ${item.title}`;
  return actor.value ? `${actor.value} ${action.value}` : action.value;
});
</script>

<template>
  <dl class="catch-up" aria-label="Catch-up">
    <dt>Goal</dt><dd><strong v-if="stage">{{ flow.catchUp.goal }}</strong><h1 v-else>{{ flow.catchUp.goal }}</h1></dd>
    <template v-if="closed">
      <dt>Now</dt><dd class="catch-up-now">Closed on <time :datetime="closed.time">{{ formatTime(closed.time) }}</time>.</dd>
    </template>
    <template v-else-if="starting">
      <dt>Now</dt><dd class="catch-up-now">This Stage has just started. Nothing is recorded yet.</dd>
    </template>
    <template v-else-if="flow.catchUp.now"><dt>Now</dt><dd class="catch-up-now" v-html="inline(flow.catchUp.now)" /></template>
    <dt>Next</dt>
    <dd class="catch-up-next" :data-state="offline ? 'unknown' : waiting ? 'waiting' : actor ? 'in-progress' : 'finished'">
      <span class="state-dot" aria-hidden="true" />
      <span v-if="offline">Last seen: {{ lastSeen }}</span>
      <template v-else>
        <strong v-if="actor">{{ actor }}</strong>
        <ReaderLink v-if="target" :href="`#${target}`">{{ action }} <span aria-hidden="true">→</span></ReaderLink>
        <span v-else>{{ action }}</span>
      </template>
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
.catch-up-now time { color: inherit; font: inherit; }
.catch-up-next[data-state="unknown"] { color: var(--color-subtext0); }
.catch-up-next { display: flex; align-items: baseline; gap: var(--spacing-2); }
</style>
