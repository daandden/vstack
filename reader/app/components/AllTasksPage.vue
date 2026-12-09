<script setup lang="ts">
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/vue/collapsible";
import type { AllTasks } from "#flow/host-api.ts";
import { useTaskFeed } from "~/composables/task-feed";
import { finishReaderRestore, onReaderReload, readReloadState, savedState } from "~/composables/reload";

const { initial } = defineProps<{ initial: AllTasks }>();
const { data, unreachable, updateWaiting } = useTaskFeed(() => new URL("content", location.href).href, initial);
const openRows = shallowReactive(new Set<string>());
const moreRow = "tasks-more";
function setOpen(id: string, open: boolean) {
  if (open) openRows.add(id);
  else openRows.delete(id);
}
onReaderReload("tasks", () => ({ rows: [...openRows], scroll: scrollY, focus: document.activeElement?.id }));
onMounted(async () => {
  const place = savedState(readReloadState("tasks"), { rows: "list", scroll: "number" }, { focus: "string" });
  if (!place) return;
  for (const id of place.rows) if (typeof id === "string") openRows.add(id);
  await nextTick();
  if (place.focus) document.getElementById(place.focus)?.focus({ preventScroll: true });
  scrollTo({ top: place.scroll, behavior: "instant" });
  try { finishReaderRestore(); } catch {}
});
const summary = computed(() => data.value!);
const inspecting = computed(() => {
  const { needsYou, working, stalled } = summary.value.groups;
  return [needsYou, working, stalled].some(group => group.some(row => openRows.has(row.id)));
});
const quietPreview = computed(() => inspecting.value ? 1 : 3);
const groups = computed(() => {
  const { groups, waitingCount } = summary.value;
  return [
    { key: "needsYou", rows: groups.needsYou, label: `Needs you · ${waitingCount} in ${groups.needsYou.length} ${groups.needsYou.length === 1 ? "task" : "tasks"} · oldest first` },
    { key: "working", rows: groups.working, label: `Agents working · ${groups.working.length}` },
    { key: "stalled", rows: groups.stalled, label: `Stalled · ${groups.stalled.length}` },
    { key: "quiet", rows: groups.quiet, label: `Quiet · ${groups.quiet.length}` },
  ] as const;
});
const more = computed(() => summary.value.groups.quiet.slice(quietPreview.value));
</script>

<template>
  <header class="bar sticky inset-bs-0 z-1 [grid-column:1/-1]!">
    <h1 class="tasks-title">All tasks</h1>
    <div class="bar-actions">
      <ReaderLink v-if="summary.waitingCount" href="#needsYou-tasks" data-state="waiting" data-reader-button="normal" class="needs-you">
        <span class="state-dot" aria-hidden="true" /><span>Needs you · {{ summary.waitingCount }}</span>
      </ReaderLink>
      <BarMenu name="Reader" icon="i-lucide-sliders-horizontal"><ReaderSettings /></BarMenu>
    </div>
  </header>
  <main class="tasks" aria-label="Project tasks">
    <p v-if="unreachable" class="quiet" role="status">The Local Flow host stopped answering. Showing the last task list.</p>
    <p v-if="updateWaiting" class="quiet" role="status">A reader update is waiting until this page can save where you were.</p>
    <p v-if="!summary.waitingCount && !summary.groups.working.length && !summary.groups.stalled.length" class="quiet">Nothing is waiting on you. No agents are working.</p>
    <template v-for="group in groups" :key="group.key">
      <section v-if="group.rows.length" :aria-labelledby="`${group.key}-tasks`" class="tasks-group">
        <h2 :id="`${group.key}-tasks`" class="tasks-heading" tabindex="-1">{{ group.label }}</h2>
        <div class="tasks-list">
          <AllTasksRow v-for="row in group.key === 'quiet' ? group.rows.slice(0, quietPreview) : group.rows" :key="row.id" :row="row" :group="group.key" :as-of="summary.asOf" :open="openRows.has(row.id)" @open-change="setOpen(row.id, $event)" />
          <Collapsible v-if="group.key === 'quiet' && more.length" :open="openRows.has(moreRow)" @open-change="setOpen(moreRow, $event)">
            <CollapsibleTrigger :id="moreRow" class="task-toggle tasks-more">
              <span class="task-chevron i-lucide-chevron-right" aria-hidden="true" />{{ more.length }} more
            </CollapsibleTrigger>
            <CollapsiblePanel>
              <AllTasksRow v-for="row in more" :key="row.id" :row="row" group="quiet" :as-of="summary.asOf" :open="openRows.has(row.id)" @open-change="setOpen(row.id, $event)" />
            </CollapsiblePanel>
          </Collapsible>
        </div>
      </section>
    </template>
  </main>
</template>

<style scoped>
.tasks { padding-block-start: var(--spacing-3); }
.tasks-title { font: inherit; font-weight: var(--font-weight-semibold); }
.tasks-group + .tasks-group, .tasks > p + .tasks-group { margin-block-start: var(--spacing-3); }
.tasks-heading { font: var(--text-small)/var(--leading-small) var(--font-sans); color: var(--color-subtext1); }
.tasks-list { margin-block-start: var(--spacing-1); }
.tasks-more { color: var(--color-subtext1); }
</style>
