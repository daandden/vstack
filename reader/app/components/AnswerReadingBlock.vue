<script setup lang="ts">
import type { StageView } from "~/utils/flow";
import { useReaderState } from "~/composables/reader";
const { flow } = useReaderState();

const props = defineProps<{ note: StageView["readings"][number] }>();
const question = computed(() => flow.value!.question.get(props.note.question));
</script>

<template>
  <section :id="note.id" class="grid gap-2.5" data-stop>
    <h2>Answer reading for <a :href="`#${note.question}`">Q{{ question?.q }}</a></h2>
    <CorrectedContent :id="note.id" :notice="note">
    <p class="quiet">Agent interpretation, not a new user answer.</p>
    <template v-if="note.reading.outcome === 'resolved'">
      <p v-html="inline(note.reading.decision)" />
      <p v-html="inline(note.reading.basis)" />
    </template>
    <template v-else>
      <p>Unresolved. This reading does not authorize work.</p>
      <p v-html="inline(note.reading.unresolved)" />
    </template>
    </CorrectedContent>
  </section>
</template>
