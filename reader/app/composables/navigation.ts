import { useReaderState } from "~/composables/reader";
import { savedState } from "~/composables/reload";

export const current = ref<string>();
export const openMenu = ref<"Stages" | "Contents" | "Reader">();
export const singleKeys = ref(true);
export const tab = ref("overview");
export const stageCards = shallowReactive(new Map<string, string>());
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
export const stops = () => [...document.querySelectorAll<HTMLElement>("[data-stop]:not(details[open])")].filter(el => {
  if (!shown(el)) return false;
  const parent = el.matches("details[data-reading-fold] > summary") ? el.parentElement?.parentElement : el.parentElement;
  return !parent?.closest("details[data-reading-fold]:not([open])");
});
const tabs = () => [...document.querySelectorAll<HTMLElement>("[data-tab]")].map((el) => el.dataset.tab!);
export const tabOf = (el: Element) => el.closest<HTMLElement>("[data-tab]")?.dataset.tab;

function findTarget(id: string): HTMLElement | null {
  const { flow } = useReaderState();
  if (!id) return null;
  let el = document.getElementById(id);
  const seen = new Set([id]);
  for (let alias = flow.value?.aliases.get(id); !el && alias && !seen.has(alias); alias = flow.value?.aliases.get(alias)) {
    seen.add(alias);
    el = document.getElementById(alias);
  }
  return el;
}

export function resolve(id: string): HTMLElement | null {
  const el = findTarget(id);
  const fold = el?.dataset.foldTarget ? document.getElementById(el.dataset.foldTarget) : el;
  if (fold instanceof HTMLDetailsElement && fold.hasAttribute("data-reading-fold")) fold.open = true;
  for (let parent = el?.parentElement; parent; parent = parent.parentElement) if (parent instanceof HTMLDetailsElement) parent.open = true;
  return el;
}

async function reveal(el: HTMLElement) {
  const owner = tabOf(el);
  if (owner && owner !== tab.value) {
    tab.value = owner;
    await nextTick();
  }
}

