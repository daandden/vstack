<script setup lang="ts">
import { inline, inlineLinkLabel } from "~/utils/format";

const { goal, now, closed, starting, actor, action, target, lastSeen, heading, embedded } = defineProps<{
  goal: string; now?: string; closed?: string; starting?: boolean; actor?: string; action: string;
  target?: string; lastSeen?: string; heading?: boolean; embedded?: boolean;
}>();
</script>

<template>
  <dl class="catch-up" aria-label="Catch-up">
    <dt>Goal</dt><dd><h1 v-if="heading">{{ goal }}</h1><strong v-else>{{ goal }}</strong></dd>
    <template v-if="closed">
      <dt>Now</dt><dd class="catch-up-now">Closed on <time :datetime="closed">{{ formatTime(closed) }}</time>.</dd>
    </template>
    <template v-else-if="starting">
      <dt>Now</dt><dd class="catch-up-now">This Stage has just started. Nothing is recorded yet.</dd>
    </template>
    <template v-else-if="now"><dt>Now</dt><dd class="catch-up-now" v-html="embedded ? inlineLinkLabel(now) : inline(now)" /></template>
    <dt>Next</dt>
    <dd class="catch-up-next" :data-state="lastSeen ? 'unknown' : actor === 'You' ? 'waiting' : actor ? 'in-progress' : 'finished'">
      <span class="state-dot" aria-hidden="true" />
      <span v-if="lastSeen">Last seen: {{ lastSeen }}</span>
      <template v-else>
        <strong v-if="actor">{{ actor }}</strong>
        <ReaderLink v-if="target" :href="target">{{ action }} <span aria-hidden="true">→</span></ReaderLink>
        <span v-else>{{ action }}</span>
      </template>
    </dd>
    <template v-if="$slots.path"><dt>Path</dt><dd><slot name="path" /></dd></template>
  </dl>
</template>

<style scoped>
.catch-up h1 { font: inherit; font-weight: var(--font-weight-semibold); }
.catch-up { display: grid; grid-template-columns: 42px minmax(0, 1fr); row-gap: 2px; overflow-wrap: anywhere; }
.catch-up dt { font-size: var(--text-small); color: var(--color-subtext0); }
.catch-up strong { font-weight: var(--font-weight-semibold); }
.catch-up-now { color: var(--color-subtext1); }
.catch-up-now time { color: inherit; font: inherit; }
.catch-up-next[data-state="unknown"] { color: var(--color-subtext0); }
.catch-up-next { display: flex; align-items: baseline; gap: var(--spacing-2); }
.catch-up-next > a { color: inherit; }
.catch-up-next > strong { flex: none; }
.catch-up-next > .state-dot { align-self: start; margin-block-start: calc((var(--leading-body) - 6px) / 2); }
</style>
