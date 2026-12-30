<script setup lang="ts">
import { defaultDocument, useEventListener } from "@vueuse/core";
import { grade, learning } from "~/composables/learning";
import { readingAge, useReadingClock } from "~/composables/reading-clock";
import { useReaderState } from "~/composables/reader";
const { flow } = useReaderState();
import type { ResultView } from "~/utils/flow";

const props = defineProps<{ r: ResultView; historical?: boolean; latest?: boolean }>();
const f = computed(() => flow.value!);
const shown = computed(() => new Map(props.r.shown.map((a) => [a.id, a])));
const attachments = computed(() => filesFor(props.r, shown.value));
const canonical = computed(() => {
  const c = props.r.canonical;
  if (!c) return "";
  if ("file" in c) return ` from <code>${esc(c.file)}</code> at sha256 <code>${c.sha256.slice(0, 12)}</code>`;
  if ("commit" in c) return ` from commit <code>${esc(c.commit.slice(0, 12))}</code>`;
  return ` from ${inline(c.tracker)} at <code>${esc(c.revision)}</code>`;
});
const now = useReadingClock();
const draft = computed(() => !props.historical && f.value.stageEntries.get(props.r.stage)?.draft);
const quizState = computed(() => {
  const { quiz, id, revision } = props.r;
  if (!quiz) return;
  const correct = new Set<string>();
  const questions = new Map(quiz.questions.map(q => [q.ref, q]));
  for (const a of learning.value.attempts) {
    if (a.result !== id || a.revision !== revision || correct.has(a.question)) continue;
    const q = questions.get(a.question);
    if (q && grade(q, a.answer)) correct.add(a.question);
  }
  return correct.size === questions.size ? 'complete' : 'in progress';
});
const resultTime = computed(() => {
  const { captured, correction, corrects, shape } = props.r;
  if (!captured || correction || corrects.length) return;
  if (props.latest) return readingAge(Date.parse(captured), now.value);
  if (shape === "document" || shape === "metrics") return shortReadingTime(captured);
});
const sources = computed(() => props.r.doc?.sourceTexts ?? []);
const diagram = computed(() => diagramResult(props.r));
const review = computed(() => props.r.review ? reviewFor(props.r, f.value.firstReview) : undefined);
const header = computed(() => rowHeader(props.r, f.value));
const heading = computed(() => header.value ?? reviewHeader(props.r, review.value));
const opened = shallowRef<ResultView>();
useEventListener(defaultDocument, "flow-reveal", (event: Event) => {
  const id = (event as CustomEvent<string>).detail;
  const version = props.r.history.findLast(h => id === h.anchor || id.startsWith(`${h.anchor}-`));
  if (version || id === props.r.anchor) opened.value = version;
});
</script>

