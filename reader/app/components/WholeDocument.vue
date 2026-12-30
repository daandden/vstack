<script setup lang="ts">
import type { openedDocument } from "~/utils/document";

const { opened } = defineProps<{ opened: NonNullable<ReturnType<typeof openedDocument>> }>();
const whole = computed(() => opened.page.whole!);
</script>

<template>
  <article :id="whole.id" class="whole-document document reader-card" :aria-labelledby="`${whole.id}-title`" data-stop>
    <DocumentMeta :page="opened.page"><ReaderLink :href="`#${opened.r.id}`" data-document-back>← {{ whole.back }}</ReaderLink></DocumentMeta>
    <h2 :id="`${whole.id}-title`" v-html="inline(opened.version.title)" />
    <p v-if="opened.page.replacedBy" class="replaced"><span class="state-dot" aria-hidden="true" /><strong>Do not use this version.</strong> The {{ opened.page.replacedBy }} replaced it. <ReaderLink :href="`#${opened.r.id}-whole`">Read the {{ opened.page.replacedBy }}</ReaderLink></p>
    <CorrectionNotice :notice="opened.r" />
    <div v-if="opened.page.summary" class="grid gap-2" v-html="opened.page.summary" />
    <ResultChanges v-if="opened.page.replacedBy" :key="opened.version.anchor" :r="opened.r" :from="opened.version.changed" />
    <DocumentReading :r="opened.version" :page="opened.page" />
  </article>
</template>

<style scoped>
.whole-document { --doc-lead: 14px; }
.replaced { --state: var(--color-red); }
.replaced > .state-dot { margin-inline-end: 1ch; vertical-align: 2px; }
</style>
