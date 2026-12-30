import { flowOf, type Content, type Flow, type Observations } from "~/utils/flow";
import type { PickerPresence, Versions } from "#flow/host-api.ts";
import { saveReaderState, savedState } from "~/composables/reload";
import type { ReadFailure } from "~/utils/page";

export function useReaderState() {
  return {
    flow: useState<Flow | undefined>("flow"),
    observations: useState<Observations | undefined>("flow-observations"),
    pickers: useState<PickerPresence[]>("flow-pickers", () => []),
    failure: useState<ReadFailure | undefined>("flow-failure"),
    update: useState<"ready" | "blocked" | undefined>("flow-reader-update"),
  };
}

const here = (path: string) => new URL(path, location.href);
const headingKey = () => `flow-reader:heading:${location.pathname}`;

export function previousHeading() {
  try {
    return savedState(JSON.parse(sessionStorage.getItem(headingKey()) ?? "null"), { title: "string" }, { goal: "string" });
  } catch { return undefined; }
}

class ConnectionFailure extends Error {}

async function fetchJson<T>(path: string): Promise<T> {
  const r = await fetch(here(path), { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(5000) })
    .catch((error: Error) => { throw new ConnectionFailure(error.message); });
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${await r.text() || r.statusText}`);
  return (await r.json()) as T;
}

export function startReader(applyUpdate: (change: () => void) => Promise<void>, follow: (pickers: PickerPresence[]) => Promise<void>) {
  const { flow, observations, pickers, failure, update } = useReaderState();
  watch(update, (pending, _, cleanup) => {
    if (!pending) return;
    const save = () => { try { saveReaderState(); } catch {} };
    addEventListener("beforeunload", save);
    cleanup(() => removeEventListener("beforeunload", save));
  }, { flush: "sync" });
  watch([() => flow.value?.flow.title, () => flow.value?.flow.goal], ([title, goal]) => {
    if (!title) return;
    try { sessionStorage.setItem(headingKey(), JSON.stringify({ title, goal })); } catch {}
  }, { immediate: true });
  let seenObservations: string | undefined;
  let seenHost = document.querySelector<HTMLMetaElement>('meta[name="flow-host-generation"]')?.content;
  const loadedReader = document.querySelector<HTMLMetaElement>('meta[name="flow-reader-generation"]')?.content;
  let seenReader = loadedReader;
  const poll = async () => {
    try {
      const versions = await fetchJson<Versions>("versions");
      const newer = seenReader && versions.readerGeneration !== seenReader;
      if (!!newer !== !!update.value) {
        await applyUpdate(() => { update.value = newer ? "ready" : undefined; });
      }
      seenReader ??= versions.readerGeneration;
      const replaced = seenHost !== undefined && versions.hostGeneration !== seenHost;
      if (!flow.value || replaced || versions.revision > flow.value.revision) {
        const next = await fetchJson<Content>("content");
        if (!flow.value || next.revision >= flow.value.revision) {
          const updated = flowOf(next);
          await applyUpdate(() => { flow.value = updated; });
        }
      }
      seenHost = versions.hostGeneration;
      const live = versions.presences ?? [];
      if (pickers.value.length !== live.length || live.some((p, i) =>
        p.picker !== pickers.value[i]?.picker || p.stage !== pickers.value[i]?.stage || p.question !== pickers.value[i]?.question)) {
        await applyUpdate(() => { pickers.value = live; });
      }
      await follow(live);
      if (replaced || versions.observationVersion !== seenObservations) {
        const next = await fetchJson<Observations>("observations");
        await applyUpdate(() => { observations.value = next; });
        seenObservations = versions.observationVersion;
      }
      if (failure.value) await applyUpdate(() => { failure.value = undefined; });
    } catch (e) {
      const problem: ReadFailure = e instanceof ConnectionFailure ? { offline: true } : { offline: false, error: (e as Error).message };
      if (problem.offline !== failure.value?.offline || problem.error !== failure.value?.error) {
        await applyUpdate(() => { failure.value = problem; });
      }
    } finally {
      setTimeout(poll, failure.value ? 2000 : 500);
    }
  };
  void poll();
}
