<script setup lang="ts">
import { ASK_REASONS } from "#flow/fields.ts";
import { useReaderState } from "~/composables/reader";
import { readingAge, useReadingClock } from "~/composables/reading-clock";
import { askLabel, optionLabel, questionOutcome, sourceText, type QuestionView } from "~/utils/flow";

const { flow } = useReaderState();

const props = defineProps<{ q: QuestionView }>();
const f = computed(() => flow.value!);
const st = computed(() => f.value.stage.get(props.q.stage)!);
const clock = useReadingClock();
const wait = computed(() => {
  if (!props.q.open) return;
  const round = f.value.rounds.get(props.q.round);
  if (!round) return "waiting";
  const age = readingAge(Date.parse(round.time), clock.value);
  if (!age) return "waiting";
  if (age === "just now") return "waiting just now";
  return `waiting ${age.replace(/ ago$/, "").replace(/ minutes?$/, " min").replace(/ hours?$/, " h").replace(/ days?$/, " d")}`;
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
const label = (letter: string) => optionLabel(props.q, letter);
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
const optionLetter = (index: number) => String.fromCharCode(65 + index);
const titleOf = (label: string) => label.replace(/^[A-Z]\.\s+/, "");
const todayLetter = computed(() => {
  if (props.q.brief?.no_as_today) return;
  const index = props.q.options.findIndex(option => option.as_today);
  if (index >= 0) return optionLetter(index);
});
const decidingKinds = new Set(["option-diagram", "before-after", "comparison-table", "data-chart", "scenario"]);
const visuals = computed(() => {
  const figures = props.q.figures ?? [];
  const modern = !!(todayLetter.value || props.q.brief?.no_as_today);
  const deciding = figures.find(fig => modern ? fig.kind && decidingKinds.has(fig.kind) : fig.kind !== "option-preview");
  return { deciding, additional: figures.filter(fig => fig !== deciding) };
});
const sources = computed(() => [...new Set(props.q.today?.map(fact => fact.source))]);
const sourceCount = computed(() => Number(!!st.value.background) + topics.value.length + props.q.result_links.length + sources.value.length);
const hasWhy = computed(() => askReason.value || props.q.brief?.evidence_checked || props.q.brief?.asked_again_because);

type Line = { label: string; html: string };
const NOT_ASKED: Record<string, string> = {
  "timed-out": "The ask timed out. This is not your answer.",
  cancelled: "The ask was cancelled. This is not your answer.",
  empty: "The ask came back empty. This is not your answer.",
};
const NOT_DECIDED: Record<string, string> = { question: "Question", concern: "Concern", ambiguous: "Not settled" };
const lines = computed(() => {
  const a = props.q.answer;
  const out: Line[] = [];
  if (a.legacy) {
    if (a.legacy.other !== undefined) out.push({ label: "Recorded", html: inline(a.legacy.other) });
    else out.push({ label: "Unanswered", html: inline(a.legacy.unanswered || "No answer was recorded.") });
    if (a.legacy.note) out.push({ label: "Note", html: inline(a.legacy.note) });
  }
  const r = a.response;
  if (r) {
    const on = r.note_on ? ` on ${r.note_on}` : "";
    if (r.status === "answered" && r.text !== undefined) out.push({ label: a.picks ? `Note${on}` : r.note_on ? `Words${on}` : "Your words", html: inline(r.text) });
    if (r.status === "headless") out.push({ label: "Headless", html: `No one was asked; ${inline(r.picks!.map(label).join(", "))} stands in as the recommended answer. This is not your answer.` });
    else if (r.status !== "answered") out.push({ label: "Unanswered", html: `${NOT_ASKED[r.status]}${r.picks ? ` The automatic selection, ${inline(r.picks.map(label).join(", "))}, is ignored.` : ""}` });
  }
  const rd = a.reading;
  if (rd?.outcome === "resolved") {
    out.push({ label: "Read as", html: inline(rd.decision) });
    out.push({ label: "Because", html: inline(rd.basis) });
    if (rd.maps_to) out.push({ label: "Matches", html: `${inline(label(rd.maps_to))}, which you did not pick` });
  } else if (rd) {
    out.push({ label: NOT_DECIDED[rd.outcome]!, html: "Not a decision." });
    out.push({ label: props.q.asked_again_by.length ? "Unresolved at this attempt" : "Still to ask", html: inline(rd.unresolved) });
  }
  if (props.q.retired) out.push({ label: "Retired", html: inline(props.q.retired.reason) });
  if (!out.length && !a.picks && !props.q.open) {
    if (props.q.asked_again_by.length) out.push({ label: "Re-asked", html: "This attempt was asked again before an answer was recorded." });
    else out.push({ label: "Not answered", html: "No answer was recorded." });
  }
  return out;
});
</script>

<template>
  <div class="question-body">
    <header class="question-head">
      <section aria-label="Current outcome" class="question-meta" :data-state="q.open ? 'waiting' : q.answer.state">
        <span class="state-dot" aria-hidden="true" />
        <span>Q{{ q.q }}</span>
        <template v-if="q.open"><span aria-hidden="true">·</span><span>{{ wait }}</span></template>
        <template v-else><span aria-hidden="true">·</span><span v-html="outcome.html" /><span v-if="outcome.previous" v-html="outcome.previous.html" /></template>
        <template v-if="attempt"><span aria-hidden="true">·</span><span>{{ attempt }}</span></template>
        <template v-if="q.bigger"><span aria-hidden="true">·</span><span>bigger decision, take your time</span></template>
        <template v-if="latestAttempt">
          <a :href="`#${latestAttempt.id}`">Latest attempt: {{ askLabel(f, latestAttempt.id) }}{{ askedIn(latestAttempt.id) }} <span aria-hidden="true">→</span></a>
          <span v-if="latestOutcome" v-html="latestOutcome.html" />
        </template>
      </section>
      <h2 class="question-title">{{ q.title }}</h2>
      <div class="grid gap-1" v-html="prose(q.description)" />
      <p v-if="q.example" v-html="inline(q.example)" />
    </header>
    <div v-if="q.context.correction || q.context.corrects.length" :id="`${q.id}-context`"><CorrectionNotice :notice="q.context" /></div>
    <QuestionFigure v-if="visuals.deciding" :figure="visuals.deciding"
      :today-letter="visuals.deciding.kind === 'option-diagram' ? todayLetter : undefined" />
    <ol :id="`${q.id}-choices`" aria-label="Choices" class="choices">
      <li v-for="(o, index) in q.options" :key="o.label" class="choice" :data-recommended="o.recommended ? '' : undefined" :data-picked="picks.has(o.label) ? '' : undefined">
        <span class="choice-key" aria-hidden="true">{{ optionLetter(index) }}</span>
        <div>
          <h3 class="choice-label">
            <span v-html="inline(titleOf(o.label))" />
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
      <span v-if="q.open" class="picker-hint">Answer in the omp picker</span>
    </p>
    <p v-if="earlierAttempts.length || reopened || q.decided_in" class="meta">
      <a v-for="id in earlierAttempts" :key="id" :href="`#${id}`">Q{{ ask(id)?.q }}{{ askedIn(id) }}, asked again <span aria-hidden="true">→</span></a>
      <a v-if="reopened" :href="`#${reopened.id}`">Reopens an Assumed pick: <span v-html="inline(reopened.decision)" /> <span aria-hidden="true">→</span></a>
      <a v-if="q.decided_in" :href="`#${q.decided_in}`">Decision in the summary <span aria-hidden="true">→</span></a>
    </p>
    <div v-if="lines.length || q.answer.correction || q.answer.corrects.length || q.answer.recorded_reading" class="grid gap-4 pbs-1.5">
      <section v-if="q.answer.correction || q.answer.corrects.length || q.answer.recorded_reading" :id="`${q.id}-reading`" class="grid gap-1.5">
        <CorrectionNotice :notice="q.answer" />
        <details v-if="q.answer.recorded_reading" :id="`${q.id}-recorded-reading`">
          <summary>Original agent reading, no longer current</summary>
          <template v-if="q.answer.recorded_reading.outcome === 'resolved'">
            <p v-html="inline(q.answer.recorded_reading.decision)" />
            <p v-html="inline(q.answer.recorded_reading.basis)" />
          </template>
          <p v-else v-html="inline(q.answer.recorded_reading.unresolved)" />
        </details>
      </section>
      <div v-if="lines.length" class="answer grid grid-cols-[12ch_minmax(0,1fr)] gap-x-3 gap-y-1 rounded border border-flow-border px-3 py-2">
        <p v-for="(l, i) in lines" :key="i" class="col-span-full grid grid-cols-subgrid"><span class="font-semibold">{{ l.label }}</span><span v-html="l.html" /></p>
      </div>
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
            <div v-for="t in q.terms" :key="t.term"><dt>Term</dt><dd><span v-html="inline(t.term)" />: <span v-html="inline(t.text)" /></dd></div>
          </dl>
          <EarlierAttempt v-if="earlier" :id="`${q.id}-earlier-attempt`" :question="earlier" :label="`Q${earlier.q}${askedIn(earlier.id)}`" />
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
          <a v-if="st.background" :href="`#${st.background.id}`"><span>Background: <span v-html="inline(st.background.title)" /></span><span aria-hidden="true">→</span></a>
          <a v-for="t in topics" :key="t.id" :href="`#${t.id}`"><span>Topic: <span v-html="inline(t.title)" /></span><span aria-hidden="true">→</span></a>
          <a v-for="link in q.result_links" :key="link.id" :href="`#${link.anchor}`">
            <span><span v-html="inline(link.title)" /> <span v-if="link.entry" class="entry-id">{{ link.entry }}</span></span><span aria-hidden="true">→</span>
          </a>
          <p v-for="ref in sources" :key="ref" v-html="inline(sourceText(f, ref))" />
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
.choice p { max-inline-size: 720px; }
.choices + .why-line { margin-block-start: 0; }
.why-line { display: flex; align-items: flex-start; gap: var(--indent); padding-block: var(--spacing-2); }
.why-label { flex: none; font-size: var(--text-small); }
.question-footer { padding-block-start: var(--spacing-2); }
.footer-undo { display: inline-flex; align-items: center; gap: 6px; }
.footer-next { color: var(--color-subtext0); }
.footer-next > [aria-hidden] { color: var(--color-overlay0); }
.picker-hint { margin-inline-start: auto; }
.question-folds { display: flex; flex-wrap: wrap; gap: 0 var(--indent); }
.question-footer + .question-folds { margin-block-start: var(--spacing-2); }
.question-folds:has([data-slot="collapsible-trigger"][data-open]) { display: grid; }
.fold-copy { display: grid; gap: var(--spacing-1); padding-block-end: var(--spacing-2); }
.fold-copy dl > div, dl.fold-copy > div { display: grid; grid-template-columns: min(98px, 30%) minmax(0, 560px); column-gap: var(--indent); }
.fold-copy dt { color: var(--color-subtext0); font-size: var(--text-small); }
.source-rows > * { min-block-size: 24px; align-content: center; color: var(--color-subtext1); }
.source-rows > a { display: flex; justify-content: space-between; align-items: center; gap: var(--spacing-2); }
</style>
