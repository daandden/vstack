<script setup lang="ts">
import type { View } from "#flow/model.ts";
const { path, stageInfo, base = "" } = defineProps<{
  path: NonNullable<View["path"]>;
  stageInfo: (id: string) => { label: string; waiting: boolean } | undefined;
  base?: string;
}>();
</script>

<template>
  <nav aria-label="Matt flow path" class="flex min-h-5 flex-wrap items-center gap-x-[9px] text-small leading-4">
    <MattPathStep :step="path.grill" :stage-info="stageInfo" :base="base" />
    <MattPathStep :step="path.spec" :stage-info="stageInfo" :base="base" />
    <span v-for="branch in path.branches" :key="branch.id" class="contents" :aria-label="branch.id">
      <span v-if="path.branches.length > 1" class="quiet">{{ branch.id }}:</span>
      <MattPathStep v-for="(step, index) in branch.steps" :key="step.id" :step="step" :stage-info="stageInfo" :base="base" :class="{ 'branch-connector': index === 0 && path.branches.length === 1 }" />
    </span>
  </nav>
</template>
