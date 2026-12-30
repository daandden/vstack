<script setup lang="ts">
import type { DocumentPage } from "~/utils/document";

const { page } = defineProps<{ page: DocumentPage }>();
const slots = useSlots();
// The card that says what changed leaves the tracker to the whole text.
const tracker = computed(() => page.whole && !slots.default ? undefined : page.tracker);
</script>

<template>
  <div class="document-meta">
    <span>{{ page.label }}<template v-if="page.time"> · {{ page.time }}</template><template v-if="page.replacedBy"> · replaced</template></span>
    <span v-if="$slots.default || tracker" class="links"><slot /><template v-if="$slots.default && tracker"> · </template><span v-if="tracker" :title="tracker.title" v-html="tracker.html" /></span>
  </div>
</template>

<style scoped>
.document-meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px var(--indent); color: var(--color-subtext0); font-size: var(--text-small); line-height: var(--leading-small); }
.links { margin-inline-start: auto; }
.links :deep(a) { text-decoration: none; }
@media (width <= 560px) {
  .links { margin-inline-start: 0; }
}
</style>
