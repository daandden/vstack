<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
import { readingAge, useReadingClock } from "~/composables/reading-clock";
import type { QuestionView } from "~/utils/flow";
import { questionFor } from "~/utils/question";

const { q, inRow } = defineProps<{ q: QuestionView; inRow?: boolean }>();
const { flow } = useReaderState();
const page = computed(() => questionFor(flow.value!, q));
const clock = useReadingClock();
const pickedAt = computed(() => {
  const { picks, time } = q.answer;
  if (!picks || !time || q.asked_again_by.length) return;
  return readingAge(Date.parse(time), clock.value) === "just now" ? "just now" : shortReadingTime(time);
});
</script>

<template>
  <div class="question-body" :class="{ 'in-row': inRow }">
    <section v-if="!inRow" aria-label="Current outcome" class="meta question-meta" :data-state="q.open ? 'waiting' : q.answer.state">
      <span>{{ page.number }}</span>
      <template v-if="page.outcome">
        <span aria-hidden="true">·</span><span v-html="page.outcome.html" /><span v-if="page.outcome.previous" v-html="page.outcome.previous.html" />
        <template v-if="pickedAt"><span aria-hidden="true">·</span><time :datetime="q.answer.time">{{ pickedAt }}</time></template>
      </template>
      <template v-if="q.bigger"><span aria-hidden="true">·</span><span>bigger decision, take your time</span></template>
      <template v-if="page.latest">
        <a :href="`#${page.latest.id}`">Latest attempt: {{ page.latest.label }} <span aria-hidden="true">→</span></a>
        <span v-html="page.latest.outcome.html" />
      </template>
      <QuestionRound :id="q.id" />
    </section>
    <h2 v-if="!inRow" class="question-title">{{ q.title }}</h2>
    <div :id="`${q.id}-context`" class="explanation" tabindex="-1">
      <CorrectedContent :id="`${q.id}-context`" :notice="q.context">
        <div class="explanation" v-html="page.explanation" />
        <p v-if="q.example && !page.exampleAfterAnswer" v-html="inline(q.example)" />
      </CorrectedContent>
    </div>
    <PickNotes v-if="page.notes" :notes="page.notes" :owner="q.id" />
    <template v-if="page.reopened?.source">
      <PickNotes :notes="page.reopened.source.notes" :source="page.reopened.source" :owner="`${q.id}-source`" />
      <p>{{ page.reopened.lead }} <ReaderLink class="decision" :href="`#${page.reopened.decision.id}`" :aria-label="`Reopens an Assumed pick: ${page.reopened.decision.decision}`"><span v-html="inlineLinkLabel(page.reopened.pick!)" /></ReaderLink> <template v-if="page.reopened.source.id">Your answer to <ReaderLink class="decision" :href="`#${page.reopened.source.id}`" :aria-label="`Open the answer to ${page.reopened.source.label}`">{{ page.reopened.source.label }}</ReaderLink> opens</template><template v-else>Your message opens</template> that choice again.</p>
    </template>
    <EarlierAttempt v-for="attempt in page.previous" :key="attempt.question.id" :owner="q.id" :attempt="attempt" />
    <p v-if="q.example && page.exampleAfterAnswer" v-html="inline(q.example)" />
    <ul v-if="page.facts.length" class="facts">
      <li v-for="fact in page.facts" :key="fact.text"><strong v-if="fact.lead" v-html="inline(fact.lead)" /><span v-html="inline(fact.text)" /></li>
    </ul>
    <p v-for="term in q.terms" :key="term.term"><strong v-html="inline(term.term)" />: <span v-html="inline(term.text)" /></p>
    <div v-if="page.links.length" class="references">
      <a v-for="link in page.links" :key="link.anchor" :href="`#${link.anchor}`"><span v-html="inlineLinkLabel(link.title)" /><template v-if="link.entry">{{ " " }}{{ link.entry }}</template></a>
    </div>
    <QuestionFigures :groups="page.figures" />
    <QuestionTable v-if="page.table" :table="page.table" />
    <QuestionOptions :id="`${q.id}-choices`" :options="page.options" />
    <p v-if="page.noRecommendation"><strong>No recommendation</strong> <span v-html="inline(page.noRecommendation)" /></p>
    <p v-if="page.otherAttempts.length || page.prompted || page.reopened && !page.reopened.source || q.decided_in" class="meta">
      <ReaderLink v-for="next in page.prompted" :key="next.id" :href="`#${next.id}`">Your answer led to {{ next.label }}</ReaderLink>
      <a v-for="attempt in page.otherAttempts" :key="attempt.id" :href="`#${attempt.id}`">{{ attempt.label }}, asked again <span aria-hidden="true">→</span></a>
      <a v-if="page.reopened && !page.reopened.source" :href="`#${page.reopened.decision.id}`">Reopens an Assumed pick: <span v-html="inline(page.reopened.decision.decision)" /> <span aria-hidden="true">→</span></a>
      <a v-if="q.decided_in" :href="`#${q.decided_in}`">Decision in the summary <span aria-hidden="true">→</span></a>
    </p>
    <QuestionAnswer :q="q" />
  </div>
</template>

<style scoped>
.question-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; overflow-wrap: anywhere; text-wrap: wrap; }
.in-row { gap: var(--spacing-2); }
.decision { color: inherit; }
.question-meta { color: var(--color-subtext0); }
.question-title { font-weight: var(--font-weight-bold); text-wrap: pretty; }
.explanation { display: grid; gap: var(--spacing-2); }
.question-body :deep(code) { padding-inline: var(--spacing-1); font: inherit; }
.question-body :deep(img) { border-radius: 6px; }
.explanation :deep(strong), .facts strong { font-weight: var(--font-weight-semibold); }
.facts { display: grid; gap: var(--spacing-1); padding-inline-start: var(--indent); list-style: disc; }
.facts li::marker { color: var(--color-subtext0); }
.references { display: flex; flex-wrap: wrap; gap: var(--spacing-1) var(--indent); }
.references a { color: var(--color-blue); }
</style>
