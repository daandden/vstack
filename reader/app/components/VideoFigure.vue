<script setup lang="ts">
import { useLocalStorage } from "@vueuse/core";
import { useReaderState } from "~/composables/reader";
import type { Attachment } from "~/utils/flow";

const { a, anchor, src, captionInRow } = defineProps<{ a: Attachment; anchor: string; src: string; captionInRow?: boolean }>();
const { flow } = useReaderState();
const preview = useTemplateRef<HTMLVideoElement>('preview');
const duration = shallowRef('');
const position = useLocalStorage(`flow-page:playback:${flow.value!.flow.id}:${src}`, 0, { initOnMounted: true, writeDefaults: false });
function readDuration() {
  const seconds = Math.floor(preview.value!.duration);
  if (Number.isFinite(seconds)) duration.value = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
onMounted(readDuration);
function resume(video: HTMLVideoElement) {
  if (position.value > 0 && position.value < video.duration) video.currentTime = position.value;
}
function remember(video: HTMLVideoElement) {
  if (video.ended) position.value = 0;
  else if (video.paused || Math.abs(position.value - video.currentTime) >= 1) position.value = video.currentTime;
}
</script>

<template>
  <EnlargeFigure :title="a.caption" :caption-in-row="captionInRow">
    <template #media>
      <video ref="preview" class="preview" :src="src" aria-hidden="true" muted playsinline preload="metadata" @loadedmetadata="readDuration" />
      <span class="duration">▶ {{ duration }}</span>
    </template>
    <template #player>
      <video class="player" :src="src" :aria-label="a.caption" controls autoplay playsinline
        @loadedmetadata="resume($event.currentTarget as HTMLVideoElement)" @timeupdate="remember($event.currentTarget as HTMLVideoElement)"
        @pause="remember($event.currentTarget as HTMLVideoElement)" @ended="position = 0" />
    </template>
    <template v-if="a.description" #description><div v-html="prose(a.description)" /></template>
    <template #source><FigureSource :id="`${anchor}-source`" :a="a" /></template>
  </EnlargeFigure>
</template>

<style scoped>
.preview, .duration { grid-area: 1 / 1; }
.preview { inline-size: 100%; border-radius: 6px; filter: brightness(0.55); }
.duration { z-index: 1; place-self: center; color: oklch(100% 0 none); font-size: var(--text-title); }
.player { inline-size: 100%; max-block-size: 75dvh; }
</style>
