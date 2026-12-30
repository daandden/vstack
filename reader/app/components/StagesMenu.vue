<script setup lang="ts">
import { tab } from "~/composables/navigation";
import type { Flow } from "~/utils/flow";
import { stagesMenu } from "~/utils/menus";

const { flow } = defineProps<{ flow: Flow }>();
const menu = computed(() => stagesMenu(flow));
</script>

<template>
  <div class="stages-menu">
    <MenuGroups :groups="menu.groups" :current="tab" kind="page" />
    <p v-if="menu.planned" class="planned-line"><PlannedSteps :planned="menu.planned" /></p>
  </div>
</template>

<style scoped>
.stages-menu :deep(.menu-row) { grid-template-columns: 1ch 0 22ch minmax(0, 1fr); }
.planned-line { padding: 3px var(--spacing-2) 3px 23px; overflow-wrap: anywhere; }
@media (width <= 560px) {
  .stages-menu :deep(.menu-row) { grid-template-columns: 1ch auto minmax(0, 1fr); }
}
</style>
