<script setup lang="ts">
import { Button } from '@ui-sdk/vue/button';
import { tab } from '~/composables/navigation';
import { stageWorkName, type Flow, type StageView } from '~/utils/flow';
const { flow } = defineProps<{ flow: Flow }>();
const expanded = shallowReactive(new Set<string>());
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const stageLabel = (stage: StageView) => stage.ticket ? stage.label.replace(` #${stage.ticket.replace(/^#/, '')}`, '') : stage.label;
function finishedHint(st: StageView) {
  const parent = st.parent && flow.stage.get(st.parent);
  if (parent && parent.skill === st.skill && parent.ticket === st.ticket) return `continues ${stageLabel(parent)}`;
  const { results, decisions, terms } = flow.decided.stageCounts.get(st.id)!;
  return results ? count(results, 'result') : decisions ? count(decisions, 'decision') : terms ? count(terms, 'term') : undefined;
}
const groups = computed(() => {
  const g = flow.stageGroups;
  const section = (label: string, stages: StageView[], hint: (s: StageView) => string | undefined, state?: string | ((s: StageView) => string), compact = false) => ({ label, rows: stages.map(s => ({ id: s.id, label: s.state === 'finished' ? stageLabel(s) : s.label, hint: hint(s), state: typeof state === 'function' ? state(s) : state })), compact });
  const waiting = (s: StageView) => flow.waiting.byStage.get(s.id)!;
  return [
    { label: 'This task', compact: false, rows: [{ id: 'overview', label: 'Overview', hint: '', state: '' }, { id: 'topics', label: 'Topics', hint: count(flow.topics.length, 'note'), state: '' }] },
    section('Needs you', g.waiting.map(x => x.stage), s => waiting(s).stop ? 'stopped' : `${waiting(s).count} open`, s => waiting(s).stop ? 'failed' : 'waiting'),
    flow.closed ? section('Not finished', g.working, () => 'stopped', 'unknown') : section('Agent working', g.working, () => 'active now', 'in-progress'),
    section('Not started', g.pending, () => undefined),
    ...[...g.finished].map(([ticket, stages]) => {
      const work = stageWorkName(flow, stages[0]!);
      const label = ticket ? `Finished · #${ticket}${work !== stages[0]!.label ? ` ${work}` : ''}` : g.finished.size === 1 ? 'Finished' : 'Finished · no ticket';
      return section(label, stages, finishedHint, undefined, stages.length > 6 && !expanded.has(label));
    }),
  ].filter(g => g.rows.length);
});
</script>

<template>
  <section v-for="group in groups" :key="group.label" :aria-label="group.label" :class="{ 'finished-group': group.label.startsWith('Finished'), 'pending-group': group.label === 'Not started' }">
    <h2 class="menu-heading">{{ group.label }}</h2>
    <ReaderLink v-for="row in group.compact ? group.rows.slice(0, 2) : group.rows" :key="row.id" :href="`#${row.id}`" class="menu-row" :aria-current="tab === row.id ? 'page' : undefined"><span class="menu-label">{{ row.label }}</span><small v-if="row.hint" class="menu-hint" :data-state="row.state"><span v-if="row.state" class="state-dot" />{{ row.hint }}</small></ReaderLink>
    <Button v-if="group.compact" class="menu-row" @click="expanded.add(group.label)">{{ group.rows.length - 2 }} more</Button>
  </section>
  <p v-if="!flow.stages.length" class="quiet px-2">No Stages yet.</p>
</template>
