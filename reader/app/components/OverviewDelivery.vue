<script setup lang="ts">
import type { Overview } from "~/utils/overview";

defineProps<{ delivery: NonNullable<Overview["delivery"]>; dated?: boolean }>();
</script>

<template>
  <section id="overview:delivery" class="reader-card delivery" aria-label="What you have now">
    <div class="section-label">What you have now<template v-if="dated"> · shipped on {{ delivery.shipped }}</template></div>
    <ul v-if="delivery.lines || delivery.proof.length">
      <li v-for="line in delivery.lines ?? delivery.proof" :key="line" v-html="inline(line)" />
    </ul>
    <div v-for="pr in delivery.prs" :key="pr.id" class="work-line">
      <span v-html="inlineLinkLabel(pr.title)" />
      <span data-state="finished"><span class="state-dot" aria-hidden="true" /><ReaderLink :href="pr.url">{{ pr.text }} →</ReaderLink></span>
    </div>
  </section>
</template>
