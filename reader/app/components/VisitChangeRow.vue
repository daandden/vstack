<script setup lang="ts">
import type { VisitRow } from "~/utils/flow";

defineProps<{ change: VisitRow }>();
</script>

<template>
  <div class="work-line">
    <span><span v-html="inlineLinkLabel(change.label)" /><template v-if="change.number">{{ " " }}<small>{{ change.number }}</small></template></span>
    <span :data-state="change.state"><span v-if="change.state" class="state-dot" aria-hidden="true" /><ReaderLink :href="change.href" v-bind="change.href.startsWith('#') ? {} : { target: '_blank', rel: 'noopener noreferrer' }">{{ change.text }} →</ReaderLink></span>
  </div>
</template>
