<script setup lang="ts">
import type { Flow } from "~/utils/flow";
import { blockerClearLabel } from "#flow/reader-attention.ts";
import { stoppedSession } from "~/utils/stopped";
import { readingAge, useReadingClock } from "~/composables/reading-clock";
const { flow, marked } = defineProps<{ flow: Flow; marked: Set<string> }>();
const now = useReadingClock();
const rows = computed(() => flow.waiting.queue.map(item => {
  const blocker = "blocker" in item ? item.blocker
    : "q" in item && item.q.clears && flow.waiting.covered.has(item.q.clears) ? flow.progressLists.blockers.get(item.q.clears) : undefined;
  const tasks = blocker && new Set(blocker.tasks);
  const hint = "q" in item && blocker ? blockerClearLabel(blocker) : undefined;
  const task = tasks?.size === 1 ? flow.progressLists.tasks.get(tasks.values().next().value!) : undefined;
  const title = "blocker" in item && task ? task.title : item.title;
  return { item, tasks, hint, title };
}));
</script>

<template>
  <section id="overview:decisions" data-stop aria-labelledby="overview:decisions-title">
    <h2 id="overview:decisions-title" class="overview-label">Needs you · {{ flow.waiting.count }}</h2>
    <ol class="list-none">
      <li v-for="{ item, tasks, hint, title } in rows" :key="item.id">
        <ReaderFold :id="`waiting-${item.id}`" :toggle-id="'blocker' in item ? item.id : undefined" reveal-on-link :label="title">
          <template #label><span v-if="'q' in item" class="row-number">Q{{ item.q.q }}</span><span v-html="inlineLinkLabel(title)" /></template>
          <template #state>
            <span class="fold-count" :data-state="'q' in item ? 'waiting' : 'unresolved'">
              <span class="state-dot" aria-hidden="true" />
              <span>{{ 'q' in item ? 'waiting' : 'stop' in item ? 'stopped' : 'blocked' }}</span>
              <span v-if="hint"> · {{ hint }}</span><span v-if="marked.has(item.id)"> · new</span>
            </span>
          </template>
          <dl v-if="'blocker' in item" class="blocker-details">
            <dt>Waiting for</dt><dd v-html="inline(item.blocker.text)" />
            <template v-if="item.blocker.user"><dt>Steps</dt><dd><ReaderLink :href="`#${item.id}-action`">{{ item.blocker.user.title }}</ReaderLink></dd></template>
            <template v-if="tasks?.size">
              <dt>Holds up</dt><dd><template v-for="(id, i) in tasks" :key="id">{{ i ? ", " : "" }}<ReaderLink class="blocker-task" :href="`#${id}`">{{ flow.progressLists.tasks.get(id)?.title }}</ReaderLink></template></dd>
            </template>
            <dt>Reported</dt><dd class="text-flow-toned">By the agent, <time :datetime="item.blocker.opened" :title="eventTime(item.blocker.opened)">{{ readingAge(item.timestamp, now) }}</time></dd>
          </dl>
          <template v-else-if="'stop' in item">
            <p>{{ stoppedSession(item.stop) }}</p>
            <ReaderLink :href="`#${item.id}`">Open {{ flow.stage.get(item.id)?.label }} →</ReaderLink>
          </template>
          <template v-else>
            <p v-if="item.lead" v-html="inline(item.lead)" />
            <p v-if="item.status !== 'Open'" class="quiet">{{ item.status }}</p>
            <p v-if="tasks?.size">Blocks: <template v-for="(id, i) in tasks" :key="id">{{ i ? ", " : "" }}<ReaderLink :href="`#${id}`">{{ flow.progressLists.tasks.get(id)?.title }}</ReaderLink></template></p>
            <ReaderLink :href="`#${item.id}`">Open Q{{ item.q.q }} in {{ flow.stage.get(item.q.stage)?.label }} →</ReaderLink>
          </template>
        </ReaderFold>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.fold-count { display: inline-flex; align-items: center; gap: 0.5ch; font-size: var(--text-small); color: var(--color-subtext1); }
.fold-count .state-dot { margin-inline-end: 2px; }

.blocker-details { display: grid; grid-template-columns: min(7rem, 32%) minmax(0, 1fr); row-gap: var(--spacing-1); align-items: baseline; overflow-wrap: anywhere; }
.blocker-details > dt { color: var(--color-subtext0); font-size: var(--text-small); }
.blocker-details time { color: inherit; font: inherit; }
.blocker-task { color: inherit; }
</style>
