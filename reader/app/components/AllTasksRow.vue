<script setup lang="ts">
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/vue/collapsible";
import type { AllTasks, TaskRow } from "#flow/host-api.ts";
import { catchUpNext } from "#flow/reader-attention.ts";
import { inlineEndLabel, inlineLinkLabel } from "~/utils/format";

const { row, group, asOf, open } = defineProps<{ row: TaskRow; group: keyof AllTasks["groups"]; asOf: number; open: boolean }>();
const oldest = computed(() => row.waiting.oldest);
const emit = defineEmits<{ "open-change": [open: boolean] }>();
const oldestLink = computed(() => oldest.value && `${row.url}#${oldest.value.id}`);
const next = computed(() => catchUpNext(oldest.value?.title, row.agent?.name));
const target = computed(() => !oldest.value && row.agent ? `${row.url}#${row.agent.id}` : undefined);
const stageInfo = (id: string) => row.pathStages[id];
const state = computed(() => group === "needsYou" ? oldest.value?.kind === "blocker" ? "blocked" : "waiting"
  : group === "working" ? "in-progress" : group === "quiet" && (row.reached || !row.closed) ? "finished" : "unknown");

const age = (time: number, compact = false) => {
  if (!Number.isFinite(time)) return;
  const minutes = Math.max(0, Math.floor((asOf - time) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  if (compact) return `${Math.floor(minutes / 1440)} d`;
  return minutes < 2880 ? "yesterday" : `${Math.floor(minutes / 1440)} days ago`;
};
const activityAge = computed(() => age(row.activity.since, true));
const stalledAge = computed(() => `${row.activity.exact ? "" : "at least "}${activityAge.value}`);
const status = computed(() => {
  if (oldest.value) {
    const waiting = age(Date.parse(oldest.value.time ?? ""));
    return `${state.value}${waiting ? ` ${waiting}` : ""}${row.waiting.count > 1 ? ` · ${row.waiting.count} open` : ""}${oldest.value.hint ? ` · ${oldest.value.hint}` : ""}`;
  }
  if (group === "stalled") return `no activity for ${stalledAge.value}`;
  if (group === "working") return "active now";
  const time = row.reached?.time ?? row.closed;
  const stateName = row.reached ? inlineEndLabel(row.reached.value) : row.closed ? "closed" : "finished";
  const since = time ? age(Date.parse(time)) : undefined;
  return since ? `${stateName} ${since}` : stateName;
});
const line = computed(() => row.now ?? (row.agent ? `Working on ${row.agent.name}.` : undefined));
</script>

<template>
  <Collapsible class="task-row" :open="open" @open-change="emit('open-change', $event)">
    <CollapsibleTrigger :id="`task-${row.id}`" class="task-toggle" :aria-label="row.title" :aria-description="status">
      <span class="task-chevron i-lucide-chevron-right" aria-hidden="true" />
      <span class="task-name" dir="auto">{{ row.title }}</span>
      <span class="task-state" :data-state="state"><span class="state-dot" aria-hidden="true" />{{ status }}</span>
    </CollapsibleTrigger>
    <div v-if="group !== 'quiet'" class="task-line">
      <ReaderLink v-if="oldest && oldestLink" :href="oldestLink" :aria-label="oldest.title">{{ oldest.title }} <span aria-hidden="true">→</span></ReaderLink>
      <span v-else-if="line" v-html="inlineLinkLabel(line)" />
    </div>
    <CollapsiblePanel class="task-detail">
      <CatchUpLines :goal="row.title" :now="row.now" :closed="row.closed" :actor="next.actor" :action="next.action" :target="target" embedded>
        <template v-if="row.path" #path><MattPath :path="row.path" :stage-info="stageInfo" :base="row.url" /></template>
      </CatchUpLines>
      <dl v-if="group === 'stalled' && row.agent" class="stalled-details">
        <dt>Last activity</dt><dd v-if="row.activity.exact"><time :datetime="new Date(row.activity.since).toISOString()">{{ activityAge }} ago</time></dd>
        <dd v-else>{{ stalledAge }} ago. The exact time is unknown.</dd>
        <dt>Not waiting</dt><dd>It asked nothing and reported no blocker.</dd>
        <dt>To restart</dt><dd>From this project in an omp session, run <code>bun "$(realpath skill://flow-page/scripts/flow-page.ts)" bind --flow {{ row.id }} --stage {{ row.agent.id }}</code>, then tell the agent to continue.</dd>
      </dl>
      <ReaderLink :href="row.url" class="open-task">Open the task <span aria-hidden="true">→</span></ReaderLink>
    </CollapsiblePanel>
  </Collapsible>
</template>

<style>
.task-toggle { display: flex; align-items: center; inline-size: 100%; min-block-size: var(--spacing-control); gap: var(--spacing-1); text-align: start; border-radius: var(--radius-sm); cursor: pointer; touch-action: manipulation; }
.task-toggle:active { background: var(--color-surface0); }
@media (hover: hover) and (pointer: fine) { .task-toggle:not([data-open]):hover .task-name { text-decoration: underline; text-underline-offset: 2px; } }
.task-toggle[data-open] > .task-chevron { rotate: 90deg; }
.task-toggle[data-open] > .task-name { font-weight: var(--font-weight-semibold); }
.task-chevron { flex: none; inline-size: 10px; block-size: 10px; color: var(--color-overlay0); }
</style>

<style scoped>
.task-row { overflow-wrap: anywhere; }
.task-name { flex: 1; }
.task-state { display: inline-flex; align-items: center; justify-content: end; gap: 6px; color: var(--color-subtext1); text-align: end; font-size: var(--text-small); line-height: var(--leading-small); }
.task-line { min-block-size: 24px; padding-inline-start: var(--indent); color: var(--color-subtext1); }
.task-line a { color: var(--color-text); }
.task-detail { display: grid; gap: var(--spacing-1); padding-inline-start: var(--indent); padding-block: var(--spacing-1) var(--spacing-2); }
.task-detail .open-task { color: var(--color-subtext1); font-size: var(--text-small); line-height: var(--leading-small); justify-self: start; }
@media (hover: hover) and (pointer: fine) {
  .task-line a:hover, .task-detail .open-task:hover { text-decoration: underline; }
}
.stalled-details { display: grid; grid-template-columns: min(7rem, 32%) minmax(0, 1fr); row-gap: var(--spacing-1); }
.stalled-details dt { font-size: var(--text-small); color: var(--color-subtext0); }
.stalled-details time { color: inherit; font: inherit; }
</style>
