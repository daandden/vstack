export type Attempt = { id: string; result: string; revision: number; question: string; answer: string; correct: boolean; time: string };
export type Learning = { version: 1; attempts: Attempt[]; completed: { result: string; revision: number }[] };
