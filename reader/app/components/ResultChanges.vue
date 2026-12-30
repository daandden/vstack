<script setup lang="ts">
import { defaultDocument, useEventListener } from "@vueuse/core";
import { readerFolds } from "~/composables/navigation";
import { editOf, snapshotAt, type ResultView } from "~/utils/flow";
import { difference, object, type Change, type ObjectValue } from "~/utils/difference";

const props = defineProps<{ r: ResultView; comparedWith?: number }>();
const selected = shallowRef(props.comparedWith);
const open = computed(() => readerFolds.has(`${props.r.anchor}-compare`));
const earlier = computed(() => props.r.history.find(h => editOf(h) === selected.value) ?? props.r.history.at(-1)!);
const label = (r: ResultView) => `Revision ${r.revision}${r.edit === undefined ? "" : ` · Edit ${r.edit}`}${r.captured ? ` · ${shortReadingTime(r.captured)}` : ""}`;
const anchor = (r: ResultView) => `${props.r.id}-changes-${editOf(r)}`;
const snapshots = computed(() => props.r.history.map(h => ({ label: label(h), value: String(editOf(h)) })));
useEventListener(defaultDocument, "flow-reveal", (event: Event) => {
  const id: unknown = (event as CustomEvent<unknown>).detail;
  const match = typeof id === "string" && snapshotAt(props.r, id);
  if (match) selected.value = editOf(match);
});

function clean(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(clean);
  if (!object(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([k, v]) => v !== undefined && !["anchor", "changed", "questions", "cited_in", "delta", "relative", "delta_unavailable"].includes(k)).map(([k, v]) => [k, clean(v)]));
}
function documentSections(doc: NonNullable<ResultView["doc"]>) {
  const refs = new Set(doc.citations.map(c => c.ref));
  return doc.sections.map(section => ({
    ...section, blocks: section.blocks.map(block => "prose" in block ? {
      prose: block.prose.replace(/[ \t]*\[@([a-z0-9][a-z0-9-]*)\]/g, (text, ref: string) => refs.has(ref) ? "" : text),
    } : block),
  }));
}
function content(r: ResultView): ObjectValue {
  return clean({
    shape: r.shape, title: r.title, summary: r.summary, canonical: r.canonical, columns: r.columns,
    entries: r.entries.map(({ id: _id, anchor: _anchor, changed: _changed, questions: _questions, location, ...e }) => ({
      ...e, ...(typeof location === "string" ? { location } : {}),
      ...(r.shape === "table" ? { name: (e.cells as string[])[0], cells: Object.fromEntries((e.cells as string[]).map((value, i) => [typeof r.columns?.[i] === "string" ? r.columns[i] : r.columns?.[i]?.label ?? String(i + 1), value])) } : {}),
    })),
    axes: r.axes, proofs: r.proofs,
    document: r.doc ? { sections: documentSections(r.doc), citations: r.doc.citations.map(c => ({ ref: c.ref, text: c.text })), limitations: r.doc.limitations, sources: r.doc.sourceTexts } : undefined,
    comparison: r.comparison ? { alternatives: r.comparison.alternatives, criteria: r.comparison.criteria, assessments: r.comparison.cells.map(c => ({ alternative: c.alternative, criterion: c.criterion, assessment: c.assessment })), verdict: r.comparison.verdict, max_score: r.comparison.max_score, method: r.comparison.method, limits: r.comparison.limits } : undefined,
    metrics: r.metrics, demo: r.demo, rows: r.rows, quiz: r.quiz, script: r.script, artifact: r.artifact,
    attachments: r.shown.map(({ id, type, caption, description, origin, availability, revision, reason, url }) => ({ id, type, caption, description, origin, availability, revision, reason, url })),
  }) as ObjectValue;
}
const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
function lineContext(change: Change) {
  if (change.path[0] !== "Document" || change.path.at(-1) !== "Prose" || !change.before) return change;
  const start = change.prefix.length;
  const end = start + (change.removed?.length ?? 0);
  const parts = sentences.segment(change.before);
  const first = parts.containing(start)?.index ?? start;
  const last = parts.containing(Math.max(start, end - 1));
  return {
    ...change,
    prefix: change.before.slice(first, start),
    suffix: last ? change.before.slice(end, last.index + last.segment.length) : "",
  };
}

