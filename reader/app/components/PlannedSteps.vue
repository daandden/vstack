<script setup lang="ts">
import type { Overview } from "~/utils/overview";

defineProps<{ planned: NonNullable<Overview["stands"]["planned"]> }>();
</script>

<template>
  <span class="planned">then <template v-for="(stage, i) in planned.stages" :key="stage.id">{{ i ? ", " : "" }}<ReaderLink :href="`#${stage.id}`">{{ stage.label }}</ReaderLink></template>{{ planned.text }}</span>
</template>

<style scoped>
.planned, .planned a { color: var(--color-subtext0); }
</style>
