<script setup lang="ts">
import type { openedDocument } from "~/utils/document";

const { opened } = defineProps<{ opened: NonNullable<ReturnType<typeof openedDocument>> }>();
const whole = computed(() => opened.page.whole!);
const asText = computed(() => readsAsText(opened.version));
</script>

<template>
  <article :id="asText ? whole.id : undefined" class="whole-document document reader-card" :aria-labelledby="`${whole.id}-title`" :data-stop="asText ? '' : undefined">
    <DocumentMeta :page="opened.page"><ReaderLink :href="`#${opened.r.id}`" data-document-back>← {{ whole.back }}</ReaderLink></DocumentMeta>
    <h2 v-if="asText" :id="`${whole.id}-title`" v-html="inline(opened.version.title)" />
    <p v-if="opened.page.replacedBy" class="replaced"><span class="state-dot" aria-hidden="true" /><strong>Do not use this version.</strong> The {{ opened.page.replacedBy }} replaced it. <ReaderLink :href="`#${opened.r.id}-whole`">Read the {{ opened.page.replacedBy }}</ReaderLink></p>
    <CorrectionNotice :notice="opened.r" />
    <div v-if="asText && opened.page.summary" class="grid gap-2" v-html="opened.page.summary" />
    <ResultChanges v-if="opened.page.replacedBy" :key="opened.version.anchor" :r="opened.r" :compared-with="editOf(opened.version)" />
    <DocumentReading v-if="asText" :r="opened.version" :page="opened.page" />
    <ResultBlock v-else :r="opened.version" historical />
  </article>
</template>

<style scoped>
.whole-document { --doc-lead: 14px; }
.replaced { --state: var(--color-red); }
.replaced > .state-dot { margin-inline-end: 1ch; vertical-align: 2px; }
</style>
