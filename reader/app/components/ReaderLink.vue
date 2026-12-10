<script setup lang="ts">
import { Button } from "@ui-sdk/vue/button";
const { href } = defineProps<{ href: string }>();
</script>

<template>
  <Button><template #render="{ props }"><a v-bind="props" :href="href"><slot /></a></template></Button>
</template>
