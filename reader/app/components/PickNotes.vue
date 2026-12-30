<script setup lang="ts">
import type { pickNotes } from "~/utils/answerHistory";

const { notes, owner, source } = defineProps<{
  notes: NonNullable<ReturnType<typeof pickNotes>>;
  owner: string;
  source?: { id?: string; label: string };
}>();
</script>

<template>
  <div v-for="(note, i) in notes" :key="i" class="pick-note">
    <p v-if="source" class="words">You wrote in <ReaderLink v-if="source.id" :href="`#${source.id}`">{{ source.label }}</ReaderLink><template v-else>{{ source.label }}</template>{{ note.option ? ` on ${note.option}` : '' }}: “{{ note.text }}”</p>
    <p v-else class="words">You wrote{{ note.option ? ` on ${note.option}` : '' }}: “{{ note.text }}”</p>
    <AttachmentFigure v-for="(image, index) in note.images" :key="image.id" :a="image" :anchor="`${owner}-note-${i}-${index}`" />
    <p v-if="note.reading" class="interpretation"><strong>The agent reads this as:</strong> <span v-html="inline(note.reading)" /></p>
  </div>
</template>

<style scoped>
.pick-note { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
.pick-note > p { padding-inline-start: var(--spacing-3); border-inline-start: 2px solid var(--color-yellow); }
.words { color: var(--color-yellow-text); white-space: pre-wrap; }
.pick-note > .interpretation { border-color: var(--color-teal); }
.interpretation strong { color: var(--color-teal-text); font-weight: var(--font-weight-semibold); }
</style>
