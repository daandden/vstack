<script setup lang="ts">
import { VISUAL_KINDS } from "#flow/fields.ts";
import type { Figure } from "#flow/model.ts";
import { useReaderState } from "~/composables/reader";

const { figure, todayLetter, captionInRow } = defineProps<{ figure: Figure; todayLetter?: string; captionInRow?: boolean }>();
const { flow } = useReaderState();
const attachment = computed(() => "attachment" in figure ? flow.value!.attachments.find(a => a.id === figure.attachment) : undefined);
const title = computed(() => attachment.value ? withoutQuestionNumber(attachment.value.caption) : figure.kind ? VISUAL_KINDS[figure.kind] : "Historical figure");
const figures = computed(() => [figure]);
</script>

<template>
  <EnlargeFigure :title="title" :caption-in-row="captionInRow">
    <template #media="{ enlarged }">
      <FigureList :figures="figures" :part="enlarged ? 'enlarged' : 'inline'" :today-letter="todayLetter" />
    </template>
    <template v-if="attachment?.description" #description>
      <div v-html="prose(attachment.description)" />
    </template>
    <template #source><FigureList :figures="figures" part="source" /></template>
  </EnlargeFigure>
</template>
