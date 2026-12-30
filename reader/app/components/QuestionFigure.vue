<script setup lang="ts">
import { VISUAL_KINDS } from "#flow/fields.ts";
import type { Figure } from "#flow/model.ts";
import { useReaderState } from "~/composables/reader";

const { figure, captionInRow, note } = defineProps<{ figure: Figure; captionInRow?: boolean; note?: string }>();
const { flow } = useReaderState();
const attachment = computed(() => "attachment" in figure ? flow.value!.attachments.find(a => a.id === figure.attachment) : undefined);
const title = computed(() => attachment.value ? withoutQuestionNumber(attachment.value.caption) : figure.kind ? VISUAL_KINDS[figure.kind] : "Historical figure");
const figures = computed(() => [figure]);
const captionSource = computed(() => attachment.value?.type === "mermaid" && (note || attachment.value.narrow) && !note?.includes("]("));
</script>

<template>
  <EnlargeFigure :title="title" :caption-in-row="captionInRow" :note="note" :large="!!attachment?.narrow">
    <template v-if="captionSource" #caption>
      <FigureSource :a="attachment" :id="`${figure.id}-source`">{{ title }}<template v-if="note">{{ " " }}<span v-html="inline(note)" /></template></FigureSource>
    </template>
    <template #media="{ enlarged }">
      <FigureList :figures="figures" :part="enlarged ? 'enlarged' : 'inline'" />
    </template>
    <template v-if="attachment?.description && !(captionSource && note)" #description>
      <div v-html="prose(attachment.description)" />
    </template>
    <template v-if="!captionSource" #source><FigureList :figures="figures" part="source" /></template>
  </EnlargeFigure>
</template>
