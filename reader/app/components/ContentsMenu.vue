<script setup lang="ts">
import { current, openMenu, stageCards, tab } from '~/composables/navigation';
import type { Flow, ContentsRow } from '~/utils/flow';
import { overviewFor } from '~/utils/overview';
const { flow } = defineProps<{ flow: Flow }>();
const visit = useState<number>('overview-visit-count', () => 0);
const overview = computed(() => overviewFor(flow));
const entries = computed((): ContentsRow[] => {
  if (tab.value === 'topics') return [
    ...flow.topicNotes.map(({ topic, anchor }) => ({ id: anchor, label: topic.title })),
    ...flow.topicHistory,
  ];
  if (tab.value !== 'overview') {
    const background = flow.stage.get(tab.value)?.background?.id;
    return flow.stageEntries.get(tab.value)?.contents.map(entry => entry.id === background ? { ...entry, label: 'Background' } : entry) ?? [];
  }
  return [
    { id: 'overview:stands', label: overview.value.stands.heading },
    ...(visit.value ? [{ id: 'overview:visit-row', label: 'New since you last looked', hint: String(visit.value) }] : []),
    ...(overview.value.decided.rows.length || overview.value.decided.agent ? [{ id: 'overview:decided', label: overview.value.decided.heading }] : []),
    ...(overview.value.later?.length ? [{ id: 'overview:later', label: 'Later, not a ticket yet' }] : []),
    { id: 'overview:progress-row', label: 'Progress' },
  ];
});
const at = computed(() => {
  if (openMenu.value !== 'Contents' || !import.meta.client) return;
  const id = current.value;
  if (id && entries.value.some(e => e.id === id)) return id;
  const target = id && document.getElementById(id);
  return (target && entries.value.find(e => document.getElementById(e.id)?.contains(target))?.id)
    || stageCards.get(tab.value) || flow.stageEntries.get(tab.value)?.openEntry?.id || entries.value[0]?.id;
});
</script>

<template>
  <h2 class="menu-heading">{{ flow.stage.has(tab) ? 'In this Stage' : 'On this page' }}</h2>
  <ReaderLink v-for="entry in entries" :key="entry.id" class="menu-row" :href="`#${entry.id}`" :aria-current="entry.id === at ? 'location' : undefined">
    <span v-if="entry.number !== undefined" class="menu-number">Q{{ entry.number }}</span><span class="menu-label" v-html="inlineLinkLabel(entry.label)" />
    <small v-if="entry.waiting" class="menu-hint" data-state="waiting"><span class="state-dot" />waiting</small><small v-else-if="entry.hint" class="menu-hint">{{ entry.hint }}</small>
  </ReaderLink>
  <p v-if="!entries.length" class="quiet px-2">Nothing to jump to here.</p>
</template>
