<script setup lang="ts">
import type { CorrectionNotice } from "#flow/model.ts";

defineProps<{ id: string; notice: CorrectionNotice }>();
</script>

<template>
  <CorrectionNotice :notice="notice" />
  <ReaderFold v-if="notice.correction" :id="`${id}-corrected`" :label="`Show what revision ${notice.correction.target.revision} said`" class="corrected-content" quiet>
    <div class="grid gap-3 pbs-2">
      <slot />
      <p class="quiet">Reason: {{ notice.correction.reason }}</p>
      <ReaderLink v-if="notice.correction.replacement.anchor !== notice.correction.head.anchor" :href="`#${notice.correction.replacement.anchor}`">Open first correction: <span v-html="inline(notice.correction.replacement.title)" /></ReaderLink>
    </div>
  </ReaderFold>
  <slot v-else />
</template>

<style scoped>
.corrected-content { border-block-start: 1px solid var(--color-surface0); padding-block-start: var(--spacing-2); }
</style>