function changeLabel(path: string[]) {
  if (path[0] !== "Document") return path.join(" / ");
  if (path[1] === "Sections") return path[2] ?? "Sections";
  if (path[1] === "Limitations") return "Limits";
  return path[1] ?? "Document";
}

const changes = computed(() => {
  if (!open.value) return [];
  const before = earlier.value;
  const limitsWereEmpty = !!before.doc && !before.doc.limitations.length && !!props.r.doc?.limitations.length;
  const groups = new Map<string, Change[]>();
  for (const change of difference(content(before), content(props.r))) {
    const name = changeLabel(change.path);
    if (name === "Limits" && limitsWereEmpty) {
      if (!groups.has(name)) groups.set(name, [{ path: change.path, before: "", prefix: "", suffix: "" }]);
      continue;
    }
    const row = lineContext(change);
    const group = groups.get(name);
    if (group) group.push(row); else groups.set(name, [row]);
  }
  return [...groups].map(([name, changes]) => ({ name, changes }));
});
</script>

<template>
  <section :id="`${r.id}-changes`" class="revision-compare grid min-w-0 gap-1.5 text-small" :class="{ 'revision-compare-table': r.shape === 'table' }" :aria-label="`Changes to ${r.title}`" :data-expanded="open ? '' : undefined">
    <ReaderFold :id="`${r.anchor}-compare`" :label="comparedWith === undefined ? 'Compare revisions' : 'Compare with the current version'" :count="comparedWith === undefined ? `· ${r.history.length + 1}` : undefined" quiet>
      <div :id="anchor(earlier)" class="grid gap-1">
      <div v-if="comparedWith === undefined" class="flex flex-wrap items-center gap-2">
        <label class="compare-meta quiet" :for="`${r.id}-earlier`">Compare with</label>
        <ReaderSelect
          :id="`${r.id}-earlier`"
          label="Earlier snapshot"
          :model-value="String(editOf(earlier))"
          :items="snapshots"
          class="compare-select w-65 max-w-full"
          @update:model-value="selected = Number($event)"
        />
        <ReaderLink class="open-revision" :href="`#${earlier.anchor}`">Open revision {{ earlier.revision }}<template v-if="earlier.edit !== undefined"> · Edit {{ earlier.edit }}</template> →</ReaderLink>
      </div>
      <p class="compare-meta quiet">Only changed parts are shown: what was removed, then what was added.</p>
      <ul v-if="changes.length" class="change-list list-none">
        <li v-for="group in changes" :key="group.name">
          <p class="compare-meta quiet">{{ group.name }}</p>
          <div>
            <template v-for="(c, i) in group.changes" :key="i">
              <p v-if="c.before === ''" class="empty-snapshot">(previously empty)</p>
              <p v-else-if="c.removed" class="change-line removed"><span>−</span><span>{{ c.prefix }}<del>{{ c.removed }}</del>{{ c.suffix }}</span></p>
              <p v-if="c.after === ''" class="empty-snapshot">(now empty)</p>
              <p v-else-if="c.added" class="change-line added"><span>+</span><span>{{ c.prefix }}<ins>{{ c.added }}</ins>{{ c.suffix }}</span></p>
            </template>
          </div>
        </li>
      </ul>
      <p v-else class="quiet">No content changes between these snapshots.</p>
      </div>
    </ReaderFold>
  </section>
</template>

<style scoped>
.revision-compare[data-expanded], .revision-compare-table {
  flex-basis: 100%;
  border-block-start: 1px solid var(--color-surface0);
  padding-block-start: var(--spacing-2);
}
.revision-compare :deep(.compare-select:not(:focus, [data-open])) { border-color: var(--color-surface1); }
.revision-compare :deep(.compare-select) { font-size: var(--text-body); }
.empty-snapshot { color: var(--color-subtext1); font-size: var(--text-body); line-height: var(--leading-body); }
.compare-meta { color: var(--color-subtext0); }
.open-revision { color: var(--color-subtext1); }
.change-list { display: grid; gap: var(--spacing-1); }
.change-list > li { display: grid; grid-template-columns: min(7rem, 30%) minmax(0, 1fr); overflow-wrap: anywhere; }
.change-line { display: grid; grid-template-columns: var(--indent) minmax(0, 1fr); white-space: pre-wrap; font-size: var(--text-body); line-height: var(--leading-body); }
.removed { color: var(--color-red); }
.added { color: var(--color-green); }
.change-line :is(del, ins) { text-decoration: none; }
</style>