<template>
  <component :is="historical ? 'article' : 'section'" :id="r.anchor" class="result grid gap-3" :class="{ 'border-s-2 border-flow-border ps-2': historical, 'reader-card': review?.proofs && !historical, 'review-result': heading }" :data-shape="r.shape" :aria-labelledby="`${r.anchor}-title`" :data-stop="historical ? undefined : ''" :data-result-revision="historical ? '' : undefined">
    <span v-if="r.review && !historical" :id="`${r.stage}-review`" class="absolute" />
    <header v-if="heading" class="grid gap-2.5">
      <div :id="attachments.section && `${attachments.section.anchor}-row`" class="review-meta">
        <span :id="attachments.section?.anchor">{{ heading.label }}<template v-if="heading.time"> · {{ heading.time }}</template></span>
        <span v-if="review?.first">From the <ReaderLink :href="`#${review.first}`">first review</ReaderLink></span>
        <span v-if="header?.links.length">Used for <template v-for="(link, i) in header.links" :key="link.id"><template v-if="i"> · </template><ReaderLink :href="`#${link.id}`">{{ link.label }}</ReaderLink></template></span>
      </div>
      <h2 :id="`${r.anchor}-title`" v-html="inline(r.title)" />
      <div v-if="heading.summary && !r.correction" class="grid gap-2" v-html="heading.summary" />
      <p v-if="r.demo">Runs in this browser only. It answers no question and records no work.</p>
      <EntryAsks v-if="!header" :questions="r.questions" :stage="r.stage" />
    </header>
    <header v-else class="grid gap-1">
      <div v-if="diagram" :id="`${diagram.section.anchor}-row`" class="meta">
        <span :id="diagram.section.anchor">{{ diagram.section.heading }}<template v-if="resultTime"> · <time :datetime="r.captured">{{ resultTime }}</time></template><template v-if="r.revision > 1"> · revision {{ r.revision }}</template></span>
      </div>
      <div v-else-if="r.metrics" class="meta"><span><span v-html="inline(r.metrics.workload)" /><template v-if="r.captured"> · <time :datetime="r.captured">{{ shortReadingTime(r.captured) }}</time></template><template v-if="r.revision > 1"> · revision {{ r.revision }}</template></span></div>
      <p v-else class="meta" :data-state="r.correction ? 'failed' : draft || quizState === 'in progress' ? 'in-progress' : 'finished'"><span class="state-dot" aria-hidden="true" />{{ latest ? 'Latest result' : 'Result' }} · {{ SHAPE_LABELS[r.shape] }} · {{ draft ? 'draft, ' : '' }}revision {{ r.revision }}<template v-if="r.correction || r.corrects.length"> · {{ r.correction ? 'corrected' : 'correction' }}</template><template v-if="r.edit !== undefined"> · Edit {{ r.edit }}</template><span v-if="quizState" role="status"> · lesson {{ quizState }}</span><template v-else-if="resultTime"> · <time :datetime="r.captured">{{ resultTime }}</time></template></p>
      <h2 :id="`${r.anchor}-title`" v-html="inline(r.title)" />
      <p v-if="r.summary && !r.correction" class="result-summary max-w-[680px]" v-html="inline(r.summary)" />
      <p v-if="r.quiz" class="max-w-[680px]">Practice only. These answers settle no real question and approve no work.</p>
      <EntryAsks :questions="r.questions" :stage="r.stage" class="result-provenance" />
    </header>
    <CorrectedContent :id="r.anchor" :notice="r">
    <p v-if="r.summary && r.correction" class="max-w-[680px]" v-html="inline(r.summary)" />
    <AttachmentFigure v-if="attachments.lead" :a="attachments.lead.a" :anchor="attachments.lead.anchor" class="result-media" />
    <ReviewSummary v-if="review" :review="review" />
    <AttachmentFigure v-else-if="diagram" :a="diagram.figure" :anchor="`${diagram.section.anchor}-f1`" class="diagram-result" />
    <template v-else-if="attachments.blocks">
      <template v-for="block in attachments.blocks" :key="block.anchor">
        <div v-if="block.prose !== undefined" class="grid gap-2" v-html="paragraphs(block.prose)" />
        <AttachmentFigure v-else :a="block.a" :anchor="block.anchor" :caption-in-row="block.labelled" class="result-media" />
      </template>
    </template>
    <DocumentBody v-else-if="r.doc" :r="r" :doc="r.doc" />
    <DemoBody v-else-if="r.demo" :r="r" :demo="r.demo" />
    <DemoRows v-else-if="r.rows" :key="r.revision" :rows="r.rows" :storage-key="`flow-page:rows:${f.flow.id}:${r.id}:r${r.revision}`" />
    <ArtifactView v-else-if="r.artifact && shown.get(r.artifact)" :a="shown.get(r.artifact)!" :runtime="f.runtimes[r.artifact]" :anchor="r.anchor" :heading="r.title" />
    <ComparisonBody v-else-if="r.comparison" :c="r.comparison" :shown="shown" />
    <MetricsBody v-else-if="r.metrics" :m="r.metrics" :anchor="r.anchor" />
    <QuizBody v-else-if="r.quiz" :r="r" />
    <ResultEntries v-else :r="r" />
    <AttachmentFigure v-for="item in attachments.media" :key="item.anchor" :a="item.a" :anchor="item.anchor" class="result-media" />
    <ResultFiles v-if="attachments.files.length" :files="attachments.files" />
    </CorrectedContent>
    <footer v-if="r.history.length || canonical || sources.length" class="result-extras flex flex-wrap items-start gap-x-4 gap-y-2">
      <ResultChanges v-if="r.history.length" :r="r" />
      <div v-if="(r.metrics || header) && canonical && !sources.length" :id="`${r.anchor}-sources`" class="quiet" v-html="canonical" />
      <ReaderFold v-else-if="canonical || sources.length" :id="r.doc?.sourcesAnchor ?? `${r.anchor}-sources`" label="Sources" :count="`· ${sources.length + Number(!!canonical)}`" quiet>
        <ul v-if="canonical || sources.length" class="bullets"><li v-if="canonical" v-html="canonical" /><li v-for="(s,i) in sources" :key="i" v-html="inline(s)" /></ul>
      </ReaderFold>
    </footer>
    <ResultBlock v-if="opened" :key="opened.anchor" :r="opened" historical />
  </component>
  <section v-if="review?.proofs && !r.correction" class="review-result grid reader-card" :aria-labelledby="`${r.anchor}-proofs`">
    <div class="review-meta">Proof<template v-if="heading?.time"> · {{ heading.time }}</template></div>
    <h2 :id="`${r.anchor}-proofs`" v-html="inline(review.proofs.title)" />
    <div v-if="review.proofs.summary" class="grid gap-2" v-html="prose(review.proofs.summary)" />
    <div>
      <ReviewRow v-for="proof in review.proofs.entries" :id="proof.id" :key="proof.id" :label="proof.label" :count="proof.outcome" :state="proof.state">
        <div class="grid gap-2" v-html="proof.text" />
      </ReviewRow>
    </div>
  </section>
