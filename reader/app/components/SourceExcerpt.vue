<script setup lang="ts">
import type { excerptFor } from "~/utils/review";

defineProps<{ excerpt: ReturnType<typeof excerptFor> }>();
</script>

<template>
  <figure class="excerpt" :data-language="excerpt.language">
    <figcaption>{{ excerpt.file }}<template v-if="excerpt.revision"> · {{ excerpt.revision }}</template></figcaption>
    <pre><template v-for="(line, i) in excerpt.lines" :key="line.id ?? i"><span v-if="line.hidden" :id="line.id" class="diff-header">{{ line.text }}</span><span v-else :id="line.id" :class="line.kind" :data-old="line.old" :data-new="line.next"><span class="gutter">{{ line.gutter }}</span><code :id="line.other"><mark v-if="line.kind === 'marked'" aria-label="Marked line">{{ line.text }}</mark><template v-else>{{ line.text }}</template></code></span></template></pre>
  </figure>
</template>

<style scoped>
.excerpt { border-radius: 6px; overflow: clip; background: var(--color-base); font-size: 13px; line-height: 19px; overflow-wrap: anywhere; }
figcaption { display: flex; padding: var(--spacing-1) 10px; color: var(--color-subtext0); font-size: var(--text-small); }
pre { display: grid; font: inherit; tab-size: 4; }
pre > span:not(.diff-header) { display: grid; grid-template-columns: 4ch minmax(0, 1fr); gap: 1ch; padding-inline: 10px; min-block-size: 1lh; }
.diff-header:not(:target) { block-size: 0; overflow: clip; visibility: hidden; }
.excerpt, .excerpt * { font-feature-settings: "calt" 0; }
code { padding: 0; background: none; white-space: pre-wrap; }
.gutter { color: var(--color-subtext0); font-size: var(--text-small); text-align: end; user-select: none; }
.add { background: color-mix(in oklch, var(--color-green) 13%, transparent); }
.del, .marked { background: color-mix(in oklch, var(--color-red) 13%, transparent); }
mark { background: none; color: inherit; text-decoration: underline; text-underline-offset: 2px; }
pre > span:is(:target, :has(:target)) { outline: 1px solid var(--color-blue); outline-offset: -1px; }
</style>
