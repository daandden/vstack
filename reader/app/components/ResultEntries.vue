<script setup lang="ts">
import type { Figure } from "#flow/model.ts";
import type { ResultView } from "~/utils/flow";

const props = defineProps<{ r: ResultView }>();
const shown = computed(() => new Map(props.r.shown.map((a) => [a.id, a])));
const str = (v: unknown) => v as string;
const figures = (v: unknown) => v as Figure[] | undefined;
const attachments = (v: unknown) => ((v as string[] | undefined) ?? []).map((id) => shown.value.get(id)).filter((a) => a !== undefined);
</script>

<template>
  <ResultTable v-if="r.shape === 'table'" :r="r" />
  <ol v-else-if="r.shape === 'code'" class="grid list-none gap-3 ps-0">
    <CodeEntry v-for="e in r.entries" :key="e.anchor" :e="e" />
  </ol>
  <div v-else-if="r.shape === 'timeline'">
    <ReaderFold v-for="(e,i) in r.entries" :id="`${e.anchor}-row`" :toggle-id="e.anchor" :key="e.anchor" :label="`${i + 1}  ${str(e.title)}${e.time ? ` · ${eventTime(str(e.time))}` : ''}`" :count="OUTCOME_LABELS[str(e.outcome)]" :state="str(e.outcome)" reveal-on-link>
      <CorrectedContent :id="e.anchor" :notice="e">
      <p v-if="!e.time" class="quiet">Time not recorded</p>
      <div v-if="e.detail" class="grid gap-1.5" v-html="prose(str(e.detail))" />
      <dl v-if="e.evidence" class="grid grid-cols-[fit-content(12rem)_1fr] items-baseline gap-x-4 gap-y-1 [&_dt]:text-small [&_dt]:font-semibold [&_dt]:text-flow-toned [&_dd]:ms-0"><dt>Evidence</dt><dd v-html="inline(str(e.evidence))" /></dl>
      <div v-if="attachments(e.attachments).length" class="grid gap-2.5">
        <AttachmentFigure v-for="a in attachments(e.attachments)" :key="a.id" :a="a" :anchor="`${e.anchor}-${a.id}`" />
      </div>
      <EntryAsks :questions="e.questions" />
      </CorrectedContent>
    </ReaderFold>
  </div>
  <div v-else-if="r.shape === 'ledger'">
    <ReaderFold v-for="e in r.entries" :id="`${e.anchor}-row`" :toggle-id="e.anchor" :key="e.anchor" :label="`${entryTag(r.shape, e.id)}  ${str(e.claim)}`" :count="CLAIM_LABELS[str(e.status)]" :state="str(e.status)" reveal-on-link>
      <CorrectedContent :id="e.anchor" :notice="e">
      <dl class="grid grid-cols-[fit-content(12rem)_1fr] items-baseline gap-x-4 gap-y-1 [&_dt]:text-small [&_dt]:font-semibold [&_dt]:text-flow-toned [&_dd]:ms-0">
        <dt>Evidence</dt><dd v-html="inline(str(e.evidence))" />
        <dt>Missing proof</dt><dd v-html="inline(str(e.missing_proof))" />
        <dt>Consequence</dt><dd v-html="inline(str(e.consequence))" />
      </dl>
      <EntryAsks :questions="e.questions" />
      </CorrectedContent>
    </ReaderFold>
  </div>
  <div v-else>
    <ReaderFold v-for="e in r.entries" :id="`${e.anchor}-row`" :toggle-id="e.anchor" :key="e.anchor" :label="`${entryTag(r.shape, e.id)}  ${str(e.title)}`" :count="e.blocking ? 'blocking' : 'suggested'" :state="e.blocking ? 'blocked' : 'suggested'" reveal-on-link>
      <CorrectedContent :id="e.anchor" :notice="e">
      <p class="text-small font-semibold" :class="e.blocking ? 'text-flow-red' : 'text-flow-subtext'"><span v-html="inline(str(e.label))" /> ({{ e.blocking ? "blocking" : "non-blocking" }})</p>
      <dl class="grid grid-cols-[fit-content(12rem)_1fr] items-baseline gap-x-4 gap-y-1 [&_dt]:text-small [&_dt]:font-semibold [&_dt]:text-flow-toned [&_dd]:ms-0">
        <dt>Impact</dt><dd v-html="inline(str(e.impact))" />
        <dt>Action</dt><dd v-html="inline(str(e.action))" />
        <template v-if="r.shape === 'review'">
          <dt>Axis</dt><dd>{{ AXIS_LABELS[str(e.axis)] }}</dd>
          <dt>Location</dt><dd v-html="inline(str(e.location))" />
        </template>
      </dl>
      <p :id="`${e.anchor}-evidence`"><span class="label">Evidence</span> <span v-html="inline(str(e.evidence))" /></p>
      <FigureList :figures="figures(e.figures)" />
      <EntryAsks :questions="e.questions" />
      </CorrectedContent>
    </ReaderFold>
  </div>
</template>
