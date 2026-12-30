<script setup lang="ts">
import type { TicketMap } from "~/utils/running";

defineProps<{ node: TicketMap["nodes"][number] }>();
</script>

<template>
  <ReaderLink v-if="node.link" class="ticket-number" :href="node.link" target="_blank" rel="noopener noreferrer">{{ node.number }}</ReaderLink>
  <span v-else :title="node.url">{{ node.number }}</span>
</template>

<style scoped>
.ticket-number { color: inherit; }
</style>
