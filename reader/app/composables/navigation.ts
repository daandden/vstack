import { useReaderState } from "~/composables/reader";
import { savedState, saveReaderState } from "~/composables/reload";
import type { PickerPresence } from "#flow/host-api.ts";
import { documentAt, type OpenDocument } from "~/utils/document";

export const current = ref<string>();
export const openMenu = ref<"Stages" | "Contents" | "Reader">();
/** What had focus when a key opened a menu, so that closing it returns there. */
export const menuOrigin = shallowRef<HTMLElement>();
export const singleKeys = ref(true);
export const tab = ref("overview");
export const stageCards = shallowReactive(new Map<string, string>());
/** The Document that fills the page now, and where the reader was before it opened. */
export const openDocument = shallowRef<OpenDocument>();
let documentOrigin: { tab: string; y: number; current?: string; anchor?: string; top?: number; focusKey?: string } | undefined;
export const readerFolds = shallowReactive(new Set<string>());

export function setReaderFold(id: string, open: boolean) {
  if (open) readerFolds.add(id);
  else readerFolds.delete(id);
}

function openReaderFolds(el: HTMLElement | null | undefined, includeTarget: boolean) {
  if (includeTarget && el?.dataset.readerFoldToggle) setReaderFold(el.dataset.readerFoldToggle, true);
  if (includeTarget && el?.dataset.readerFoldTarget) setReaderFold(el.dataset.readerFoldTarget, true);
  if (el?.dataset.foldTarget) {
    const trigger = document.getElementById(el.dataset.foldTarget)?.dataset.readerFoldToggle;
    if (trigger) setReaderFold(trigger, true);
  }
  for (let node = el; node; node = node.parentElement) {
    if (node.dataset.readerFoldPanel) setReaderFold(node.dataset.readerFoldPanel, true);
  }
}

const shown = (el: Element) => el.getClientRects().length > 0;
const stops = () => [...document.querySelectorAll<HTMLElement>("[data-stop]")].filter(shown);
const tabs = () => [...document.querySelectorAll<HTMLElement>("[data-tab]")].map((el) => el.dataset.tab!);
export const tabOf = (el: Element) => el.closest<HTMLElement>("[data-tab]")?.dataset.tab;

function findTarget(id: string): HTMLElement | null {
  const { flow } = useReaderState();
  if (!id) return null;
  let el = document.getElementById(id);
  if (!el) {
    const old = /^(.+)-(full|history-answer|details|why|sources-context|evidence|earlier-attempt(?:-answer)?|reply-.+?)(?:-toggle)?$/.exec(id);
    const owner = old && flow.value?.question.get(old[1]!);
    if (owner) {
      const target = old[2]!.startsWith("earlier-attempt") ? owner.again : owner.id;
      el = document.getElementById(`${target ?? owner.id}-context`);
    }
  }
  if (!el) {
    const record = /^(?:waiting-|overview:change:)(.+?)(?:-topic)?(?:-toggle)?$/.exec(id)?.[1];
    if (record) return findTarget(record);
  }
  const seen = new Set([id]);
  for (let alias = flow.value?.aliases.get(id); !el && alias && !seen.has(alias); alias = flow.value?.aliases.get(alias)) {
    seen.add(alias);
    el = document.getElementById(alias);
  }
  return el;
}

async function reveal(el: HTMLElement) {
  releaseReadingSpace();
  const owner = tabOf(el);
  if (owner && owner !== tab.value) {
    tab.value = owner;
    await nextTick();
  }
}

function focusOn(el: HTMLElement) {
  if (!el.matches("a[href], button, input, select, textarea, [tabindex]")) el.tabIndex = -1;
  // A live move behind an open menu waits for the menu to close.
  if (openMenu.value) menuOrigin.value = el;
  else el.focus({ preventScroll: true });
}

function place(el: HTMLElement) {
  el.scrollIntoView({ block: "start", behavior: "instant" });
  keepSelectionAtCurrentScroll();
}

function bringIntoView(el: HTMLElement) {
  const isWholeTab = el.dataset.tab !== undefined;
  const headerBottom = document.querySelector(".bar")?.getBoundingClientRect().bottom ?? 0;
  const startHiddenUnderHeader = el.getBoundingClientRect().top < headerBottom;
  if (!isWholeTab || startHiddenUnderHeader) place(el);
}

function loadPendingReader() {
  const { failure, update } = useReaderState();
  if (!update.value || failure.value) return;
  try {
    saveReaderState();
  } catch {
    update.value = "blocked";
    return;
  }
  update.value = undefined;
  location.reload();
}

