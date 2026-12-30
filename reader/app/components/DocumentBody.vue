<script setup lang="ts">
import type { DocView } from "#flow/model.ts";
import type { Cites } from "~/utils/format";
import type { ResultView } from "~/utils/flow";
import { documentBlocks } from "~/utils/document";

const { r, doc } = defineProps<{ r: ResultView; doc: DocView }>();
const cites = computed<Cites>(() => new Map(doc.citations.map((c) => [c.ref, { anchor: c.anchor, n: c.n }])));
const shown = computed(() => new Map(r.shown.map((a) => [a.id, a])));
const sections = computed(() => doc.sections.map(section => ({ ...section, blocks: documentBlocks(section) })));
const heading = (id: string) => doc.sections.find((s) => s.anchor === id)?.heading ?? id;
const text = (s: string) => bold(inline(s, cites.value));
</script>

<template>
  <div class="document-body">
    <section v-for="sec in sections" :id="sec.anchor" :key="sec.anchor" class="doc-section" :aria-labelledby="`${sec.anchor}-title`" data-stop>
      <h3 :id="`${sec.anchor}-title`" v-html="inline(sec.heading)" />
      <template v-for="({ id, block: b, items, rest, more, excerpt }, i) in sec.blocks" :key="id">
        <div v-if="'prose' in b" class="doc-text" v-html="bold(prose(b.prose, cites))" />
        <template v-else-if="items && 'list' in b">
          <component :is="b.ordered ? 'ol' : 'ul'" class="doc-text"><li v-for="(t, j) in items" :key="j" v-html="text(t)" /></component>
          <ReviewRow v-if="more" :id="`${id}-more`" :label="more">
            <component :is="b.ordered ? 'ol' : 'ul'" class="doc-text" :start="b.ordered ? items.length + 1 : undefined"><li v-for="(t, j) in rest" :key="j" v-html="text(t)" /></component>
          </ReviewRow>
        </template>
        <ol v-else-if="'steps' in b" aria-label="Procedure steps" role="list" class="procedure grid list-none grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 tabular-nums">
          <li v-for="(step, j) in b.steps" :key="j" class="col-span-2 grid grid-cols-subgrid">
            <span class="text-small leading-body text-flow-subtext">{{ j + 1 }}</span>
            <div class="procedure-content grid [overflow-wrap:anywhere]">
              <h4 class="font-semibold" v-html="inline(step.title, cites)" />
              <div class="grid gap-1" v-html="bold(prose(step.text, cites))" />
            </div>
          </li>
        </ol>
        <DocumentTable v-else-if="'table' in b" :table="b.table" :cites="cites" :label="sec.heading" />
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
        <SourceExcerpt v-else-if="excerpt" :excerpt="excerpt" />
        <pre v-else-if="'code' in b" class="doc-code" :data-language="b.language"><code>{{ b.code }}</code></pre>
        <AttachmentFigure v-else-if="'figure' in b && shown.get(b.figure)" :a="shown.get(b.figure)!" :anchor="`${sec.anchor}-f${i + 1}`" class="doc-figure" />
      </template>
    </section>
    <section v-if="doc.limitations.length" :id="doc.limitationsAnchor" class="doc-section" aria-label="Limits" data-stop>
      <h3>Limits</h3>
      <ul class="doc-text"><li v-for="(l, i) in doc.limitations" :key="i" v-html="bold(inline(l))" /></ul>
    </section>
    <section v-if="doc.citations.length" :id="doc.citationsAnchor" class="doc-section" aria-label="Citations" data-stop>
      <h3>Citations</h3>
      <ol class="citation-list grid list-none gap-1">
        <li v-for="c in doc.citations" :id="c.anchor" :key="c.anchor">
          <span><span class="text-small leading-none tabular-nums text-flow-subtext">[{{ c.n }}]</span> <span v-html="inline(c.text)" /></span><template v-if="c.cited_in.length">, </template>
          <a v-for="(s, n) in c.cited_in" :key="s" :href="`#${s}`"><template v-if="n"> · </template><template v-else>cited in </template><span v-html="inlineLinkLabel(heading(s))" /></a>
        </li>
      </ol>
    </section>
  </div>
</template>

<style scoped>
.document-body, .doc-section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; text-wrap: wrap; overflow-wrap: anywhere; }
.doc-section { margin-block-start: var(--doc-lead, 6px); }
.doc-section > h3 { margin-block-end: -4px; font: inherit; font-weight: var(--font-weight-semibold); }
.document-body :deep(strong) { font-weight: var(--font-weight-semibold); }
.document-body :deep(a) { text-decoration: none; }
.document-body :deep(.cite) { font-size: var(--text-small); font-variant-numeric: tabular-nums; }
.doc-text { display: grid; gap: var(--spacing-2); }
.doc-text + .doc-text { margin-block-start: -2px; }
.doc-text:is(ul, ol), .doc-text :deep(ul) { display: grid; gap: var(--spacing-1); list-style: disc; padding-inline-start: 2ch; }
.doc-text:is(ol) { list-style: decimal; padding-inline-start: 3ch; }
.doc-text :deep(.bullets > li)::before { content: none; }
.doc-text :deep(li)::marker { color: var(--color-subtext0); }
.doc-figure { margin-block: var(--spacing-1); }
.doc-code { padding: 10px var(--spacing-3); border-radius: 6px; background: var(--color-base); font: 13px/19px var(--font-sans); font-variant-ligatures: none; }
.doc-code > code { padding: 0; background: none; }
.procedure { container-type: inline-size; }
@container (inline-size >= 32rem) {
  .procedure-content {
    grid-template-columns: minmax(0, 10rem) minmax(0, 1fr);
    column-gap: var(--spacing-2);
    align-items: start;
  }
}
</style>
