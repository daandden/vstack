<script setup lang="ts">
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/vue/collapsible";
import { current, readerFolds, setReaderFold } from "~/composables/navigation";
import type { QuestionView } from "~/utils/flow";

const { q, outcome, repetition, quoted } = defineProps<{ q: QuestionView; outcome: string; repetition?: string; quoted?: boolean }>();
const id = computed(() => `${q.id}-fold`);
const trigger = useTemplateRef<{ $el: HTMLButtonElement }>("trigger");
function close(event: KeyboardEvent) {
  if (event.defaultPrevented || !readerFolds.has(id.value)) return;
  setReaderFold(id.value, false);
  trigger.value?.$el.focus({ preventScroll: true });
}
</script>

<template>
  <article :id="q.id" :data-reading="q.id" :data-state="q.retired ? 'retired' : q.open ? 'waiting' : q.answer.state" data-stop :data-fold-target="`${id}-toggle`" @keydown.esc="close">
    <Collapsible :id="id" :open="readerFolds.has(id)" @open-change="setReaderFold(id, $event)">
      <section aria-label="Current outcome">
        <CollapsibleTrigger ref="trigger" :id="`${id}-toggle`" :data-reload-focus="id" :data-reader-fold-toggle="id"
          :aria-current="current === q.id ? 'location' : undefined">
          <span aria-hidden="true" class="arrow">{{ readerFolds.has(id) ? '⌄' : '›' }}</span>
          <span class="number">Q{{ q.q }}</span>
          <span class="title"><span v-html="inlineLinkLabel(q.title)" /><template v-if="repetition">{{ " " }}<small class="note">{{ repetition }}</small></template></span>
          <span class="outcome" :class="{ quoted }"><span class="state-dot" aria-hidden="true" />{{ outcome }}<template v-if="q.answer.notes?.length">{{ " " }}<small class="note">with a note</small></template></span>
        </CollapsibleTrigger>
      </section>
      <CollapsiblePanel keep-mounted :data-reader-fold-panel="id">
        <QuestionBlock :q="q" in-row />
      </CollapsiblePanel>
    </Collapsible>
  </article>
</template>

<style scoped>
[data-slot="collapsible-trigger"] {
  display: grid;
  grid-template-columns: 1ch auto minmax(0, 1fr) minmax(0, 38%);
  column-gap: 1ch;
  align-items: baseline;
  text-align: start;
  text-wrap: wrap;
  overflow-wrap: anywhere;
  padding-block: var(--spacing-1);
  inline-size: 100%;
  min-block-size: var(--spacing-control);
  cursor: pointer;
}
.arrow, .number { color: var(--color-subtext0); }
.number { font-size: var(--text-small); min-inline-size: 3.6ch; }
[data-open] > .title { font-weight: var(--font-weight-semibold); }
.outcome { padding-inline-start: calc(1ch + 13px); text-indent: -13px; color: var(--color-subtext0); }
.note { font-size: var(--text-small); line-height: var(--leading-small); color: var(--color-subtext0); white-space: nowrap; }
[data-state="picked"] .outcome, .outcome.quoted { color: var(--color-text); --state: var(--color-yellow-text); }
[data-state="retired"] .outcome { --state: var(--color-subtext0); }
.state-dot { vertical-align: 2px; margin-inline-end: 6px; }
[data-slot="collapsible-panel"] { padding-block-start: var(--spacing-1); padding-inline-start: var(--indent); }
article:not(:last-child) [data-slot="collapsible-panel"] { padding-block-end: var(--spacing-4); }
@media (width <= 560px) {
  [data-slot="collapsible-trigger"] { grid-template-columns: 1ch auto minmax(0, 1fr); }
  .outcome { grid-column: 3; padding-inline-start: 13px; }
}
</style>
