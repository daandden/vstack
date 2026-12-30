<script setup lang="ts">
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/vue/collapsible";
import { decisionNumber } from "~/utils/answerHistory";
import type { Flow } from "~/utils/flow";
const { flow } = defineProps<{ flow: Flow }>();
const d = computed(() => flow.decided);
const questions = (n: number) => `${n} ${n === 1 ? 'question' : 'questions'}`;
</script>

<template>
  <section id="overview:decided" data-stop aria-labelledby="decided-label">
    <h2 id="decided-label" class="overview-label">Decided · {{ questions(d.count) }}, {{ d.standing.count }} agent {{ d.standing.count === 1 ? 'decision' : 'decisions' }}</h2>
    <template v-for="({ stage, questions: group }, index) in d.groups" :key="stage.id">
      <Collapsible v-if="d.groups.length > 1" :default-open="index === 0">
        <CollapsibleTrigger class="group-trigger"><span class="i-lucide-chevron-right" aria-hidden="true" />{{ stage.label }} · {{ questions(group.length) }}</CollapsibleTrigger>
        <CollapsiblePanel class="ps-[var(--indent)] pbe-2"><DecidedRows :questions="group" /></CollapsiblePanel>
      </Collapsible>
      <template v-else-if="group.length > 4">
        <DecidedRows :questions="group.slice(0, 1)" />
        <ReaderFold :id="`decided-more-${stage.id}`" :label="`${group.length - 1} more questions`"><DecidedRows :questions="group.slice(1)" /></ReaderFold>
      </template>
      <DecidedRows v-else :questions="group" />
    </template>
    <ReaderFold v-if="d.assumed.length" id="overview:agent-decisions" reveal-on-link :label="`${d.assumed.length} ${d.assumed.length === 1 ? 'decision' : 'decisions'} the agent made for you`" count="Decision history" state="agent-decided">
      <p v-for="{ stage, pick } in d.assumed" :key="pick.id" class="flex min-h-[var(--spacing-control)] items-baseline justify-between gap-2 text-flow-toned">
        <ReaderLink class="assumed-link" :href="`#${pick.id}`">{{ decisionNumber(pick.id) }} {{ pick.decision }}</ReaderLink>
        <small v-if="pick.reopened_by" class="inline-flex items-baseline gap-1.5 text-small leading-small" data-state="unknown"><span class="state-dot" aria-hidden="true" />reopened in Q{{ flow.question.get(pick.reopened_by)?.q }}</small>
        <small v-else class="text-small leading-small text-flow-subtext">{{ stage.label }}</small>
      </p>
    </ReaderFold>
  </section>
</template>

<style scoped>
.group-trigger { display: flex; align-items: center; gap: var(--spacing-1); inline-size: 100%; min-block-size: var(--spacing-control); color: var(--color-subtext1); }
.group-trigger span { inline-size: 10px; block-size: 10px; }
.group-trigger[data-open] span { rotate: 90deg; }
.group-trigger[data-open] { color: var(--color-text); font-weight: var(--font-weight-semibold); }
[id="overview:agent-decisions"] { --state: var(--color-mauve); }
.assumed-link { color: inherit; }
</style>
