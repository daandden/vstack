<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
const { flow } = useReaderState();
import type { StageView } from "~/utils/flow";
import { decisionNumber } from "~/utils/answerHistory";

defineProps<{ a: StageView["assumed"][number]; first: boolean; stage: string }>();
const ask = (id: string) => flow.value!.question.get(id);
</script>

<template>
  <section :id="a.id" class="assumed grid gap-2.5 [overflow-wrap:anywhere]" data-stop>
    <h2 :id="first ? `${stage}-assumed` : undefined"><span class="text-flow-mauve">{{ decisionNumber(a.id) }}</span> <span v-html="inline(a.decision)" /></h2>
    <CorrectedContent :id="a.id" :notice="a">
    <dl class="grid grid-cols-[min(7rem,32%)_minmax(0,1fr)] items-start gap-y-1 [&_dt]:text-small [&_dt]:leading-body [&_dt]:text-flow-subtext">
      <dt>Pick</dt><dd class="ms-0" v-html="inline(a.pick)" />
      <dt>Why</dt><dd class="ms-0" v-html="inline(a.why)" />
      <template v-if="a.reopened_by"><dt>Reopened</dt><dd class="ms-0"><a class="text-flow-toned" :href="`#${a.reopened_by}`" :aria-label="`Reopened in Q${ask(a.reopened_by)?.q}`">In Q{{ ask(a.reopened_by)?.q }}<template v-if="a.stage === ask(a.reopened_by)?.stage">, below</template></a></dd></template>
    </dl>
    </CorrectedContent>
  </section>
</template>
