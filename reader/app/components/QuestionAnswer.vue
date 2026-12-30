<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
import { optionLabel, type QuestionView } from "~/utils/flow";

const { q, anchor: anchorProp, showPick, compact } = defineProps<{ q: QuestionView; anchor?: string; showPick?: boolean; compact?: boolean }>();
const anchor = computed(() => anchorProp ?? `${q.id}-reading`);
const { flow } = useReaderState();
const reopened = computed(() => showPick && q.reopens
  ? flow.value?.stages.flatMap(stage => stage.assumed).find(pick => pick.id === q.reopens)
  : undefined);
const summaryDecision = computed(() => {
  if (!reopened.value || !q.decided_in) return;
  for (const stage of flow.value?.stages ?? []) {
    for (const item of stage.items) {
      if (item.type === "close" && item.close.id === q.decided_in)
        return item.close.decisions.find(decision => decision.question === q.id);
    }
  }
});
const answer = computed(() => q.answer);
const response = computed(() => answer.value.response);
const reading = computed(() => answer.value.reading);
const priorReading = computed(() => {
  const prior = answer.value.recorded_reading;
  if (!prior) return;
  const text = prior.outcome === "resolved" ? prior.decision : prior.unresolved;
  return `${text}${/[.!?]$/.test(text) ? "" : "."}`;
});
const pick = computed(() => answer.value.picks?.join(", "));
const automatic = computed(() => response.value?.picks?.join(", "));
const notAsked = {
  "timed-out": "The ask timed out. This is not your answer.",
  cancelled: "The ask was cancelled. This is not your answer.",
  empty: "The ask came back empty. This is not your answer.",
};
const nonAnswer = computed(() => {
  const status = response.value?.status;
  if (!status || status === "answered") return;
  if (status === "headless") return `No one was asked. ${automatic.value} stands in as the recommended answer. This is not your answer.`;
  const ignored = automatic.value ? ` The automatic selection, ${automatic.value}, is ignored.` : "";
  return `${notAsked[status]}${ignored}`;
});
const askedAgain = computed(() => !answer.value.legacy && !q.open && q.asked_again_by.length > 0
  && (!response.value || reading.value?.outcome === "question"));
</script>

<template>
  <div v-if="nonAnswer || pick && showPick || response?.text !== undefined || answer.legacy || reading || q.retired || askedAgain || !q.open && !pick" class="answer" :id="anchor">
    <aside v-if="priorReading && answer.correction" aria-label="Correction notice">
      <dl class="answer-lines">
        <dt>Corrected</dt><dd v-html="inline(answer.correction.reason)" />
        <dt>Old reading</dt><dd class="text-flow-toned"><span v-html="inline(priorReading)" /> No longer current.</dd>
        <dt>Corrected by</dt><dd class="text-flow-toned"><ReaderLink class="correction-link" :href="`#${answer.correction.head.anchor}`">{{ answer.correction.head.title }} <span aria-hidden="true">→</span></ReaderLink></dd>
      </dl>
    </aside>
    <CorrectionNotice v-else :notice="answer" />
    <p v-if="nonAnswer">{{ nonAnswer }}</p>
    <p v-if="askedAgain">This attempt was asked again before an answer was recorded.</p>
    <dl v-if="!compact || !priorReading || !answer.correction" class="answer-lines">
      <template v-if="pick && showPick && !reopened"><dt>Your pick</dt><dd>{{ pick }}</dd></template>
      <template v-if="response?.status === 'answered' && response.text !== undefined">
        <dt>{{ pick ? 'Your note' : 'Your words' }}<template v-if="response.note_on"> on {{ response.note_on }}</template></dt>
        <dd class="verbatim">{{ response.text }}</dd>
      </template>
      <template v-if="answer.legacy">
        <template v-if="answer.legacy.other !== undefined"><dt>Recorded answer</dt><dd class="verbatim">{{ answer.legacy.other }}</dd></template>
        <template v-else><dt>Unanswered</dt><dd>{{ answer.legacy.unanswered || 'No answer was recorded.' }}</dd></template>
        <template v-if="answer.legacy.note"><dt>Recorded note</dt><dd class="verbatim">{{ answer.legacy.note }}</dd></template>
      </template>
      <template v-if="reading?.outcome === 'resolved'">
        <dt class="interpretation">Read as</dt><dd v-html="inline(reading.decision)" />
        <dt>Because</dt><dd v-html="inline(reading.basis)" />
        <template v-if="reading.maps_to"><dt>Matches</dt><dd class="text-flow-toned"><span v-html="inline(optionLabel(q, reading.maps_to))" />, which you did not pick</dd></template>
      </template>
      <template v-else-if="reading && !askedAgain">
        <dt class="interpretation">{{ reading.outcome === 'concern' ? 'Concern' : 'Not a decision' }}</dt>
        <dd><template v-if="!q.asked_again_by.length">Still to ask: </template><span v-html="inline(reading.unresolved)" /></dd>
      </template>
      <template v-if="q.retired"><dt>Why</dt><dd v-html="inline(q.retired.reason)" /></template>
      <template v-if="reopened">
        <dt>Reopens</dt><dd class="text-flow-toned">An agent decision: <ReaderLink class="correction-link" :href="`#${reopened.id}`"><span v-html="inline(reopened.decision)" /></ReaderLink></dd>
      </template>
      <template v-if="summaryDecision">
        <dt>In the summary</dt><dd class="text-flow-toned"><ReaderLink class="correction-link" :href="`#${q.decided_in}`"><span v-html="inline(summaryDecision.current_text)" /></ReaderLink></dd>
      </template>
    </dl>
    <p v-if="!q.open && !response && !answer.legacy && !pick && !q.retired && !askedAgain">No answer was recorded.</p>
  </div>
</template>

<style scoped>
.answer { display: grid; gap: var(--spacing-1); min-inline-size: 0; color: var(--color-subtext1); overflow-wrap: anywhere; }
.answer-lines { display: grid; grid-template-columns: min(7rem, 32%) minmax(0, 1fr); align-items: start; row-gap: var(--spacing-1); }
.answer-lines:empty { display: none; }
.answer-lines > dt { font-size: var(--text-small); line-height: var(--leading-body); color: var(--color-subtext0); }
.answer-lines > dd { margin: 0; }
.answer-lines > dd:not(.text-flow-toned) { color: var(--color-text); }
.correction-link { color: inherit; }
.answer-lines > dd.verbatim { color: var(--color-yellow-text); white-space: pre-wrap; }
.answer-lines > dt.interpretation { color: var(--color-teal-text); }
</style>
