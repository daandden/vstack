<script setup lang="ts">
import type { View } from "#flow/model.ts";
const { step, stageInfo, base } = defineProps<{
  step: NonNullable<View["path"]>["grill"];
  stageInfo: (id: string) => { label: string; waiting: boolean } | undefined;
  base: string;
}>();
const names: Record<string, string> = { grill: "grill", "to-spec": "spec", "to-tickets": "tickets", "implement-spec": "implement", implement: "implement" };
const states = { finished: "Finished", "in-progress": "In progress", "to-come": "To come", "not-run": "Not run", "not-started": "Not started" };
</script>

<template>
  <span class="path-step" :data-path-step="step.id" :data-state="step.state" :aria-current="step.state === 'in-progress' ? 'step' : undefined" :title="`${step.skills.join(' or ')} · ${states[step.state]}`">
    <template v-if="step.stages.length">
      <ReaderLink v-for="stage in step.stages" :key="stage.id" :href="`${base}#${stage.id}`" :aria-label="stageInfo(stage.id)?.label" :aria-description="states[stage.state]" :data-state="stage.state">
        <span :class="stage.state === 'finished' ? 'step-done i-lucide-check' : 'state-dot'" :data-state="stageInfo(stage.id)?.waiting ? 'waiting' : stage.state" aria-hidden="true" />{{ step.stages.length === 1 ? names[step.id] : stageInfo(stage.id)?.label }}
      </ReaderLink>
    </template>
    <template v-else><span class="state-dot" aria-hidden="true" />{{ names[step.id] }}<span class="sr-only">{{ states[step.state] }}</span></template>
  </span>
</template>

<style scoped>
.path-step, .path-step a { display: inline-flex; align-items: center; gap: 6px; color: var(--color-subtext0); }
.path-step a { color: var(--color-subtext1); }
.path-step > .state-dot { --state: var(--color-surface1); }
.step-done { color: var(--color-green); inline-size: 12px; block-size: 12px; }
.path-step + .path-step::before, .path-step.branch-connector::before { content: ""; inline-size: 12px; border-block-start: 1px solid var(--color-surface1); margin-inline-end: 2px; }
</style>
