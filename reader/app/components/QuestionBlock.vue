<script setup lang="ts">
import { ASK_REASONS } from "#flow/fields.ts";
import { blockerClearLabel } from "#flow/reader-attention.ts";
import { useReaderState } from "~/composables/reader";
import { questionWait, readingAge, useReadingClock } from "~/composables/reading-clock";
import { askLabel, optionLabel, questionOutcome, sourceText, type QuestionView } from "~/utils/flow";

const { flow } = useReaderState();

const props = defineProps<{ q: QuestionView }>();
const f = computed(() => flow.value!);
const st = computed(() => f.value.stage.get(props.q.stage)!);
const clock = useReadingClock();
const wait = computed(() => props.q.open && questionWait(f.value.rounds.get(props.q.round)?.time, clock.value));
const pickedAt = computed(() => {
  const { picks, time } = props.q.answer;
  if (!picks || !time || props.q.asked_again_by.length) return;
  return readingAge(Date.parse(time), clock.value) === "just now" ? "just now" : shortReadingTime(time);
});
const recommended = computed(() => props.q.options.find(option => option.recommended !== undefined));
const askReason = computed(() => {
  const reason = props.q.brief?.ask_reason;
  return reason && ASK_REASONS[reason];
});
const picks = computed(() => new Set(props.q.answer.picks ?? []));
const ask = (id: string) => f.value.question.get(id);
const askedIn = (id: string) => {
  const other = ask(id);
  return other && other.stage !== props.q.stage ? ` in ${f.value.stage.get(other.stage)?.label}` : "";
};
const topics = computed(() => (props.q.topics ?? []).map((id) => f.value.topics.find((t) => t.id === id)).filter((t) => t !== undefined));
const reopened = computed(() => (props.q.reopens ? f.value.stages.flatMap((s) => s.assumed).find((a) => a.id === props.q.reopens) : undefined));
const outcome = computed(() => questionOutcome(props.q));
const latestAttempt = computed(() => f.value.latestAttempt.get(props.q.id));
const latestOutcome = computed(() => latestAttempt.value && questionOutcome(latestAttempt.value));
const attempt = computed(() => {
  let count = 1;
  for (let earlier = props.q.again; earlier; earlier = ask(earlier)?.again) count++;
  return count < 2 ? undefined : `${["", "", "second", "third", "fourth", "fifth"][count] ?? `${count}th`} time asked`;
});
const earlierAttempts = computed(() => props.q.asked_again_by.filter(id => id !== latestAttempt.value?.id));
const earlier = computed(() => props.q.again ? ask(props.q.again) : undefined);
const linkedResults = computed(() => {
  if (!earlier.value || props.q.open) return [];
  return props.q.result_links.map(link => ({
    ...link,
    summary: link.entry ? undefined : f.value.stages.find(s => s.results.some(r => r.id === link.result))?.results.find(r => r.id === link.result)?.summary,
  }));
});
const optionLetter = (index: number) => String.fromCharCode(65 + index);
const titleOf = (label: string) => label.replace(/^[A-Z]\.\s+/, "");
const todayLetter = computed(() => {
  if (props.q.brief?.no_as_today) return;
  const index = props.q.options.findIndex(option => option.as_today);
  if (index >= 0) return optionLetter(index);
});
const visuals = computed(() => {
  const figures = props.q.figures ?? [];
  const modern = !!(todayLetter.value || props.q.brief?.no_as_today);
  const deciding = modern ? figures.find(fig => fig.kind === "option-diagram") : figures[0];
  return { deciding, additional: figures.filter(fig => fig !== deciding) };
});
const sources = computed(() => [...new Set(props.q.today?.map(fact => fact.source))]);
const sourceCount = computed(() => Number(!!st.value.background) + topics.value.length + props.q.result_links.length + sources.value.length);
const sourceRows = computed(() => sources.value.map(id => {
  const text = sourceText(f.value, id);
  const separator = text.lastIndexOf(" · ");
  return separator < 0 ? { id, title: text } : { id, title: text.slice(0, separator), location: text.slice(separator + 3) };
}));
const hasWhy = computed(() => askReason.value || props.q.brief?.evidence_checked || props.q.brief?.asked_again_because);

