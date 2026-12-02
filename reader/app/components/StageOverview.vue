<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
const { flow } = useReaderState();
import { questionOutcome } from "~/utils/flow";

const f = computed(() => flow.value!);
const label = (id: string) => f.value.stage.get(id)?.label ?? id;
</script>

<template>
  <ol v-if="f.stages.length" id="overview-stages" class="stages grid gap-2 ps-0 list-none" data-stop aria-label="Stages">
    <li v-for="st in f.stages" :id="`overview-${st.id}`" :key="st.id" class="stage grid gap-1 pbe-2 border-be border-flow-line" :data-state="st.state">
      <h3><a :href="`#${st.id}`">{{ st.label }}</a> <span class="quiet"><span class="font-semibold text-flow-state">{{ STATE_LABELS[st.state] }}</span> · {{ f.waiting.byStage.get(st.id)?.count ?? 0 }} open · {{ st.skill }}</span></h3>
      <p v-if="st.parent" class="quiet">Parent <a :href="`#${st.parent}`">{{ label(st.parent) }}</a></p>
      <p v-if="st.children.length" class="quiet">Continued in <template v-for="(id, i) in st.children" :key="id">{{ i ? ", " : "" }}<a :href="`#${id}`">{{ label(id) }}</a></template></p>
      <ul v-if="st.asked.length" class="bullets">
        <li v-for="q in st.asked" :key="q.id"><a :href="`#${q.id}`">Q{{ q.q }}</a> <span v-html="inline(q.title)" /> <span :class="questionOutcome(q).cls" v-html="questionOutcome(q).html" /></li>
      </ul>
    </li>
  </ol>
  <p v-else class="quiet">No Stage yet.</p>
</template>
