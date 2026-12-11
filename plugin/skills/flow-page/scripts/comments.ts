import type { FlowStore } from "./store.ts";
import type { State } from "./model.ts";

export type CommentAnchor = { kind: "block" } | { kind: "entry"; entry: string } | { kind: "text"; quote: string };
export type ReaderComment = { id: string; stage: string; result: string; revision: number; edit?: number | null; version_unknown?: true; anchor: CommentAnchor; text: string; time: string };
export type Comments = { version: 1; comments: ReaderComment[] };

function inferVersions(saved: Comments, state: State | undefined): Comments {
  if (!saved.comments.some(c => c.edit === undefined && !c.version_unknown)) return saved;
  if (!state) return saved;
  for (const comment of saved.comments) {
    if (comment.edit !== undefined || comment.version_unknown) continue;
    const versions = [...state.history, ...state.results].filter(r => r.id === comment.result && (r.revision ?? 1) === comment.revision);
    const at = Date.parse(comment.time);
    const preceding = versions.filter(r => Number.isFinite(at) && Date.parse(r.captured ?? "") < at);
    const tied = versions.some(r => Date.parse(r.captured ?? "") === at);
    const dated = versions.every(r => Number.isFinite(Date.parse(r.captured ?? "")));
    const inferred = versions.length === 1 ? versions[0] : dated && !tied && preceding.length === 1 ? preceding[0] : undefined;
    if (inferred) comment.edit = inferred.edit ?? null;
    else comment.version_unknown = true;
  }
  return saved;
}

export function readComments(store: FlowStore, id: string): Comments {
  return inferVersions(store.readComments(id), store.read(id));
}
