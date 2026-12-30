<script setup lang="ts">
import type { ReaderPage } from "~/utils/flow";
import type { ReadFailure } from "~/utils/page";

const { page, update, failure } = defineProps<{ page: Pick<ReaderPage, "view" | "goal" | "status">; update?: string; failure?: ReadFailure }>();
</script>

<template>
  <header class="catch-up" aria-label="Catch-up">
    <p class="narrow-view">{{ page.view }}</p>
    <p v-if="page.goal" class="goal">Goal: {{ page.goal }}</p>
    <p :role="failure ? 'alert' : 'status'" :data-state="page.status.state">
      <span class="state-dot" aria-hidden="true" /><strong>{{ page.status.lead }}</strong><template v-if="page.status.detail">{{ " " }}<span>{{ page.status.detail }}</span></template>
      <template v-if="page.status.decisions">{{ " " }}{{ page.status.decisions }}, <ReaderLink href="#overview:agent-decisions-toggle">see them</ReaderLink>.</template>
      <template v-if="page.status.open">{{ " " }}<ReaderLink :href="`#${page.status.open.id}`">{{ page.status.open.label }}</ReaderLink></template>
      <template v-if="failure?.offline">{{ " " }}Its server on your Mac is not running. Ask the agent in this task’s omp pane for the link, or start the server yourself with <code>flow-page bound</code>, then reload.</template>
      <template v-if="update">{{ " " }}<span class="update">{{ update }}</span></template>
    </p>
  </header>
</template>

<style scoped>
.catch-up { display: grid; gap: var(--spacing-1); overflow-wrap: anywhere; text-wrap: wrap; }
.narrow-view, .goal, .update { color: var(--color-subtext0); }
.narrow-view { display: none; font-size: var(--text-small); line-height: var(--leading-small); }
.catch-up strong { font-weight: var(--font-weight-semibold); }
.catch-up [data-state="unknown"] { --state: var(--color-subtext0); }
.catch-up .state-dot { vertical-align: 2px; margin-inline-end: 1ch; }
@media (width <= 560px) {
  .narrow-view { display: block; }
}
</style>