function focusOn(el: HTMLElement) {
  if (!el.matches("a[href], button, input, select, summary, textarea, [tabindex]")) el.tabIndex = -1;
  el.focus({ preventScroll: true });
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

export async function goTo(id: string, focus: boolean, replaceFragment = false, keepCard = false): Promise<boolean> {
  if (typingField(document.activeElement)) {
    heldMove = { id, focus, replaceFragment };
    return true;
  }
  const f = useReaderState().flow.value;
  if (f?.stage.has(id)) stageCards.delete(id);
  const existing = findTarget(id);
  const question = f?.question.get(id) ?? f?.question.get(existing?.closest<HTMLElement>("[data-reading]")?.dataset.reading ?? "");
  if (question?.open && !keepCard) stageCards.set(question.stage, question.id);
  document.dispatchEvent(new CustomEvent("flow-reveal", { detail: id }));
  await nextTick();
  openReaderFolds(findTarget(id), true);
  await nextTick();
  const el = resolve(id);
  if (!el) return false;
  const entering = tabOf(el) !== tab.value;
  await reveal(el);
  if (entering && (el.dataset.tab !== undefined || el.closest("[data-stage-card]")?.getAttribute("data-reading") === el.id)) {
    scrollTo({ top: 0, behavior: "instant" });
    keepSelectionAtCurrentScroll();
  } else bringIntoView(el);
  const stop = el.closest<HTMLElement>("[data-stop]");
  if (stop) current.value = stop.id;
  else markFromScroll();
  if (focus) focusOn(el);
  if (replaceFragment) history.replaceState(null, "", `#${id}`);
  return true;
}

export async function applyReaderUpdate(change: () => void) {
  const { flow } = useReaderState();
  const previous = flow.value;
  const anchor = readingAnchor();
  const focused = document.activeElement;
  change();
  const updated = flow.value;
  const oldCard = previous?.stageEntries.get(tab.value)?.openEntry;
  if (oldCard?.kind === "question" && !stageCards.has(tab.value)
    && previous?.question.get(oldCard.id)?.open && updated?.question.get(oldCard.id)?.open === false) {
    stageCards.set(tab.value, oldCard.id);
  }
  const question = previous && updated !== previous
    ? updated?.waiting.byStage.get(tab.value)?.items.findLast(({ q }) => !previous.question.has(q.id))?.q
    : undefined;
  await nextTick();
  if (focused instanceof HTMLElement && focused !== document.body && focused.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
  restoreReadingAnchor(anchor);
  if (question) await goTo(question.id, true, true);
}

async function select(el: HTMLElement | undefined) {
  if (!el) return;
  await reveal(el);
  place(el);
  current.value = el.id;
  history.replaceState(null, "", `#${el.id}`);
  focusOn(el);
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

function hidingDisclosure(el: Element): HTMLDetailsElement | undefined {
  for (let child = el; child.parentElement; child = child.parentElement) {
    const parent = child.parentElement;
    if (parent instanceof HTMLDetailsElement && !parent.open && child !== parent.querySelector(":scope > summary")) return parent;
  }
}

export function readingAnchor(): { el: HTMLElement; top: number } | undefined {
  const visible = (el: Element | null) => {
    const box = el?.getBoundingClientRect();
    return !!el && !!box && box.top < innerHeight && box.bottom > 0 && !hidingDisclosure(el);
  };
  const target = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
  const selected = current.value ? document.getElementById(current.value) : null;
  const el = visible(target) ? target : visible(selected) ? selected : stops().reverse().find((s) => s.getBoundingClientRect().top <= 0);
  return el ? { el, top: el.getBoundingClientRect().top } : undefined;
}

export function restoreReadingAnchor(anchor: ReturnType<typeof readingAnchor>) {
  if (!anchor?.el.isConnected) return;
  const moved = anchor.el.getBoundingClientRect().top - anchor.top;
  if (Math.abs(moved) >= 0.5) {
    scrollBy({ top: moved, behavior: "instant" });
  }
  keepSelectionAtCurrentScroll();
}

const readingDetail = "details:is([id], [data-reload-key]):not([data-navigation-fold])";
const readingDetails = () => document.querySelectorAll<HTMLDetailsElement>(readingDetail);
const detailKey = (el: HTMLDetailsElement) => el.id || JSON.stringify([el.parentElement?.closest("[id]")?.id, el.dataset.reloadKey]);
const generatedId = /^v-\d/;

function focusKey(el: Element): string | undefined {
  if (!(el instanceof HTMLElement)) return;
  if (el.dataset.reloadFocus) return `control:${el.dataset.reloadFocus}`;
  if (el.id && !generatedId.test(el.id)) return `id:${el.id}`;
  if (el.matches("summary") && el.parentElement instanceof HTMLDetailsElement && el.parentElement.matches(readingDetail)) {
    return `summary:${detailKey(el.parentElement)}`;
  }
  if (el instanceof HTMLAnchorElement && el.hasAttribute("href")) {
    const scope = el.closest("[id], details[data-reload-key]");
    return `link:${JSON.stringify([scope instanceof HTMLDetailsElement ? detailKey(scope) : scope?.id, el.getAttribute("href")])}`;
  }
}

function findFocus(key: string) {
  if (key.startsWith("id:")) return document.getElementById(key.slice(3));
  const matches = [...document.querySelectorAll<HTMLElement>("summary, [data-reload-focus], a[href]")].filter(el => focusKey(el) === key);
  return matches.length === 1 ? matches[0] : undefined;
}

function revealAncestors(el: HTMLElement | null | undefined) {
  for (let fold = el && hidingDisclosure(el); fold; fold = hidingDisclosure(fold)) fold.open = true;
}

export function captureReadingPlace() {
  const anchor = readingAnchor();
  const focused = document.activeElement;
  return {
    stageCard: stageCards.get(tab.value),
    readerFolds: [...readerFolds],
    resultRevisions: Array.from(document.querySelectorAll("[data-result-revision]"), el => el.id),
    hash: location.hash, tab: tab.value, current: current.value, y: scrollY,
    anchor: anchor?.el.id, top: anchor?.top,
    openDetails: [...readingDetails()].filter(el => el.open).map(detailKey),
    focusKey: focused ? focusKey(focused) : undefined,
    selection: focused instanceof HTMLTextAreaElement ? [focused.selectionStart, focused.selectionEnd] : undefined,
  };
}

export async function restoreReadingPlace(value: unknown): Promise<boolean> {
  const saved = savedState(value, { hash: "string", tab: "string", y: "number" }, { current: "string", openDetails: "list", folds: "list", readerFolds: "list", resultRevisions: "list", stageCard: "string", focusKey: "string", focus: "string", selection: "number pair", anchor: "string", top: "number" });
  if (!saved || saved.hash !== location.hash) return false;
  if (!tabs().includes(saved.tab)) return false;
  tab.value = saved.tab;
  if (saved.stageCard) stageCards.set(saved.tab, saved.stageCard);
  for (const fold of saved.readerFolds ?? []) if (typeof fold === "string") setReaderFold(fold, true);
  if (saved.current !== undefined) current.value = saved.current;
  await nextTick();
  const fragment = saved.hash.length > 1 ? decodeURIComponent(saved.hash.slice(1)) : "";
  const id = saved.anchor || fragment;
  if (id) document.dispatchEvent(new CustomEvent("flow-reveal", { detail: id }));
  const revisions = saved.resultRevisions ?? (fragment !== id ? [fragment] : []);
  for (const revision of revisions) {
    if (typeof revision === "string" && revision) document.dispatchEvent(new CustomEvent("flow-reveal", { detail: revision }));
  }
  await nextTick();
  if (saved.openDetails) {
    const open = new Set(saved.openDetails);
    for (const el of readingDetails()) {
      if (el.open !== open.has(detailKey(el))) el.open = !el.open;
      if (!saved.readerFolds && el.open) openReaderFolds(el, false);
    }
    if (!saved.readerFolds) {
      for (const panel of document.querySelectorAll<HTMLElement>("[data-reader-fold-panel]")) {
        if (open.has(panel.dataset.readerFoldPanel)) openReaderFolds(panel, false);
      }
    }
  } else {
    // Before this format, `details` held ordinals in a layout that no longer exists.
    // Restore only the old ID-based folds, anchor, and focus.
    for (const id of saved.folds ?? []) {
      const el = typeof id === "string" && document.getElementById(id);
      if (el instanceof HTMLDetailsElement && el.hasAttribute("data-reading-fold")) el.open = true;
    }
  }
  const anchor = saved.openDetails ? findTarget(id) : resolve(id);
  const field = saved.focusKey ? findFocus(saved.focusKey)
    : saved.focus && !generatedId.test(saved.focus) ? document.getElementById(saved.focus) : null;
  if (!saved.openDetails) revealAncestors(field);
  if (!saved.readerFolds) {
    openReaderFolds(anchor, !saved.openDetails);
    openReaderFolds(field, false);
    await nextTick();
  }
  await document.fonts.ready;
  await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  field?.focus({ preventScroll: true });
  if (field instanceof HTMLTextAreaElement && saved.selection) field.setSelectionRange(saved.selection[0], saved.selection[1]);
  scrollTo({ top: saved.y, behavior: "instant" });
  if (anchor && saved.top !== undefined && !hidingDisclosure(anchor)) restoreReadingAnchor({ el: anchor, top: saved.top });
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
type Move = { id: string; focus: boolean; replaceFragment: boolean };
let heldMove: Move | undefined;
let typing: { field: HTMLElement; scroll: number; stop: string | undefined; hash: string } | undefined;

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
    openMenu.value = openMenu.value === name ? undefined : name;
    return;
  }
  if (openMenu.value) return;
  if (e.key === "n") {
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
  if (location.hash !== `#${id}`) history.pushState(null, "", `#${id}`);
  openMenu.value = undefined;
  void goTo(id, true, false, !!a.closest('[data-menu="Contents"]'));
}
