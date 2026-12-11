<script setup lang="ts">
import { useReaderState } from "~/composables/reader";
const { flow } = useReaderState();
import type { Attachment } from "~/utils/flow";

const props = defineProps<{ a: Attachment; anchor: string; captionInRow?: boolean }>();
const f = computed(() => flow.value!);
const src = computed(() => `assets/${props.a.file}`);

const video = ref<HTMLVideoElement>();
const duration = shallowRef<string>();
function updateDuration(el: HTMLVideoElement) {
  if (!Number.isFinite(el.duration)) return;
  const seconds = Math.floor(el.duration);
  duration.value = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
onMounted(() => {
  const v = video.value;
  if (!v) return;
  const key = `flow-page:playback:${f.value.flow.id}:${src.value}`;
  const get = () => { try { return Number(localStorage.getItem(key)); } catch { return 0; } };
  const set = (t: number | null) => { try { if (t === null) localStorage.removeItem(key); else localStorage.setItem(key, String(t)); } catch {} };
  const resume = () => {
    const t = get();
    if (t > 0 && t < v.duration) v.currentTime = t;
  };
  if (v.readyState >= 1) {
    updateDuration(v);
    resume();
  } else v.addEventListener("loadedmetadata", resume, { once: true });
  let saved = 0;
  v.addEventListener("timeupdate", () => {
    if (Math.abs(v.currentTime - saved) < 1) return;
    saved = v.currentTime;
    set(saved);
  });
  v.addEventListener("pause", () => set(v.currentTime));
  v.addEventListener("ended", () => set(null));
});
</script>

<template>
  <ArtifactView v-if="a.type === 'artifact'" :a="a" :runtime="f.runtimes[a.id]" :anchor="anchor" />
  <figure v-else :id="anchor" class="figure attachment grid grid-cols-[minmax(0,1fr)] gap-1.5" :data-type="a.type" :data-availability="a.availability">
    <template v-if="a.availability === 'captured' && (a.type === 'image' || a.type === 'svg' || a.type === 'mermaid')">
      <QuestionFigure :figure="{ id: `${anchor}-visual`, attachment: a.id }" :caption-in-row="captionInRow" />
    </template>
    <template v-else>
    <FigureCaption v-if="!(captionInRow && a.type === 'video')" :a="a" :anchor="anchor" />
    <p v-if="a.availability === 'unavailable'" class="flex flex-wrap items-baseline gap-x-3 gap-y-1"><span class="font-semibold">{{ a.type === 'video' ? 'Not captured' : 'Unavailable' }}</span> <span v-html="inline(a.reason ?? '')" /></p>
    <div v-else-if="a.availability === 'external'" class="grid gap-1.5">
      <p class="font-semibold text-flow-subtext">How to run it</p>
      <div class="grid gap-1.5" v-html="prose(a.launch ?? '')" />
      <p v-if="a.url"><a :href="a.url" rel="noreferrer">{{ a.url }}</a></p>
    </div>
    <template v-else-if="a.type === 'video'">
      <span v-if="captionInRow && duration" class="video-duration meta">{{ duration }}</span>
      <video ref="video" class="max-w-full justify-self-start rounded bg-flow-accented" :src="src" controls preload="metadata" :aria-label="a.caption" @loadedmetadata="updateDuration($event.currentTarget as HTMLVideoElement)" />
      <div v-if="captionInRow && a.description" class="grid gap-1.5 text-flow-toned" v-html="prose(a.description)" />
      <FigureSource v-if="captionInRow" :id="`${anchor}-source`" :a="a" />
    </template>
    <p v-else class="flex flex-wrap items-baseline gap-x-3 gap-y-1"><a :href="src" :download="a.name" target="_blank" rel="noopener">{{ a.name }}</a> <span class="text-small text-flow-subtext">{{ size(a.size ?? 0) }}</span></p>
    </template>
  </figure>
</template>

<style scoped>
.video-duration { position: absolute; inset-block-start: 0; inset-inline-end: 0; min-block-size: var(--spacing-control); align-items: center; color: var(--color-subtext0); }
</style>
