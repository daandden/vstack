<script setup lang="ts">
import { highlighter, markTrailing } from "#flow/code.ts";
import type { DocView } from "#flow/model.ts";
import type { Cites } from "~/utils/format";
import type { ResultView } from "~/utils/flow";

const props = defineProps<{ r: ResultView; doc: DocView }>();
const cites = computed<Cites>(() => new Map(props.doc.citations.map((c) => [c.ref, { anchor: c.anchor, n: c.n }])));
const shown = computed(() => new Map(props.r.shown.map((a) => [a.id, a])));
const listCount = (blocks: DocView['sections'][number]['blocks']) => {
  const b = blocks.length === 1 && blocks[0];
  return b && 'list' in b ? String(b.list.length) : undefined;
};
const heading = (id: string) => props.doc.sections.find((s) => s.anchor === id)?.heading ?? id;
const code = (text: string, language?: string) => {
  const hl = highlighter(language);
  const lines = text.split("\n");
  return lines.map((line, i) => {
    const painted = markTrailing(hl.line(line)).map(t => t.kind ? `<span class="tok-${t.kind}">${esc(t.text)}</span>` : esc(t.text)).join("");
    return `<span class="line" data-old="${i + 1}">${painted}${i < lines.length - 1 ? "\n" : ""}</span>`;
  }).join("");
};
</script>

<template>
  <div class="document-body grid border-bs border-flow-line pbs-2 [&_.cite]:text-small [&_.cite]:text-flow-text [&_.cite]:tabular-nums [&_.cite]:no-underline [&_.bullets]:grid [&_.bullets]:list-disc [&_.bullets]:gap-0.5 [&_.bullets]:ps-5 [&_.bullets]:marker:text-flow-dimmed">
    <ReaderFold v-for="sec in doc.sections" :key="sec.anchor" :id="`${sec.anchor}-row`" :toggle-id="sec.anchor" :label="sec.heading" :count="listCount(sec.blocks)" reveal-on-link class="doc-section">
      <div class="grid gap-2">
      <template v-for="(b, i) in sec.blocks" :key="i">
        <div v-if="'prose' in b" class="doc-prose grid gap-1.5" v-html="prose(b.prose, cites)" />
        <component :is="b.ordered ? 'ol' : 'ul'" v-else-if="'list' in b" class="grid gap-0.5 ps-5 marker:text-flow-dimmed" :class="b.ordered ? 'list-decimal' : 'list-disc'">
          <li v-for="(t, j) in b.list" :key="j" v-html="inline(t, cites)" />
        </component>
        <ol v-else-if="'steps' in b" aria-label="Procedure steps" role="list" class="procedure grid list-none grid-cols-[auto_minmax(0,1fr)] gap-x-2 tabular-nums">
          <li v-for="(step, j) in b.steps" :key="j" class="col-span-2 grid grid-cols-subgrid">
            <span class="text-small leading-body text-flow-subtext">{{ j + 1 }}</span>
            <div class="procedure-content grid [overflow-wrap:anywhere]">
              <h4 class="font-semibold" v-html="inline(step.title, cites)" />
              <div class="grid gap-1" v-html="prose(step.text, cites)" />
            </div>
          </li>
        </ol>
        <figure v-else-if="'code' in b && b.language === 'mermaid'" class="figure min-w-0">
          <EnlargeFigure :title="`${sec.heading} diagram ${i + 1}`">
            <template #media="{ enlarged }">
              <DiagramFigure :source="b.code" :name="`${sec.heading} diagram ${i + 1}`" :fit="enlarged" />
            </template>
            <template #source>
              <ReaderFold :id="`${sec.anchor}-source-${i + 1}`" label="Source" quiet>
                <CodeFrame :html="esc(b.code)" language="mermaid" />
                <p v-if="b.source" class="quiet">{{ b.source }}</p>
              </ReaderFold>
            </template>
          </EnlargeFigure>
        </figure>
        <CodeFrame v-else-if="'code' in b" :html="code(b.code, b.language)" kind="code" :language="b.language">
          <template v-if="b.language || b.source" #caption>{{ [b.language, b.source].filter(Boolean).join(" · ") }}</template>
        </CodeFrame>
        <AttachmentFigure v-else-if="shown.get(b.figure)" :a="shown.get(b.figure)!" :anchor="`${sec.anchor}-f${i + 1}`" />
      </template>
      </div>
    </ReaderFold>
    <ReaderFold v-if="doc.limitations.length" :id="`${doc.limitationsAnchor}-row`" :toggle-id="doc.limitationsAnchor" label="Limits" reveal-on-link>
      <ul class="grid list-disc gap-0.5 ps-5 marker:text-flow-dimmed"><li v-for="(l, i) in doc.limitations" :key="i" v-html="inline(l)" /></ul>
    </ReaderFold>
    <ReaderFold v-if="doc.citations.length" :id="`${doc.citationsAnchor}-row`" :toggle-id="doc.citationsAnchor" label="Citations" reveal-on-link>
      <ol class="citation-list grid list-none gap-0.5">
        <li v-for="c in doc.citations" :id="c.anchor" :key="c.anchor">
          <span>[{{ c.n }}] <span v-html="inline(c.text)" /></span><template v-if="c.cited_in.length">, </template>
          <a v-for="(s, n) in c.cited_in" :key="s" class="text-flow-text no-underline" :href="`#${s}`"><template v-if="n"> · </template><template v-else>Cited in </template><span v-html="inline(heading(s))" /></a>
        </li>
      </ol>
    </ReaderFold>
  </div>
</template>

<style scoped>
.procedure { container-type: inline-size; }
.document-body:has(.doc-section:first-child > [data-open]) { border-block-start-color: transparent; }
.document-body :deep([data-slot="collapsible-trigger"][data-open] > .fold-label) { font-weight: var(--font-weight-semibold); }
.doc-prose { max-inline-size: 680px; }

@container (inline-size >= 32rem) {
  .procedure-content {
    grid-template-columns: minmax(0, 22ch) minmax(0, 1fr);
    column-gap: var(--spacing-2);
    align-items: start;
  }
}
</style>
