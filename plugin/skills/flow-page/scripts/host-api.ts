import type { QuestionView, View } from "./model.ts";
import type { Runtimes } from "./live.ts";
import type { Progress } from "./progress.ts";
export type { Observations } from "./observations.ts";
export type { Learning } from "./learning.ts";

export type Content = Omit<View, "questions"> & { questions: QuestionView[]; runtimes: Runtimes; project: string; allTasksUrl: string };
export type TaskRow = {
  id: string;
  title: string;
  url: string;
  activity: { since: number; exact: boolean };
  waiting: { count: number; oldest?: { id: string; title: string; kind: "question" | "blocker"; time?: string; hint?: string } };
  now?: string;
  agent?: { id: string; name: string };
  closed?: string;
  reached?: Progress["reached"];
  path?: View["path"];
  pathStages: Record<string, { label: string; waiting: boolean }>;
};
export type AllTasks = {
  groups: { needsYou: TaskRow[]; working: TaskRow[]; stalled: TaskRow[]; quiet: TaskRow[] };
  waitingCount: number;
  asOf: number;
};
export type Versions = { revision: number; observationVersion: string; hostGeneration: string; readerGeneration: string };
export type PickerPresence = { key: string; flow: string; stage: string; session: string; picker: string; questions: string[]; expires: number };
export type Presence = { presences: PickerPresence[] };
export type HostError = { error: string };

