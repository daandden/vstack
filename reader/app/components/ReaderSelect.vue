<script setup lang="ts">
import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectTrigger, SelectValue } from "@ui-sdk/vue/select";

defineOptions({ inheritAttrs: false });

const { items, label, prefix } = defineProps<{
  items: { value: string; label: string }[];
  label: string;
  prefix?: string;
}>();
const value = defineModel<string | null>({ required: true });
</script>

<template>
  <Select v-model="value" :items="items" :aria-label="label">
    <SelectTrigger v-bind="$attrs" :aria-label="label">
      <span><span v-if="prefix" aria-hidden="true">{{ prefix }}</span><SelectValue /></span>
      <span class="i-lucide-chevrons-up-down flex-none" aria-hidden="true" />
    </SelectTrigger>
    <SelectContent>
      <SelectItem v-for="item in items" :key="item.value" :value="item.value" class="reader-control">
        {{ item.label }} <SelectItemIndicator class="i-lucide-check" />
      </SelectItem>
    </SelectContent>
  </Select>
</template>

<style scoped>
[data-slot="select-trigger"], [data-slot="select-item"] {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-2);
}

[data-slot="select-trigger"] { font-size: var(--text-small); }
[data-slot="select-content"] {
  z-index: 50;
  display: grid;
  max-block-size: min(15rem, var(--available-height, 15rem));
  overflow: auto;
  padding: var(--spacing-1);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  background: var(--color-base);
  font-size: var(--text-small);
}
[data-slot="select-item"][data-selected] { font-weight: var(--font-weight-semibold); }
[data-slot="select-item"][data-highlighted] { background: var(--color-surface0); }
</style>
