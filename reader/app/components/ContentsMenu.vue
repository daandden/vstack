<script setup lang="ts">
import { current, openMenu, stageCards, tab } from '~/composables/navigation';
import type { Flow, ContentsRow } from '~/utils/flow';
const { flow } = defineProps<{ flow: Flow }>();
const visit = useState<number | null>('overview-visit-count');
const entries = computed((): ContentsRow[] => {
  if (tab.value === 'topics') return [
    ...flow.topicNotes.map(({ topic, anchor }) => ({ id: `${anchor}-toggle`, label: topic.title })),
    ...flow.topicHistory,
  ];
  if (tab.value !== 'overview') return flow.stageEntries.get(tab.value)?.contents ?? [];
  return [
    ...(flow.waiting.count ? [{ id: 'overview:decisions', label: 'Needs you', hint: String(flow.waiting.count) }] : []),
    ...flow.waiting.queue.map(item => ({ id: 'q' in item ? `waiting-${item.id}-toggle` : item.id, label: item.title, number: 'q' in item ? item.q.q : undefined, waiting: true })),
    ...(visit.value != null ? [{ id: 'overview:visit-row', label: 'Changed since you last looked', hint: visit.value ? String(visit.value) : undefined }] : []),
    { id: 'overview:progress-row', label: 'Progress' },
    ...(flow.wayfinder ? [{ id: 'overview:tickets', label: 'Tickets', hint: String(flow.wayfinder.tickets.length) }] : []),
    { id: 'overview:decided', label: 'Decided', hint: String(flow.decided.count) },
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
