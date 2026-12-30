<script setup lang="ts">
defineProps<{ round: { id: string; n: number; time: string } }>();
</script>

<template>
  <header :id="round.id" class="meta round-header">
    <h3 :id="`${round.id}-title`" class="round-title">
      Round {{ round.n }}<template v-if="round.time"> · <time :datetime="round.time" :title="eventTime(round.time)">{{ shortReadingTime(round.time) }}</time></template>
    </h3>
  </header>
</template>

<style scoped>
.round-title { font: inherit; color: inherit; }
.round-title time { color: inherit; }
</style>
