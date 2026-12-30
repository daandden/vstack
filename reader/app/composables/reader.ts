import { flowOf, type Content, type Flow, type Observations } from "~/utils/flow";
import type { PickerPresence, Versions } from "#flow/host-api.ts";
import { reloadReader } from "~/composables/reload";

export function useReaderState() {
  return {
    flow: useState<Flow | undefined>("flow"),
    observations: useState<Observations | undefined>("flow-observations"),
    pickers: useState<PickerPresence[]>("flow-pickers", () => []),
    failure: useState<string | undefined>("flow-failure"),
    connection: useState<"connecting" | "live" | "reconnecting">("flow-connection", () => "connecting"),
    updateFailure: useState<string | undefined>("flow-update-failure"),
  };
}

const here = (path: string) => new URL(path, location.href);

async function fetchJson<T>(path: string): Promise<T> {
  const r = await fetch(here(path), { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`the Local Flow host answered ${r.status}`);
  return (await r.json()) as T;
}

export function startReader(applyUpdate: (change: () => void) => Promise<void>, follow: (pickers: PickerPresence[]) => Promise<void>) {
  const { flow, observations, pickers, failure, connection, updateFailure } = useReaderState();
  let seenObservations: string | undefined;
  let seenHost = document.querySelector<HTMLMetaElement>('meta[name="flow-host-generation"]')?.content;
  const loadedReader = document.querySelector<HTMLMetaElement>('meta[name="flow-reader-generation"]')?.content;
  let seenReader = loadedReader;
  const poll = async () => {
    try {
      const versions = await fetchJson<Versions>("versions");
      if (seenReader && versions.readerGeneration !== seenReader) {
        try {
          reloadReader();
          return;
        } catch {
          if (!updateFailure.value) await applyUpdate(() => {
            updateFailure.value = "A reader update is waiting until this page can save where you were.";
          });
        }
      } else if (updateFailure.value) await applyUpdate(() => { updateFailure.value = undefined; });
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
        p.stage !== pickers.value[i]?.stage || p.question !== pickers.value[i]?.question)) {
        await applyUpdate(() => { pickers.value = live; });
      }
      await follow(live);
      if (replaced || versions.observationVersion !== seenObservations) {
        const next = await fetchJson<Observations>("observations");
        await applyUpdate(() => { observations.value = next; });
        seenObservations = versions.observationVersion;
      }
      failure.value = undefined;
      if (connection.value !== "live") await applyUpdate(() => { connection.value = "live"; });
    } catch (e) {
      if (!flow.value) failure.value = (e as Error).message;
      if (connection.value !== "reconnecting") await applyUpdate(() => { connection.value = "reconnecting"; });
    } finally {
      setTimeout(poll, connection.value === "live" ? 500 : 2000);
    }
  };
  void poll();
}
