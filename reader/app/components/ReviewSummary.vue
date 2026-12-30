<script setup lang="ts">
import type { reviewFor } from "~/utils/review";

defineProps<{ review: ReturnType<typeof reviewFor> }>();
</script>

<template>
  <section v-for="group in review.groups" :key="group.id" class="findings" :aria-label="group.label ?? 'Suggestions'">
    <div v-if="group.label" class="group-label" :data-state="group.state"><span class="state-dot" aria-hidden="true" />{{ group.label }}</div>
    <ReviewFinding v-for="row in group.rows" :key="row.id" :row="row" />
    <ReviewRow v-if="group.more" :id="group.id" :label="group.more">
      <ReviewFinding v-for="row in group.rest" :key="row.id" :row="row" />
    </ReviewRow>
  </section>
  <div v-for="axis in review.axes" :key="axis.axis" class="axis" :data-state="axis.state">
    <span class="state-dot" aria-hidden="true" />{{ axis.name }} · {{ REVIEW_LABELS[axis.status] }}<template v-if="axis.reason"> · <span v-html="inline(axis.reason)" /></template>
  </div>
</template>

<style scoped>
.group-label { margin-block: var(--spacing-1) var(--spacing-2); font-size: var(--text-small); line-height: var(--leading-small); color: var(--color-subtext0); }
.state-dot { vertical-align: 2px; margin-inline-end: 7px; }
[data-state="unknown"] { --state: var(--color-subtext0); }
</style>
