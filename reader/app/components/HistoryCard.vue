<template>
  <section class="reader-card history"><slot /></section>
</template>

<style scoped>
.history { --outcome: 38%; overflow-wrap: anywhere; text-wrap: wrap; }
.history :deep(.round-header) { display: block; margin-block: var(--spacing-1) var(--spacing-2); color: var(--color-subtext0); }
.history :deep(.round-header:not(:first-child)) { margin-block-start: 14px; }
.history :deep(.round-title) { display: inline; }
.history :deep(strong) { font-weight: var(--font-weight-semibold); }
.history :deep(.entry:has(> .question)) { padding-block: 0; }
.history :deep(:is(.history-line, .question-history, .finished-row) > [data-slot="collapsible-trigger"]) {
  display: grid;
  grid-template-columns: 1ch minmax(0, 1fr) minmax(0, var(--outcome));
  gap: 0 1ch;
  align-items: baseline;
  padding-block: var(--spacing-1);
  color: var(--color-text);
  text-wrap: wrap;
}
.history :deep(.arrow) { color: var(--color-subtext0); }
.history :deep(.fold-label) { white-space: normal; overflow-wrap: anywhere; }
.history :deep([data-slot="collapsible-trigger"][aria-current]:not(:focus-visible)) { background: transparent; }
.history :deep([aria-current]:not(:focus-visible, [data-open]) > .fold-label) { font-weight: normal; }
.history :deep(.fold-label:has(> .history-number)) { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 1ch; align-items: baseline; }
.history :deep(.history-number) { color: var(--color-subtext0); font-weight: normal; font-size: var(--text-small); min-inline-size: 3.6ch; }
.history :deep(.fold-label code) { padding-inline: var(--spacing-1); }
.history.reader-card :deep(.fold-count), .history :deep(.linked-outcome) {
  display: block;
  max-inline-size: none;
  padding-inline-start: calc(1ch + 13px);
  margin: 0;
  color: var(--color-subtext0);
  font: inherit;
  overflow-wrap: anywhere;
}
.history :deep(.fold-count[data-state]), .history :deep(.linked-outcome) { text-indent: -13px; }
.history :deep(.fold-count[data-state="picked"]), .history :deep(.fold-count[data-state="written"]) { color: var(--color-text); }
.history :deep(.state-dot) { margin-inline-end: 7px; vertical-align: 2px; }
.history :deep(:is(.history-line, .question-history) > .fold-panel:not([hidden])) { padding-block: var(--spacing-1) var(--spacing-4); }
.history :deep(.background-row > .fold-panel:not([hidden])) { padding-block-end: 0; }
.history :deep(.nested) { --outcome: calc(38% + .76ch); }
.history :deep(.linked) { display: grid; grid-template-columns: minmax(0, 1fr) var(--outcome); gap: 0 1ch; align-items: baseline; }
.history :deep(.linked-outcome) { padding-block: var(--spacing-1); }
.history :deep(.linked-outcome.answer-outcome[data-state="picked"]) { color: var(--color-text); }
.history :deep(.linked > [data-slot="collapsible-trigger"]) { grid-template-columns: 1ch minmax(0, 1fr); }
.history :deep(.linked > .fold-panel) { grid-column: 1 / -1; }
@media (width <= 560px) {
  .history :deep(:is(.history-line, .question-history, .finished-row) > [data-slot="collapsible-trigger"]) { grid-template-columns: 1ch minmax(0, 1fr); }
  .history :deep(.linked) { display: block; }
  .history.reader-card :deep(.fold-count), .history :deep(.linked-outcome) { grid-column: 2; padding-inline-start: 13px; }
  .history.reader-card :deep(.fold-count:not([data-state])) { padding-inline-start: 0; }
  .history :deep(.linked > [data-slot="collapsible-trigger"]) { min-block-size: 0; padding-block-end: 0; }
  .history :deep(.linked-outcome) { margin-inline-start: var(--indent); padding-block-start: 0; }
  .history.reader-card :deep([data-slot="collapsible-trigger"]:has(.history-number) > .fold-count), .history :deep(:has(> * > .fold-label > .history-number) > .linked-outcome) {
    padding-inline-start: calc(13px + 1ch + 3.6ch * 12 / 14);
  }
}
</style>
