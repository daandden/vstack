<script setup lang="ts">
defineProps<{ html: string; kind?: string; language?: string }>();
</script>

<template>
  <figure class="code grid gap-1" :data-kind="kind" :data-language="language">
    <pre class="relative overflow-x-auto rounded-md bg-flow-base p-2 whitespace-pre text-body leading-body [tab-size:4]" :class="kind ? 'px-0!' : undefined"><code
      class="bg-transparent px-0 [&_.tok-kw]:text-flow-mauve [&_.tok-str]:text-flow-green [&_.tok-com]:text-flow-subtext [&_.tok-com]:italic [&_.tok-num]:text-flow-peach [&_.tok-ws]:bg-[color-mix(in_oklch,var(--color-peach)_25%,transparent)]
        [&_.line]:relative [&_.line]:block [&_.line]:min-h-[1lh] [&_.line]:pe-3 [&_.line]:ps-[42px]
        [&_.line]:before:absolute [&_.line]:before:inset-bs-0 [&_.line]:before:start-2 [&_.line]:before:text-start [&_.line]:before:text-small [&_.line]:before:text-flow-subtext [&_.line]:before:tabular-nums [&_.line]:before:content-[attr(data-old)] [&_.line]:before:select-none
        [&_.line:target]:outline [&_.line:target]:outline-flow-yellow [&_.line:target]:-outline-offset-1 [&_.line:has(:target)]:outline [&_.line:has(:target)]:outline-flow-yellow [&_.line:has(:target)]:-outline-offset-1"
      :class="kind ? 'block w-max min-w-full' : undefined"
      v-html="html"
    /></pre>
    <figcaption v-if="$slots.caption" class="text-small text-flow-subtext"><slot name="caption" /></figcaption>
  </figure>
</template>
