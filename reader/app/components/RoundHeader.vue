<script setup lang="ts">
const { round, through } = defineProps<{ round: { id: string; n: number; time: string }; through?: { id: string; n: number }[] }>();
</script>

<template>
  <header :id="round.id" class="meta round-header">
    <span v-for="member in through" :id="member.id" :key="member.id" class="round-anchor" />
    <h3 :id="`${round.id}-title`" class="round-title">
      {{ through?.length ? `Rounds ${round.n} to ${through.at(-1)!.n}` : `Round ${round.n}` }}<template v-if="round.time"> · <time :datetime="round.time" :title="eventTime(round.time)">{{ shortReadingTime(round.time) }}</time></template>
    </h3>
  </header>
</template>

<style scoped>
.round-header { position: relative; }
.round-anchor { position: absolute; inset-block-start: 0; }
.round-title { font: inherit; color: inherit; }
.round-title time { color: inherit; }
</style>
