import type { QuestionView, View } from "./model.ts";
import type { Runtimes } from "./live.ts";
export type { Observations } from "./observations.ts";
import type { Learning } from "./learning.ts";

export type Content = Omit<View, "questions"> & { questions: QuestionView[]; runtimes: Runtimes; project: string; learning: Learning };
export type Versions = Presence & { revision: number; observationVersion: string; hostGeneration: string; readerGeneration: string };
export type PickerPresence = {
  key: string; flow: string; stage: string; session: string; picker: string; questions: string[]; expires: number;
  question?: string; sequence?: number;
};
export type Presence = { presences: PickerPresence[] };
export type HostError = { error: string };

