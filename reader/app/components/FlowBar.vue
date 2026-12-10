<script setup lang="ts">
import { Button } from "@ui-sdk/vue/button";
import { goTo, singleKeys, stageCards, tab } from "~/composables/navigation";
import { useReaderState } from "~/composables/reader";
import { useTaskFeed } from "~/composables/task-feed";
import { stageWorkName } from "~/utils/flow";

const { flow, connection, updateFailure } = useReaderState();
onMounted(() => {
  try { singleKeys.value = localStorage.getItem("flow-reader:single-keys") !== "false"; } catch {}
});
const f = computed(() => flow.value!);
const { data: other } = useTaskFeed<{ waitingCount: number }>(() => {
  if (f.value.waiting.count || !f.value.allTasksUrl) return;
  return `${f.value.allTasksUrl}content?except=${encodeURIComponent(f.value.flow.id)}`;
});
const otherLabel = computed(() => other.value?.waitingCount ? `${other.value.waitingCount} waiting in other tasks` : undefined);
const view = computed(() => {
  const stage = f.value.stage.get(tab.value);
  return stage ? stageWorkName(f.value, stage) : tab.value === "topics" ? "Topics" : "Overview";
});
const recentAnswer = shallowRef<string>();
const pill = computed(() => {
  const id = stageCards.get(tab.value) ?? f.value.stageEntries.get(tab.value)?.openEntry?.id;
  const rank = id ? f.value.waiting.rank.get(id) ?? (id === recentAnswer.value ? 0 : undefined) : undefined;
  return `Needs you · ${rank === undefined ? f.value.waiting.count : `${rank + 1} of ${f.value.waiting.count}`}`;
});
const cardId = (view: NonNullable<typeof flow.value>) => stageCards.get(tab.value) ?? view.stageEntries.get(tab.value)?.openEntry?.id;
watch(flow, (updated, previous, onCleanup) => {
  if (!previous || !updated) return;
  const id = cardId(previous);
  if (!id || !previous.question.get(id)?.open || updated.question.get(id)?.answer.response?.status !== "answered") return;
  recentAnswer.value = id;
  const timer = setTimeout(() => { recentAnswer.value = undefined; }, 8000);
  onCleanup(() => { clearTimeout(timer); recentAnswer.value = undefined; });
});
const barStatus = computed(() => connection.value === "reconnecting" ? "host stopped answering"
  : updateFailure.value ? "reader update waiting"
    : recentAnswer.value && recentAnswer.value === cardId(f.value) ? "your answer just arrived" : undefined);
function oldest() {
  const id = f.value.waiting.oldest?.id;
  if (!id) return;
  history.pushState(null, "", `#${id}`);
  void goTo(id, true);
}
</script>

<template>
  <nav class="bar sticky inset-bs-0 z-1 [grid-column:1/-1]!" aria-label="Flow navigation">
    <div class="breadcrumbs">
      <ReaderLink :href="f.allTasksUrl" class="tasks-crumb" aria-label="All tasks">
        <span class="tasks-crumb-name">All tasks</span><span class="tasks-crumb-back i-lucide-chevron-left" aria-hidden="true" />
      </ReaderLink>
      <span class="breadcrumb-divider tasks-divider" aria-hidden="true">/</span>
      <ReaderLink href="#overview" :title="f.flow.title" dir="auto">{{ f.flow.title }}</ReaderLink>
      <span class="breadcrumb-divider view-divider" aria-hidden="true">/</span>
      <span class="view-name" :title="view" dir="auto">{{ view }}</span>
    </div>
    <div class="bar-actions">
      <Button v-if="f.waiting.count" data-state="waiting" data-reader-button="normal" class="needs-you" :aria-label="pill" @click="oldest">
        <span class="state-dot" aria-hidden="true" /><span class="pill-long">{{ pill }}</span><span class="pill-count" aria-hidden="true">{{ f.waiting.count }}</span>
      </Button>
      <ReaderLink v-else-if="otherLabel" :href="f.allTasksUrl" data-state="waiting" data-reader-button="normal" class="needs-you" :aria-label="otherLabel">
        <span class="state-dot" aria-hidden="true" /><span class="pill-long">{{ otherLabel }}</span><span class="pill-count" aria-hidden="true">{{ other?.waitingCount }}</span>
      </ReaderLink>
      <BarMenu name="Stages" icon="i-lucide-layers" hotkey="m"><StagesMenu :flow="f" /></BarMenu>
      <BarMenu name="Contents" icon="i-lucide-list" hotkey="g"><ContentsMenu :flow="f" /></BarMenu>
      <BarMenu name="Reader" icon="i-lucide-sliders-horizontal"><ReaderSettings :flow="f" /></BarMenu>
      <span v-if="barStatus" class="bar-status quiet" role="status">{{ barStatus }}</span>
    </div>
  </nav>
</template>

<style>
.bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-2);
  block-size: var(--bar);
  padding-inline: var(--spacing-gutter) 12px;
  background: var(--color-base);
  border-block-end: 1px solid var(--color-surface0);
  white-space: nowrap;
}
.breadcrumbs, .bar-actions { display: flex; align-items: center; }
.breadcrumbs { gap: var(--spacing-2); min-inline-size: 36px; }
.breadcrumbs a, .view-name { overflow: hidden; text-overflow: ellipsis; }
.breadcrumbs a { min-inline-size: 24px; font-weight: var(--font-weight-semibold); color: var(--color-text); }
.breadcrumbs .tasks-crumb { flex: none; min-inline-size: 0; font-weight: inherit; color: var(--color-subtext1); }
.tasks-crumb-back, .pill-count { display: none; }
.breadcrumb-divider { color: var(--color-overlay0); font-size: var(--text-small); }
.view-name { color: var(--color-subtext1); }
.bar-actions { flex: none; max-inline-size: calc(100% - 36px - var(--spacing-2)); gap: var(--spacing-1); }
.bar-status { color: var(--color-subtext0); }
.needs-you > .pill-long { overflow: hidden; text-overflow: ellipsis; }
.bar-actions > .needs-you {
  min-block-size: 22px;
  margin-inline-end: var(--spacing-2);
  padding-inline: var(--spacing-2);
  gap: 6px;
  font-size: var(--text-small);
  line-height: var(--leading-small);
  border: 0;
  border-radius: 11px;
  background: var(--color-surface0);
}
@media (hover: hover) and (pointer: fine) {
  .bar-actions > .needs-you:hover { background: var(--color-surface1); }
}
@media (width < 520px) {
  .bar { padding-inline: var(--spacing-3); }
  .bar .tasks-crumb { position: relative; display: grid; place-items: center; inline-size: 12px; min-block-size: 24px; overflow: visible; }
  .bar .tasks-crumb::after { content: ""; position: absolute; inset-block: 0; inset-inline: -6px; }
  .bar .breadcrumbs a:not(.tasks-crumb) { max-inline-size: 16ch; }
  .bar .needs-you { margin-inline-end: 1px; }
  .tasks-crumb-back { display: block; }
  .tasks-crumb-name, .tasks-divider, .view-divider, .view-name, .bar .pill-long, .bar-status { display: none; }
  .bar .pill-count { display: inline; }
}
</style>
