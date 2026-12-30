<script setup lang="ts">
import type { WayfinderTicket } from "#flow/model.ts";
const { tickets } = defineProps<{ tickets: WayfinderTicket[] }>();
const caption = "Tickets and what blocks what. Green is done, red is blocked, plain ones wait.";
const labels: Record<WayfinderTicket["state"], string> = {
  resolved: "Resolved", frontier: "On the frontier", blocked: "Blocked", claimed: "Claimed", "out-of-scope": "Out of scope",
};
const graph = computed(() => {
  const ids = new Map(tickets.map((ticket, i) => [ticket.id, `t${i}`]));
  const text = new Map<string, string>();
  const lines = ["flowchart LR"];
  for (const t of tickets) {
    const id = ids.get(t.id)!;
    text.set(id, t.title);
    lines.push(`${id}[${id}]${t.state === "resolved" ? ":::ok" : t.state === "blocked" ? ":::bad" : ""}`);
    for (const upstream of t.blockers) lines.push(`${ids.get(upstream)} --> ${id}`);
  }
  return { source: lines.join("\n"), text };
});
</script>

<template>
  <figure id="overview:tickets" data-stop aria-labelledby="tickets-label">
    <h2 id="tickets-label" class="overview-label">Tickets · {{ tickets.length }}</h2>
    <p v-if="!tickets.length" class="quiet">No tickets charted yet.</p>
    <template v-else>
      <EnlargeFigure title="Ticket map" caption-in-row>
        <template #media="{ enlarged }">
          <DiagramFigure :source="graph.source" :node-labels="graph.text" :name="caption" :fit="enlarged" />
        </template>
        <template #source>
          <ul class="list-none">
            <li v-for="t in tickets" :key="t.id">
              <ReaderLink v-if="/^https?:\/\//i.test(t.url)" :href="t.url" target="_blank" rel="noopener noreferrer">{{ t.title }}</ReaderLink>
              <span v-else>{{ t.title }} · {{ t.url }}</span> · {{ labels[t.state] }}
              <span v-if="t.blockers.length"> · Blocked by {{ t.blockers.join(', ') }}</span>
            </li>
          </ul>
        </template>
      </EnlargeFigure>
      <figcaption class="quiet">{{ caption }}</figcaption>
    </template>
  </figure>
</template>

<style scoped>
figure :deep(.decision-visual) { padding: 0; }
figure :deep(.diagram) { background: var(--color-base); padding: var(--spacing-2); font-size: 1rem; max-block-size: 24rem; overflow: auto; }
figcaption { margin-block-start: var(--spacing-1); }
</style>