export async function goTo(id: string, focus: boolean, replaceFragment = false, keepCard = false): Promise<boolean> {
  if (typingField(document.activeElement)) {
    heldMove = { id, focus, replaceFragment };
    return true;
  }
  const f = useReaderState().flow.value;
  if (f?.stage.has(id)) stageCards.delete(id);
  const whole = f && documentAt(f, id);
  if (!whole) documentOrigin = undefined;
  else if (!openDocument.value) documentOrigin = focus ? captureReadingPlace() : undefined;
  openDocument.value = whole;
  const existing = findTarget(id);
  const question = f?.question.get(id) ?? f?.question.get(existing?.closest<HTMLElement>("[data-reading]")?.dataset.reading ?? "");
  if (question?.open && (!keepCard || !existing)) stageCards.set(question.stage, question.id);
  document.dispatchEvent(new CustomEvent("flow-reveal", { detail: id }));
  await nextTick();
  if (whole && !findTarget(id)) id = whole.id;
  openReaderFolds(findTarget(id), true);
  await nextTick();
  const el = findTarget(id);
  if (!el) return false;
  const entering = tabOf(el) !== tab.value;
  const moved = entering || el.closest("[data-stop]")?.id !== current.value;
  await reveal(el);
  if (el.id === whole?.id || entering && (el.dataset.tab !== undefined || el.closest("[data-stage-card]")?.getAttribute("data-reading") === el.id)) {
    scrollTo({ top: 0, behavior: "instant" });
    keepSelectionAtCurrentScroll();
  } else bringIntoView(el);
  const stop = el.closest<HTMLElement>("[data-stop]");
  if (stop) current.value = stop.id;
  else markFromScroll();
  if (focus) focusOn(el);
  if (replaceFragment) history.replaceState(null, "", `#${id}`);
  if (focus && moved && !replaceFragment) loadPendingReader();
  return true;
}

/** Goes back from a whole Document to where the reader was, or to the Result when the page opened on the Document. */
export async function closeDocument() {
  const opened = openDocument.value;
  if (!opened) return;
  const origin = documentOrigin;
  if (!origin) {
    await goTo(opened.result, true, true);
    return;
  }
  openDocument.value = documentOrigin = undefined;
  tab.value = origin.tab;
  await nextTick();
  current.value = origin.current;
  history.replaceState(null, "", `#${origin.current ?? origin.tab}`);
  scrollTo({ top: origin.y, behavior: "instant" });
  const anchor = findTarget(origin.anchor ?? "");
  if (anchor && origin.top !== undefined && shown(anchor)) restoreReadingAnchor({ el: anchor, top: origin.top });
  const focus = origin.focusKey ? findFocus(origin.focusKey) : undefined;
  if (focus) focusOn(focus);
  keepSelectionAtCurrentScroll();
}

export async function applyReaderUpdate(change: () => void) {
  const { flow } = useReaderState();
  const previous = flow.value;
  const anchor = readingAnchor();
  const focused = document.activeElement;
  const stage = tab.value;
  const wasActive = previous?.stage.get(stage)?.state === "in-progress";
  const oldCard = previous?.stageEntries.get(stage)?.openEntry;
  const openEntry = wasActive ? stageCards.get(stage) ?? oldCard?.id : undefined;
  change();
  const updated = flow.value;
  // A new version moves the text of a Document to its own view. Whoever was reading that text stays in it.
  if (updated && updated !== previous && anchor && !openDocument.value) openDocument.value = documentAt(updated, anchor.el.id);
  const finished = wasActive && updated?.stage.get(stage)?.state === "finished";
  const answered = openEntry && previous?.question.get(openEntry)?.open && updated?.question.get(openEntry)?.open === false;
  if (answered) stageCards.delete(stage);
  const question = previous && updated !== previous
    ? updated?.waiting.byStage.get(tab.value)?.items.findLast(({ q }) => !previous.question.has(q.id))?.q
    : undefined;
  await nextTick();
  let target = anchor?.el;
  let focus = focused instanceof HTMLElement ? focused : undefined;
  if (finished || (anchor && !anchor.el.isConnected)) {
    if (finished) stageCards.delete(stage);
    for (const id of new Set([finished ? openEntry : undefined, anchor?.el.id])) if (id) {
      document.dispatchEvent(new CustomEvent("flow-reveal", { detail: id }));
      const entry = findTarget(id);
      if (!answered || id !== openEntry) openReaderFolds(entry, true);
      else openReaderFolds(entry?.parentElement, false);
    }
    await nextTick();
    if (anchor && !anchor.el.isConnected) target = findTarget(anchor.el.id) ?? undefined;
  }
  if (focus && !focus.isConnected) {
    const key = focusKey(focus);
    focus = key ? findFocus(key) ?? undefined : undefined;
    if (focus && !shown(focus)) {
      openReaderFolds(focus, false);
      await nextTick();
    }
  }
  if (focus && focus !== document.body && focus.isConnected && shown(focus) && document.activeElement !== focus) focus.focus({ preventScroll: true });
  restoreReadingAnchor(target && anchor ? { el: target, top: anchor.top } : undefined);
  if (question) await goTo(question.id, true, true);
}

