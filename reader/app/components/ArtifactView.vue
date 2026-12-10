<script setup lang="ts">
import { setReaderFold } from "~/composables/navigation";
import type { Attachment, Runtimes } from "~/utils/flow";

const props = defineProps<{ a: Attachment; runtime?: Runtimes[string]; anchor: string; heading?: string }>();
const available = computed(() => !!props.runtime?.url && props.a.availability !== "unavailable");
const reason = computed(() => props.a.reason ?? props.runtime?.reason ?? "Start the runtime with the launch steps below.");
const instruction = computed(() => props.a.launch?.trim().match(/^`([^`\r\n]+)`$/)?.[1]);
onMounted(() => watch(available, ready => { if (!ready) setReaderFold(`${props.anchor}-instructions`, true); }, { immediate: true }));
</script>

<template>
  <div class="grid grid-cols-[minmax(0,1fr)] justify-items-start gap-1" :data-artifact="a.id">
    <FigureCaption v-if="a.caption !== heading" :a="a" :anchor="anchor" as="div" hide-source />
    <div v-else-if="a.description" class="grid gap-1.5 text-flow-toned" v-html="prose(a.description)" />
    <div class="grid justify-self-stretch gap-3">
      <template v-if="available">
        <p role="status" class="meta" data-state="finished" data-availability="available"><span class="state-dot" aria-hidden="true" />available in an isolated viewer</p>
        <iframe :id="`${anchor}-viewer`" class="block h-24 w-full rounded-md bg-flow-base" :title="a.caption" :src="runtime!.url" sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer" />
      </template>
      <p v-else role="status" class="meta" data-state="unresolved" data-availability="unavailable"><span class="state-dot" aria-hidden="true" />Unavailable: <span v-html="inline(reason)" /></p>
      <ReaderFold :id="`${anchor}-instructions`" label="How to run it" class="border-bs border-flow-line pbs-1">
        <CodeFrame v-if="instruction" kind="code" :html="`<span class='line' data-old='1'>${esc(instruction)}</span>`" />
        <div v-else class="grid gap-1.5" v-html="prose(a.launch ?? '')" />
        <p v-if="!a.runtime && a.url"><a :href="a.url" target="_blank" rel="noopener noreferrer">{{ a.url }}</a></p>
      </ReaderFold>
    </div>
  </div>
</template>
