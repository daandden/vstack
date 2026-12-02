<script setup lang="ts">
import { Button } from "@ui-sdk/vue/button";
import { VISUAL_KINDS } from "#flow/fields.ts";
import type { Figure } from "#flow/model.ts";
import { tab } from "~/composables/navigation";
import { useReaderState } from "~/composables/reader";

const { figure, todayLetter } = defineProps<{ figure: Figure; todayLetter?: string }>();
const { flow } = useReaderState();
const attachment = computed(() => "attachment" in figure ? flow.value!.attachments.find(a => a.id === figure.attachment) : undefined);
const title = computed(() => attachment.value ? withoutQuestionNumber(attachment.value.caption) : figure.kind ? VISUAL_KINDS[figure.kind] : "Historical figure");
const trigger = useTemplateRef<{ $el: HTMLButtonElement }>("trigger");
const dialog = useTemplateRef<HTMLDialogElement>("dialog");
const enlarged = shallowRef(false);

async function open() {
  if (dialog.value?.open) return;
  enlarged.value = true;
  await nextTick();
  if (!dialog.value?.isConnected || dialog.value.open || !enlarged.value) return;
  trigger.value?.$el.focus({ preventScroll: true });
  dialog.value.showModal();
}

function openFromMedia(event: MouseEvent) {
  const target = event.target;
  if (!(target instanceof Element) || !target.closest(".visual, .diagram, img, svg, video")) return;
  if (target.closest("a[href], button, summary, video[controls]")) return;
  void open();
}

function close() {
  if (dialog.value?.open) dialog.value.close();
  else enlarged.value = false;
}

function closed() {
  if (dialog.value?.open) return;
  enlarged.value = false;
  trigger.value?.$el.focus({ preventScroll: true });
}

watch(tab, close);
</script>

<template>
  <div class="grid gap-1">
    <div class="decision-visual grid" @click="openFromMedia">
      <FigureList :figures="[figure]" part="inline" :today-letter="todayLetter" />
    </div>
    <div class="caption-row">
      <span>{{ title }}</span>
      <Button ref="trigger" data-reader-button="quiet" aria-haspopup="dialog" :aria-label="`Enlarge figure: ${title}`" @click="open">
        Enlarge <span aria-hidden="true">→</span>
      </Button>
    </div>
    <dialog ref="dialog" :aria-label="title" class="figure-dialog m-auto w-[calc(100%_-_2rem)] max-h-[calc(100%_-_2rem)] max-w-none overflow-clip rounded-lg border border-flow-line bg-flow-base p-0 text-flow-text open:flex open:flex-col backdrop:bg-[color-mix(in_oklch,var(--color-base)_70%,transparent)]" @click.self="close" @close="closed" @keydown.stop>
      <header class="flex shrink-0 justify-end border-be border-flow-line px-4 py-2">
        <Button data-reader-button="normal" autofocus @click="close">Close figure</Button>
      </header>
      <div v-if="enlarged" class="enlarged-visual grid min-h-0 gap-2 overflow-auto overscroll-contain p-4">
        <FigureList :figures="[figure]" part="enlarged" :today-letter="todayLetter" />
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.decision-visual {
  background: var(--color-base);
  padding: var(--spacing-2);
  border-radius: 6px;
}
.decision-visual :deep(:is(.visual, .diagram)) {
  overflow: auto;
  cursor: zoom-in;
}
.decision-visual :deep(.diagram) { background: transparent; padding: 0; }
.caption-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--spacing-2);
  color: var(--color-subtext1);
  font-size: var(--text-small);
  line-height: var(--leading-small);
}
.caption-row > [data-slot="button"] { padding: 0; min-block-size: var(--leading-small); font: inherit; white-space: nowrap; }

.enlarged-visual :deep(img) {
  inline-size: 100%;
}

:global(html:has(.figure-dialog:modal)) {
  overflow: hidden;
}
</style>