async function select(el: HTMLElement | undefined) {
  if (!el) return;
  const moved = current.value !== el.id;
  await reveal(el);
  place(el);
  current.value = el.id;
  history.replaceState(null, "", `#${el.id}`);
  focusOn(el.dataset.foldTarget ? document.getElementById(el.dataset.foldTarget) ?? el : el);
  if (moved) loadPendingReader();
}

export function nextReadingIndex(at: number, length: number, by: -1 | 1): number {
  if (!length) return -1;
  return at < 0 ? (by > 0 ? 0 : length - 1) : Math.min(Math.max(at + by, 0), length - 1);
}

function step(list: HTMLElement[], by: -1 | 1) {
  const exact = list.findIndex((el) => el.id === current.value);
  const at = exact >= 0 ? exact : list.findIndex((el) => el.contains(document.getElementById(current.value ?? "")));
  void select(list[nextReadingIndex(at, list.length, by)]);
}

function switchTab(by: number) {
  const ids = tabs();
  const next = ids[Math.min(Math.max(ids.indexOf(tab.value) + by, 0), ids.length - 1)];
  if (!next || next === tab.value) return;
  history.replaceState(null, "", `#${next}`);
  void goTo(next, true);
}

let scrollThatKeepsSelection: number | undefined;
function keepSelectionAtCurrentScroll() {
  scrollThatKeepsSelection = scrollY;
  if (typing) {
    typing.scroll = scrollY;
    typing.stop = current.value;
  }
}
export function markFromScroll() {
  if (typing) {
    if (location.hash !== typing.hash) return;
    typing.scroll = scrollY;
  }
  let id: string | undefined;
  const edge = (parseFloat(getComputedStyle(document.documentElement).scrollPaddingBlockStart) || 0) + 2;
  for (const el of stops()) if (el.getBoundingClientRect().top <= edge) id = el.id;
  if (id) current.value = id;
  if (typing) typing.stop = current.value;
}

/** A stop near the end of a tab cannot scroll to the top, so the scroll that placed it must not hand the selection to an earlier stop. */
export function onScroll() {
  if (scrollThatKeepsSelection !== undefined && Math.abs(scrollY - scrollThatKeepsSelection) < 1) return;
  scrollThatKeepsSelection = undefined;
  markFromScroll();
}

export function readingAnchor(): { el: HTMLElement; top: number } | undefined {
  const visible = (el: Element | null) => {
    const box = el?.getBoundingClientRect();
    return !!el && !!box && box.top < innerHeight && box.bottom > 0;
  };
  const focused = document.activeElement?.closest<HTMLElement>("[data-tab] [data-stop]");
  if (focused && visible(focused)) return { el: focused, top: focused.getBoundingClientRect().top };
  const target = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
  const selected = current.value ? document.getElementById(current.value) : null;
  const el = visible(target) ? target : visible(selected) ? selected : stops().reverse().find((s) => s.getBoundingClientRect().top <= 0);
  return el ? { el, top: el.getBoundingClientRect().top } : undefined;
}

let spacedView: HTMLElement | undefined;
function releaseReadingSpace() {
  if (!spacedView) return;
  spacedView.style.removeProperty("margin-block");
  spacedView = undefined;
}

export function restoreReadingAnchor(anchor: ReturnType<typeof readingAnchor>) {
  if (!anchor?.el.isConnected) return;
  let delta = anchor.el.getBoundingClientRect().top - anchor.top;
  if (Math.abs(delta) >= 0.5) {
    // A shorter page can put the saved position outside either end of the scroll range.
    if (spacedView) {
      releaseReadingSpace();
      delta = anchor.el.getBoundingClientRect().top - anchor.top;
    }
    const y = scrollY + delta;
    const start = Math.max(0, -y);
    const end = y > 0 ? Math.max(0, delta + innerHeight - document.body.getBoundingClientRect().bottom) : 0;
    if (start || end) {
      spacedView = anchor.el.closest<HTMLElement>("[data-tab]") ?? undefined;
      if (spacedView) spacedView.style.marginBlock = `${start}px ${end}px`;
    }
    scrollTo({ top: Math.max(0, y), behavior: "instant" });
  }
  keepSelectionAtCurrentScroll();
}

