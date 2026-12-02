<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
import { readingAge, useReadingClock } from "~/composables/reading-clock";
import { inlineLinkLabel } from "~/utils/format";

const { flow } = useReaderState();
const now = useReadingClock();
const groups = computed(() => flow.value!.waiting.byStage);
</script>

<template>
  <section id="overview:decisions" class="grid gap-3 min-w-0 wrap-anywhere" data-stop aria-labelledby="overview:decisions-title">
    <h3 id="overview:decisions-title">Open decisions</h3>
    <p v-if="!groups.size" class="quiet">No open decisions.</p>
    <section v-for="[id, group] in groups" :key="id" class="grid gap-1">
      <h4 class="font-semibold" dir="auto">{{ group.name }} <span v-if="group.name !== group.stage.label" class="quiet">{{ group.stage.label }}</span></h4>
      <ol class="grid list-none divide-y divide-flow-line rounded-md border border-flow-line bg-flow-muted">
        <li v-for="{ q, lead, status, time, timestamp } in group.items" :key="q.id" class="grid gap-1 px-3 py-2">
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <a :href="`#${q.id}`" class="font-semibold" dir="auto" v-html="inlineLinkLabel(q.title)" />
            <span class="quiet" :class="status === 'Open' ? '' : 'font-semibold text-flow-peach'">{{ status }}</span>
            <time v-if="time" :datetime="time" :title="eventTime(time)">{{ readingAge(timestamp, now) }}</time>
          </div>
          <p v-if="lead" class="text-flow-toned" dir="auto" v-html="inline(lead)" />
        </li>
      </ol>
    </section>
  </section>
</template>
