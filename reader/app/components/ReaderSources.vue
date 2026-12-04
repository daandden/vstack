<script setup lang="ts">
const { id, sources } = defineProps<{ id: string; sources: string[] }>();
</script>

<template>
  <ReaderFold v-if="sources.length" :id="id" label="Sources" :count="`· ${sources.length}`" quiet>
    <ul class="bullets"><li v-for="(text,i) in sources" :key="i" v-html="inline(text)" /></ul>
  </ReaderFold>
</template>
