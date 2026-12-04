<script setup lang="ts">
import { Input } from "@ui-sdk/vue/input";
const value = defineModel<string>();
</script>

<template>
  <Input
    :value="value"
    @value-change="value = $event"
    class="reader-field reader-control w-full min-w-0 border border-flow-dimmed bg-flow-base py-0.5 text-body placeholder:text-flow-dimmed disabled:cursor-not-allowed disabled:opacity-75"
  />
</template>
