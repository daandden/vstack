<script setup lang="ts">
import { readerFolds } from "~/composables/navigation";
import type { Overview } from "~/utils/overview";

defineProps<{ stands: Overview["stands"] }>();
</script>

<template>
  <section id="overview:stands" class="reader-card tickets" data-stop :aria-label="stands.heading">
    <div class="section-label">{{ stands.heading }}</div>
    <ul v-if="stands.steps.length || stands.planned && !stands.current" class="steps">
      <li v-for="step in stands.steps" :key="step.id" :data-state="step.state"><StandingStep :step="step" /></li>
      <li v-if="stands.planned && !stands.current"><PlannedSteps :planned="stands.planned" /></li>
    </ul>
    <p v-if="stands.current" :data-state="stands.current.state">
      <StandingStep :step="stands.current" /> {{ stands.current.note }} <PlannedSteps v-if="stands.planned" :planned="stands.planned" />
    </p>
    <TicketProgress v-if="stands.map" :map="stands.map" />
    <ReviewRow v-if="stands.more" id="overview:more-tickets" :label="stands.more.label">
      <div v-if="readerFolds.has('overview:more-tickets-row')"><TicketProgress :map="{ ...stands.map!, fits: false, nodes: stands.more.nodes }" /></div>
    </ReviewRow>
  </section>
</template>

<style scoped>
.steps { display: flex; flex-wrap: wrap; gap: var(--spacing-1) var(--spacing-4); }
.steps:not(:last-child), .tickets > p:not(:last-child) { margin-block-end: 10px; }
</style>
