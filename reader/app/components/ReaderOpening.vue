<script setup lang="ts">
import { Button } from "@ui-sdk/vue/button";
import { previousHeading } from "~/composables/reader";
import { openingPage, type ReadFailure } from "~/utils/page";

const { failure } = defineProps<{ failure?: ReadFailure }>();
const page = computed(() => openingPage(failure, failure && previousHeading()));
</script>

<template>
  <nav class="bar [grid-column:1/-1]!" aria-label="Flow navigation">
    <div class="breadcrumbs">
      <strong class="font-semibold">{{ page.title }}</strong>
      <span class="view-divider" aria-hidden="true">/</span>
      <span class="view-name">{{ page.view }}</span>
    </div>
    <div v-if="!failure" class="bar-actions">
      <Button disabled class="menu-trigger" aria-label="Stages"><span class="i-lucide-layers-2" aria-hidden="true" /></Button>
      <Button disabled class="menu-trigger" aria-label="Contents"><span class="i-lucide-list" aria-hidden="true" /></Button>
      <Button disabled class="menu-trigger" aria-label="Reader"><span class="i-lucide-sliders-horizontal" aria-hidden="true" /></Button>
    </div>
  </nav>
  <FlowCatchUp class="opening" :page="page" :failure="failure" />
</template>

<style scoped>
.breadcrumbs strong { overflow-wrap: anywhere; white-space: normal; }
.menu-trigger:disabled { cursor: default; }
.opening { padding-block-start: var(--spacing-3); gap: var(--spacing-2); }
</style>
