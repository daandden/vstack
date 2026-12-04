<script setup lang="ts">
import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectTrigger, SelectValue } from "@ui-sdk/vue/select";

defineOptions({ inheritAttrs: false });
const { items, label, prefix } = defineProps<{ items: { value: string; label: string }[]; label: string; prefix?: string }>();
const value = defineModel<string>();
</script>

<template>
  <Select :items="items" :value="value" :aria-label="label" @value-change="value = $event ?? undefined">
    <SelectTrigger v-bind="$attrs" :aria-label="label" class="reader-field reader-control inline-flex items-center justify-between gap-2 border border-flow-dimmed bg-flow-base text-small data-[open]:border-flow-blue">
      <span><span v-if="prefix" aria-hidden="true">{{ prefix }}</span><SelectValue /></span>
      <span class="i-lucide-chevron-down flex-none" aria-hidden="true" />
    </SelectTrigger>
    <SelectContent class="z-50 grid max-h-60 overflow-auto rounded-sm border border-flow-line bg-flow-base p-1 text-small">
      <SelectItem v-for="item in items" :key="item.value" :value="item.value" class="reader-control flex items-center justify-between gap-2 data-[selected]:font-semibold data-[highlighted]:bg-flow-accented">
        {{ item.label }} <SelectItemIndicator class="i-lucide-check" />
      </SelectItem>
    </SelectContent>
  </Select>
</template>
