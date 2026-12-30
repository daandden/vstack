<script setup lang="ts">
import type { Finding } from "~/utils/review";

defineProps<{ row: Finding }>();
</script>

<template>
  <ReviewRow :id="row.id" :label="row.title" :count="row.repair" :state="row.state">
    <CorrectedContent :id="row.id" :notice="row.entry">
      <div v-if="row.label" class="quiet" v-html="inline(row.label)" />
      <p :id="`${row.id}-evidence`">
        <span v-html="row.impact" />
        <template v-if="row.evidence">{{ ' ' }}<span v-html="row.evidence" /></template>
        <template v-if="row.inlineFix">{{ ' ' }}<span v-html="row.action" /></template>
      </p>
      <div v-if="row.location" class="quiet" v-html="row.location" />
      <p v-if="!row.inlineFix"><strong>Fix:</strong> <span v-html="row.action" /></p>
      <SourceExcerpt v-if="row.excerpt" :excerpt="row.excerpt" />
      <FigureList :figures="row.figures" />
      <EntryAsks :questions="row.entry.questions" />
    </CorrectedContent>
  </ReviewRow>
</template>