const generatedId = /^v-\d/;

function focusKey(el: Element): string | undefined {
  if (!(el instanceof HTMLElement)) return;
  if (el.dataset.reloadFocus) return `control:${el.dataset.reloadFocus}`;
  if (el.id && !generatedId.test(el.id)) return `id:${el.id}`;
  if (el instanceof HTMLAnchorElement && el.hasAttribute("href")) {
    return `link:${JSON.stringify([el.closest("[id]")?.id, el.getAttribute("href")])}`;
  }
}

function findFocus(key: string) {
  if (key.startsWith("id:")) return findTarget(key.slice(3));
  const matches = [...document.querySelectorAll<HTMLElement>("[data-reload-focus], a[href]")].filter(el => focusKey(el) === key);
  return matches.length === 1 ? matches[0] : undefined;
}

export function captureReadingPlace() {
  const anchor = readingAnchor();
  const focused = document.activeElement;
  return {
    stageCard: stageCards.get(tab.value),
    document: openDocument.value?.id, documentOrigin,
    readerFolds: [...readerFolds],
    resultRevisions: Array.from(document.querySelectorAll("[data-result-revision]"), el => el.id),
    hash: location.hash, tab: tab.value, current: current.value, y: scrollY,
    anchor: anchor?.el.id, top: anchor?.top,
    focusKey: focused ? focusKey(focused) : undefined,
    selection: focused instanceof HTMLTextAreaElement ? [focused.selectionStart, focused.selectionEnd] : undefined,
  };
}

export async function restoreReadingPlace(value: unknown): Promise<boolean> {
  const saved = savedState(value, { hash: "string", tab: "string", y: "number" }, { current: "string", openDetails: "list", folds: "list", readerFolds: "list", resultRevisions: "list", stageCard: "string", document: "string", documentOrigin: "record", focusKey: "string", focus: "string", selection: "number pair", anchor: "string", top: "number" });
  if (!saved || saved.hash !== location.hash) return false;
  if (!tabs().includes(saved.tab)) return false;
  tab.value = saved.tab;
  if (saved.stageCard) stageCards.set(saved.tab, saved.stageCard);
  for (const fold of saved.readerFolds ?? saved.openDetails ?? saved.folds ?? []) if (typeof fold === "string") setReaderFold(fold, true);
  if (saved.current !== undefined) current.value = saved.current;
  const { flow } = useReaderState();
  openDocument.value = flow.value && documentAt(flow.value, saved.document ?? saved.anchor ?? "");
  documentOrigin = savedState(saved.documentOrigin, { tab: "string", y: "number" }, { current: "string", anchor: "string", top: "number", focusKey: "string" });
  await nextTick();
  const fragment = saved.hash.length > 1 ? decodeURIComponent(saved.hash.slice(1)) : "";
  const id = saved.anchor || fragment;
  if (id) document.dispatchEvent(new CustomEvent("flow-reveal", { detail: id }));
  const revisions = saved.resultRevisions ?? (fragment !== id ? [fragment] : []);
  for (const revision of revisions) {
    if (typeof revision === "string" && revision) document.dispatchEvent(new CustomEvent("flow-reveal", { detail: revision }));
  }
  await nextTick();
  const anchor = findTarget(id);
  const field = saved.focusKey ? findFocus(saved.focusKey)
    : saved.focus && !generatedId.test(saved.focus) ? findTarget(saved.focus) : null;
  if (!saved.readerFolds) {
    openReaderFolds(anchor, !saved.openDetails);
    openReaderFolds(field, false);
    await nextTick();
  }
  await document.fonts.ready;
  await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  if (field) focusOn(field);
  if (field instanceof HTMLTextAreaElement && saved.selection) field.setSelectionRange(saved.selection[0], saved.selection[1]);
  scrollTo({ top: saved.y, behavior: "instant" });
  if (anchor && saved.top !== undefined && shown(anchor)) restoreReadingAnchor({ el: anchor, top: saved.top });
  keepSelectionAtCurrentScroll();
  return true;
}

export function keepPlaceNow(change: () => void) {
  const anchor = readingAnchor();
  change();
  restoreReadingAnchor(anchor);
}

const editable = (el: EventTarget | null) => el instanceof Element && ((el as HTMLElement).isContentEditable || el.closest("input, textarea, select, video, audio") !== null);
export function shortcutEligible(e: KeyboardEvent): boolean {
  return !(e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || editable(e.target));
}

