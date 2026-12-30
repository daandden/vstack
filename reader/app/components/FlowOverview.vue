<script setup lang="ts">
import { tab } from "~/composables/navigation";
import { overviewFor } from "~/utils/overview";

const { dated } = defineProps<{ dated?: boolean }>();
const { flow } = useReaderState();
const view = computed(() => overviewFor(flow.value!));
</script>

<template>
  <section v-if="flow" id="overview" class="overview" data-tab="overview" :hidden="tab !== 'overview'" aria-label="Overview">
    <OverviewDelivery v-if="view.delivery" :delivery="view.delivery" :dated="dated" />
    <OverviewStands v-if="flow.stages.length || view.stands.map" :stands="view.stands" />
    <ChangedSinceVisit />
    <OverviewDecided v-if="view.decided.rows.length || view.decided.agent" :decided="view.decided" />
    <section v-if="view.later?.length" id="overview:later" class="reader-card" data-stop aria-label="Later, not a ticket yet">
      <div class="section-label">Later, not a ticket yet</div>
      <ul><li v-for="line in view.later" :key="line" v-html="inline(line)" /></ul>
    </section>
    <OverviewProgress />
  </section>
</template>

<style scoped>
.overview:not([hidden]) { display: grid; align-content: start; gap: var(--section-gap); min-block-size: 1lh; }
.overview :deep(.reader-card) { overflow-wrap: anywhere; text-wrap: wrap; }
.overview :deep(.reader-card > .section-label) { margin-block: var(--spacing-1) var(--spacing-2); }
.overview :deep(.reader-card > ul:not(.steps)) { display: grid; gap: var(--spacing-1); padding-inline-start: var(--indent); list-style: disc; }
.overview :deep(.reader-card > ul:not(.steps, :last-child)) { margin-block-end: 10px; }
.overview :deep(.reader-card > ul > li)::marker { color: var(--color-subtext0); }
.overview :deep(code) { padding-inline: var(--spacing-1); }
</style>