</template>

<style scoped>
.review-result { gap: 10px; overflow-wrap: anywhere; text-wrap: wrap; }
.review-result > h2, .review-result > header > h2 { font-weight: var(--font-weight-bold); text-wrap: pretty; }
.review-result :deep(strong) { font-weight: var(--font-weight-semibold); }
.review-meta { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 6px var(--indent); color: var(--color-subtext0); font-size: var(--text-small); line-height: var(--leading-small); }
.result > header time { color: inherit; }
.result[data-shape="metrics"], .result[data-shape="metrics"] > header { gap: 10px; text-wrap: wrap; }
.result[data-shape="metrics"] > header .meta { color: var(--color-subtext0); }
.result[data-shape="metrics"] > header h2 { font-weight: var(--font-weight-bold); text-wrap: wrap; }
.result:has(> .diagram-result), .result:has(> .diagram-result) > header { gap: 10px; text-wrap: wrap; }
.result:has(> .diagram-result) > header .meta { color: var(--color-subtext0); }
.result:has(> .diagram-result) > header h2 { font-weight: var(--font-weight-bold); text-wrap: pretty; }
.result:has(> .diagram-result) > header .result-summary { max-inline-size: none; }
.diagram-result { margin-block: var(--spacing-1); }
.result[data-shape="document"] > header > .result-summary { text-wrap: wrap; }
.result[data-shape="document"] .result-summary + .result-provenance { margin-block-start: 6px; }
.result-media { margin-block: var(--spacing-1); }
.result-media :deep(img) { background: transparent; border-radius: 6px; }
.result[data-shape="metrics"] > .result-extras:not(:has([data-expanded])) { border-block-start: 1px solid var(--color-surface0); padding-block-start: var(--spacing-2); }
.result > .document-body + .result-extras:not(:has(.revision-compare)) { margin-block-start: calc(var(--spacing-2) - var(--spacing-3)); }
</style>
