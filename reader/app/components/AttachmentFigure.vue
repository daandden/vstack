<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
const { flow } = useReaderState();
import type { Attachment } from "~/utils/flow";

const props = defineProps<{ a: Attachment; anchor: string; captionInRow?: boolean }>();
const f = computed(() => flow.value!);
const src = computed(() => `assets/${props.a.file}`);
</script>

<template>
  <ArtifactView v-if="a.type === 'artifact'" :a="a" :runtime="f.runtimes[a.id]" :anchor="anchor" />
  <figure v-else :id="anchor" class="figure attachment grid grid-cols-[minmax(0,1fr)] gap-1.5" :data-type="a.type" :data-availability="a.availability">
    <template v-if="a.availability === 'captured' && (a.type === 'image' || a.type === 'svg' || a.type === 'mermaid')">
      <QuestionFigure :figure="{ id: `${anchor}-visual`, attachment: a.id }" :caption-in-row="captionInRow" />
    </template>
    <VideoFigure v-else-if="a.availability === 'captured' && a.type === 'video'" :key="src" :a="a" :anchor="anchor" :src="src" :caption-in-row="captionInRow" />
    <template v-else>
    <FigureCaption :a="a" :anchor="anchor" />
    <p v-if="a.availability === 'unavailable'" class="flex flex-wrap items-baseline gap-x-3 gap-y-1"><span class="font-semibold">{{ a.type === 'video' ? 'Not captured' : 'Unavailable' }}</span> <span v-html="inline(a.reason ?? '')" /></p>
    <div v-else-if="a.availability === 'external'" class="grid gap-1.5">
      <p class="font-semibold text-flow-subtext">How to run it</p>
      <div class="grid gap-1.5" v-html="prose(a.launch ?? '')" />
      <p v-if="a.url"><a :href="a.url" rel="noreferrer">{{ a.url }}</a></p>
    </div>
    <p v-else class="flex flex-wrap items-baseline gap-x-3 gap-y-1"><a :href="src" :download="a.name" target="_blank" rel="noopener">{{ a.name }}</a> <span class="text-small text-flow-subtext">{{ size(a.size ?? 0) }}</span></p>
    </template>
  </figure>
</template>
