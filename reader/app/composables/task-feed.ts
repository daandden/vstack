import { reloadReader } from "~/composables/reload";

export function useTaskFeed<T>(url: () => string | undefined, initial?: T) {
  const data = shallowRef<T | undefined>(initial);
  const unreachable = shallowRef(false);
  const updateWaiting = shallowRef(false);
  onMounted(() => watch(url, (href, _, onCleanup) => {
    if (!href) return;
    const controller = new AbortController();
    const loadedReader = initial === undefined ? undefined
      : document.querySelector<HTMLMetaElement>('meta[name="flow-reader-generation"]')?.content;
    let timer: ReturnType<typeof setTimeout>;
    onCleanup(() => { controller.abort(); clearTimeout(timer); });
    async function refresh(path: string) {
      try {
        const response = await fetch(path, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) });
        if (!response.ok) throw new Error(`The Local Flow host answered ${response.status}`);
        if (controller.signal.aborted) return;
        const nextReader = response.headers.get("X-Flow-Reader-Generation");
        updateWaiting.value = !!loadedReader && !!nextReader && nextReader !== loadedReader;
        if (updateWaiting.value) {
          try { reloadReader(); return; } catch { /* Keep the list until the reading position can be saved. */ }
        }
        const next = await response.json() as T;
        if (!controller.signal.aborted) { data.value = next; unreachable.value = false; }
      } catch {
        if (!controller.signal.aborted) unreachable.value = true;
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 4000, path);
      }
    }
    if (initial) timer = setTimeout(refresh, 4000, href);
    else void refresh(href);
  }, { immediate: true }));
  return { data, unreachable, updateWaiting };
}
