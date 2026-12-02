<script setup lang="ts">
import type { Flow } from "~/utils/flow";
const { flow } = defineProps<{ flow: Flow }>();
</script>

<template>
  <nav v-if="flow.path" aria-label="Matt flow path" class="flex min-h-5 flex-wrap items-center gap-x-2 text-small leading-4">
    <MattPathStep :step="flow.path.grill" :flow="flow" />
    <MattPathStep :step="flow.path.spec" :flow="flow" />
    <span v-for="branch in flow.path.branches" :key="branch.id" class="contents" :aria-label="branch.id">
      <span v-if="flow.path.branches.length > 1" class="quiet">{{ branch.id }}:</span>
      <MattPathStep v-for="step in branch.steps" :key="step.id" :step="step" :flow="flow" />
    </span>
  </nav>
</template>
