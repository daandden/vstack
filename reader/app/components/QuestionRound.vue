<script setup lang="ts">
import { roundKey } from "~/utils/round";

const { id } = defineProps<{ id: string }>();
const round = inject(roundKey, undefined);
</script>

<template>
  <span v-if="round?.id === id" class="round-position">
    {{ round.label }}<template v-for="link in round.links" :key="link.id"> · {{ link.prefix }}<ReaderLink :href="`#${link.id}`">{{ link.label }}</ReaderLink></template>
  </span>
</template>

<style scoped>
.round-position { margin-inline-start: auto; }
</style>