const blockerHint = computed(() => {
  const blocker = props.q.clears && f.value.progressLists.blockers.get(props.q.clears);
  if (!blocker || blocker.resolved) return;
  return blockerClearLabel(blocker);
});
</script>

<template>
  <div class="question-body">
    <header class="question-head">
      <section aria-label="Current outcome" class="question-meta" :data-state="q.open ? 'waiting' : q.answer.state">
        <span class="state-dot" aria-hidden="true" />
        <span>Q{{ q.q }}</span>
        <template v-if="q.open"><span aria-hidden="true">·</span><span>{{ wait }}</span></template>
        <template v-else>
          <span aria-hidden="true">·</span><span v-html="outcome.html" /><span v-if="outcome.previous" v-html="outcome.previous.html" />
          <template v-if="pickedAt"><span aria-hidden="true">·</span><time :datetime="q.answer.time">{{ pickedAt }}</time></template>
        </template>
        <template v-if="attempt"><span aria-hidden="true">·</span><span>{{ attempt }}</span></template>
        <template v-if="q.bigger"><span aria-hidden="true">·</span><span>bigger decision, take your time</span></template>
        <template v-if="latestAttempt">
          <a :href="`#${latestAttempt.id}`">Latest attempt: {{ askLabel(f, latestAttempt.id) }}{{ askedIn(latestAttempt.id) }} <span aria-hidden="true">→</span></a>
          <span v-if="latestOutcome" v-html="latestOutcome.html" />
        </template>
      </section>
      <h2 class="question-title">{{ q.title }}</h2>
      <div :id="`${q.id}-context`" class="grid gap-1">
        <CorrectedContent :id="`${q.id}-context`" :notice="q.context">
          <div class="grid gap-1" v-html="prose(q.description)" />
          <p v-if="q.example" v-html="inline(q.example)" />
        </CorrectedContent>
      </div>
    </header>
    <QuestionFigure v-if="visuals.deciding" :figure="visuals.deciding"
      :today-letter="visuals.deciding.kind === 'option-diagram' ? todayLetter : undefined" />
    <ol :id="`${q.id}-choices`" aria-label="Choices" class="choices">
      <li v-for="(o, index) in q.options" :key="o.label" class="choice" :data-recommended="o.recommended ? '' : undefined" :data-picked="picks.has(o.label) ? '' : undefined">
        <span class="choice-key" aria-hidden="true">{{ optionLetter(index) }}</span>
        <div>
          <h3 class="choice-label">
            <span v-html="inline(q.needs ? titleOf(o.label) : o.label)" />
            <span v-if="picks.has(o.label)" class="tag text-flow-yellow">your pick</span>
            <span v-if="o.recommended" class="tag text-flow-mauve">recommended</span>
            <span v-if="todayLetter === optionLetter(index)" class="tag text-flow-toned">as today</span>
          </h3>
          <p v-for="(gain, i) in o.gains" :key="`g${i}`" v-html="inline(gain)" />
          <p v-for="(cost, i) in o.costs" :key="`c${i}`" class="choice-cost"><span aria-hidden="true">−</span><span v-html="inline(cost)" /></p>
        </div>
      </li>
    </ol>
    <p v-if="recommended?.recommended" class="why-line"><span class="why-label text-flow-mauve">Why {{ recommended.label.split('.')[0] }}</span><span v-html="inline(recommended.recommended)" /></p>
    <p v-else-if="q.brief?.no_recommendation" class="why-line"><span class="why-label text-flow-subtext">No recommendation</span><span v-html="inline(q.brief.no_recommendation)" /></p>
    <p v-if="q.brief || q.open" class="question-footer">
      <span v-if="q.brief" class="footer-undo"><span class="i-lucide-undo-2 size-[1em]" aria-hidden="true" /><span v-html="inline(q.brief.undo)" /></span>
      <span v-if="q.brief" class="footer-next"><span aria-hidden="true">·</span> Then <span v-html="inline(q.brief.unblocks)" /></span>
      <span v-if="blockerHint" class="footer-next"><span aria-hidden="true">·</span> {{ blockerHint }}</span>
      <span v-if="q.open" class="picker-hint">Answer in the omp picker</span>
    </p>
    <p v-if="earlierAttempts.length || reopened || q.decided_in" class="meta">
      <a v-for="id in earlierAttempts" :key="id" :href="`#${id}`">Q{{ ask(id)?.q }}{{ askedIn(id) }}, asked again <span aria-hidden="true">→</span></a>
      <a v-if="reopened" :href="`#${reopened.id}`">Reopens an Assumed pick: <span v-html="inline(reopened.decision)" /> <span aria-hidden="true">→</span></a>
      <a v-if="q.decided_in" :href="`#${q.decided_in}`">Decision in the summary <span aria-hidden="true">→</span></a>
    </p>
    <QuestionAnswer :q="q" />
    <EarlierAttempt v-if="earlier && !q.open" :id="`${q.id}-earlier-attempt`" :question="earlier" :label="`Q${earlier.q}${askedIn(earlier.id)}`" />
    <div v-if="linkedResults.length" class="reply-results">
      <ReaderFold v-for="link in linkedResults" :id="`${q.id}-reply-${link.anchor}`" :key="link.id" :label="link.title">
        <p v-if="link.summary" v-html="inline(link.summary)" />
        <ReaderLink class="reply-link" :href="`#${link.anchor}`">Open Result <span aria-hidden="true">→</span></ReaderLink>
      </ReaderFold>
    </div>
    <div class="question-folds">
      <ReaderFold :id="`${q.id}-details`" label="Details" quiet>
        <div class="fold-copy">
          <dl v-if="q.options.length" class="grid gap-1">
            <div v-for="o in q.options" :key="o.label"><dt>{{ o.label }}</dt><dd v-html="inline(o.does)" /></div>
          </dl>
          <QuestionFigure v-for="fig in visuals.additional" :key="fig.id" :figure="fig" />
          <template v-for="o in q.options" :key="o.label"><QuestionFigure v-if="o.preview" :figure="o.preview" /></template>
          <dl v-if="q.today?.length || q.terms?.length" class="grid gap-1">
            <div v-for="(fact, i) in q.today" :key="i"><dt>Today</dt><dd v-html="inline(fact.text)" /></div>
            <div v-for="t in q.terms" :key="t.term"><dt>Term</dt><dd class="text-flow-toned"><span v-html="inline(t.term)" />: <span v-html="inline(t.text)" /></dd></div>
          </dl>
          <EarlierAttempt v-if="earlier && q.open" :id="`${q.id}-earlier-attempt`" :question="earlier" :label="`Q${earlier.q}${askedIn(earlier.id)}`" />
        </div>
      </ReaderFold>
      <ReaderFold v-if="hasWhy" :id="`${q.id}-why`" label="Why I am asking you" quiet>
        <dl class="fold-copy">
          <div v-if="askReason"><dt>Reason</dt><dd>{{ askReason }}</dd></div>
          <div v-if="q.brief?.evidence_checked"><dt>What I checked</dt><dd v-html="inline(q.brief.evidence_checked)" /></div>
          <div v-if="q.brief?.asked_again_because"><dt>Asked again</dt><dd v-html="inline(q.brief.asked_again_because)" /></div>
        </dl>
      </ReaderFold>
      <ReaderFold :id="`${q.id}-sources-context`" :toggle-id="`${q.id}-evidence`" label="Sources" :count="sourceCount ? `· ${sourceCount}` : undefined" quiet>
        <div class="fold-copy source-rows">
          <a v-if="st.background" :href="`#${st.background.id}`"><span>Background · <span v-html="inline(st.background.title)" /></span><span class="quiet source-action">Open <span aria-hidden="true">→</span></span></a>
          <a v-for="t in topics" :key="t.id" :href="`#${t.id}`"><span>Topic · <span v-html="inline(t.title)" /></span><span class="quiet source-action">Open <span aria-hidden="true">→</span></span></a>
          <a v-for="link in q.result_links" :key="link.id" :href="`#${link.anchor}`">
            <span><span v-html="inline(link.title)" /> <span v-if="link.entry" class="entry-id">{{ link.entry }}</span></span><span class="quiet source-action">Open <span aria-hidden="true">→</span></span>
          </a>
          <p v-for="{ id, title, location } in sourceRows" :key="id"><span v-html="inline(title)" /><span v-if="location" class="quiet source-location" v-html="inline(location)" /></p>
          <p v-if="!sourceCount" class="quiet">No sources were recorded.</p>
        </div>
      </ReaderFold>
    </div>
  </div>
