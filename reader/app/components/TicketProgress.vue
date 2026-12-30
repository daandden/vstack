<script setup lang="ts">
import type { TicketMap } from "~/utils/running";

defineProps<{ map: Pick<TicketMap, "source" | "name" | "fits" | "nodes"> }>();
</script>

<template>
  <EnlargeFigure v-if="map.fits" title="Ticket dependencies" caption-in-row>
    <template #media="{ enlarged }">
      <DiagramFigure :source="map.source" :name="map.name" :tickets="map.nodes" :fit="enlarged" />
    </template>
    <template #source>
      <ul class="list-none">
        <li v-for="node in map.nodes" :key="node.id">
          <ReaderLink v-if="node.link" :href="node.link" target="_blank" rel="noopener noreferrer">{{ node.title }}</ReaderLink>
          <template v-else>{{ node.title }} · {{ node.url }}</template> · {{ node.status }}{{ node.after }}
        </li>
      </ul>
    </template>
  </EnlargeFigure>
  <div v-for="node in map.nodes" :key="node.id" class="work-line" :class="{ narrow: map.fits }">
    <span><span v-html="inlineLinkLabel(node.title)" /><template v-if="!map.fits">{{ " " }}<small><TicketNumber :node="node" /></small></template></span>
    <span :data-colour="node.colour"><span class="state-dot" aria-hidden="true" /><template v-if="map.fits"><TicketNumber :node="node" /> · </template>{{ node.activity }}{{ map.fits || node.state === 'blocked' ? node.after : '' }}</span>
  </div>
</template>

<style scoped>
.figure-embed :deep(.decision-visual) { padding: 0; background: transparent; }
.work-line.narrow { display: none; }
[data-colour="green"] { --state: var(--color-green); }
[data-colour="blue"] { --state: var(--color-blue); }
[data-colour="peach"] { --state: var(--color-peach); }
[data-colour="subtext0"] { --state: var(--color-subtext0); }
@media (width <= 560px) {
  .figure-embed { display: none; }
  .work-line.narrow { display: grid; }
}
</style>