const typingField = (el: EventTarget | null): el is HTMLElement => el instanceof HTMLElement && (el.isContentEditable || el.closest("input, textarea, select") !== null);
type Move = { id: string; focus: boolean; replaceFragment: boolean; picker?: string };
let heldMove: Move | undefined;
let typing: { field: HTMLElement; scroll: number; stop: string | undefined; hash: string } | undefined;

const seenPickers = new Map<string, { picker: string; sequence: number }>();
export async function followPickers(pickers: PickerPresence[]) {
  const { flow } = useReaderState();
  if (heldMove?.picker && !pickers.some(p => p.picker === heldMove?.picker)) heldMove = undefined;
  for (const { session, stage, picker, question, questions, sequence = 0 } of pickers) {
    const last = seenPickers.get(session);
    if (last?.picker === picker && sequence <= last.sequence) continue;
    seenPickers.set(session, { picker, sequence });
    if (stage !== tab.value) continue;
    const id = question ?? questions[0];
    const q = id && flow.value?.question.get(id);
    if (!q || !q.open || q.stage !== stage) continue;
    if (typingField(document.activeElement)) heldMove = { id, focus: true, replaceFragment: true, picker };
    else await goTo(id, true, true);
  }
}

export function onFocusIn(e: FocusEvent) {
  if (!typingField(e.target) || typing?.field === e.target) return;
  typing = { field: e.target, scroll: scrollY, stop: current.value, hash: location.hash };
}

export function onFocusOut() {
  setTimeout(() => {
    if (typingField(document.activeElement)) return;
    typing = undefined;
    const move = heldMove;
    heldMove = undefined;
    if (move) void goTo(move.id, move.focus, move.replaceFragment);
  }, 0);
}

function restoreTypingPositionAfterFragmentNavigation() {
  if (!typing) return;
  typing.field.focus({ preventScroll: true });
  scrollTo({ top: typing.scroll, behavior: "instant" });
  current.value = typing.stop;
  typing.hash = location.hash;
  keepSelectionAtCurrentScroll();
}

export function onHashChange() {
  const id = decodeURIComponent(location.hash.slice(1)) || "overview";
  if (typing?.field.isConnected) {
    heldMove = { id, focus: true, replaceFragment: false };
    restoreTypingPositionAfterFragmentNavigation();
    return;
  }
  openMenu.value = undefined;
  void goTo(id, true);
}

export function onKey(e: KeyboardEvent) {
  const { flow } = useReaderState();
  if (!shortcutEligible(e)) return;
  if (!singleKeys.value && e.key.length === 1) return;
  if (e.key === "m" || e.key === "g") {
    e.preventDefault();
    const name = e.key === "m" ? "Stages" : "Contents";
    const focused = document.activeElement;
    if (!openMenu.value) menuOrigin.value = focused instanceof HTMLElement && focused.closest("main") ? focused : undefined;
    openMenu.value = openMenu.value === name ? undefined : name;
    return;
  }
  if (openMenu.value) return;
  if (e.key === "Escape" && openDocument.value) {
    e.preventDefault();
    void closeDocument();
  } else if (e.key === "n") {
    const f = flow.value;
    const items = f?.stage.has(tab.value) ? f.waiting.byStage.get(tab.value)?.items : f?.waiting.items;
    if (!items?.length) return;
    e.preventDefault();
    const selected = items.findIndex(({ id }) => id === current.value);
    const card = stageCards.get(tab.value);
    const at = selected >= 0 || !card ? selected : items.findIndex(({ id }) => id === card);
    const id = items[(at + 1) % items.length]!.q.id;
    history.replaceState(null, "", `#${id}`);
    void goTo(id, true);
  } else if (e.key === "j" || e.key === "ArrowDown") {
    e.preventDefault();
    step(stops(), 1);
  } else if (e.key === "k" || e.key === "ArrowUp") {
    e.preventDefault();
    step(stops(), -1);
  } else if (e.key === "l" || e.key === "ArrowRight") {
    e.preventDefault();
    switchTab(1);
  } else if (e.key === "h" || e.key === "ArrowLeft") {
    e.preventDefault();
    switchTab(-1);
  }
}

export function onClick(e: MouseEvent) {
  const a = (e.target as Element | null)?.closest?.('a[href^="#"]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const id = decodeURIComponent(a.getAttribute("href")!.slice(1));
  e.preventDefault();
  if (a.hasAttribute("data-document-back")) {
    void closeDocument();
    return;
  }
  if (location.hash !== `#${id}`) history.pushState(null, "", `#${id}`);
  openMenu.value = undefined;
  void goTo(id, true, false, !!a.closest('[data-menu="Contents"]'));
}