</template>

<style scoped>
.question-body, .question-head { display: grid; overflow-wrap: anywhere; }
.question-body > * + * { margin-block-start: var(--spacing-3); }
.question-head { gap: var(--spacing-1); }
.question-head > :not(.question-meta, .question-title) { max-inline-size: 680px; }
.question-meta, .question-footer { display: flex; flex-wrap: wrap; gap: var(--spacing-1) var(--spacing-2); color: var(--color-subtext1); font-size: var(--text-small); line-height: var(--leading-small); }
.question-meta { column-gap: 1ch; }
.question-title { max-inline-size: 760px; text-wrap: wrap; }
.choices { list-style: none; padding: 0; }
.choice, .why-line, .question-footer { box-shadow: inset 0 1px var(--color-surface0); }
.choice { display: grid; grid-template-columns: var(--indent) minmax(0, 1fr); gap: 7px; padding-block: var(--spacing-2); }
.choice-key {
  display: grid; place-content: center; inline-size: 14px; block-size: 14px;
  margin-block-start: 3px; border-radius: var(--radius-sm); border: 1px solid var(--color-surface1);
  color: var(--color-subtext1); font-size: 10px; line-height: 12px; font-weight: var(--font-weight-semibold);
}
[data-recommended] > .choice-key { color: var(--color-base); background: var(--color-mauve); border-color: transparent; }
[data-picked] > .choice-key { color: var(--color-base); background: var(--color-yellow); border-color: transparent; }
.choice-label { display: flex; flex-wrap: wrap; gap: 0 var(--spacing-2); align-items: center; font: inherit; font-weight: var(--font-weight-semibold); }
.tag { font-weight: normal; font-size: var(--text-small); line-height: var(--leading-small); }
.choice-cost { display: flex; gap: 7px; }
.choice-cost > :first-child { color: var(--color-subtext0); }
.choice p { max-inline-size: 720px; text-wrap: wrap; }
.choices + .why-line { margin-block-start: 0; }
.why-line { display: flex; align-items: flex-start; gap: var(--indent); padding-block: var(--spacing-2); }
.why-label { flex: none; font-size: var(--text-small); }
.question-footer { padding-block-start: var(--spacing-2); column-gap: var(--spacing-3); }
.footer-undo { display: inline-flex; align-items: center; gap: 6px; }
.footer-next { color: var(--color-subtext0); }
.footer-next > [aria-hidden] { color: var(--color-overlay0); }
.picker-hint { margin-inline-start: auto; }
.question-folds { display: flex; flex-wrap: wrap; gap: 0 var(--indent); }
.question-footer + .question-folds { margin-block-start: var(--spacing-2); }
.question-body > .earlier-attempt + .reply-results { margin-block-start: 0; }
.reply-results + .question-folds { margin-block-start: var(--spacing-2); }
.question-folds:has([data-slot="collapsible-trigger"][data-open]) { display: grid; }
.fold-copy { display: grid; gap: var(--spacing-1); padding-block-end: var(--spacing-2); }
.fold-copy dl > div, dl.fold-copy > div { display: grid; grid-template-columns: min(98px, 30%) minmax(0, 560px); column-gap: var(--indent); }
.reply-link { color: inherit; }
.fold-copy dt { color: var(--color-subtext0); font-size: var(--text-small); }
.source-rows > * { min-block-size: 24px; align-content: center; color: var(--color-subtext1); }
.source-rows > :is(a, p) { display: flex; justify-content: space-between; align-items: baseline; gap: var(--spacing-2); overflow-wrap: anywhere; }
.source-action { flex: none; }
.source-location { text-align: end; color: var(--color-subtext0); }
</style>
