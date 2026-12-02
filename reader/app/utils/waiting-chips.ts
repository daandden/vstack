import type { Flow } from "./flow";

export function waitingChips(flow: Flow, stage: string, current: string | undefined) {
  const group = flow.waiting.byStage.get(stage);
  const queue = group?.items ?? [];
  const stages = flow.stageGroups.waiting;
  const other = group ? stages.filter(s => s.stage.id !== stage) : stages;
  return {
    queue, other, selected: queue.find(({ q }) => q.id === current),
    questionCount: group?.count ?? 0, stageCount: other.length,
  };
}

export function packWaitingChips(view: ReturnType<typeof waitingChips>, width: number, sizes: number[]) {
  const { queue, other, selected, questionCount, stageCount } = view;
  const reserve = Number(!!selected);
  const n = questionCount - reserve;
  const [chip = 0, open = 0, waiting = 0, more = 0, gap = 0] = sizes;
  let questions = 0, stages = 0;
  let openCount = false, waitingCount = false;
  if (chip && width) {
    const size = (qs: number, sts: number, hasOpen: boolean, hasMore: boolean) => {
      const count = reserve + qs + sts + Number(hasOpen) + Number(hasMore);
      return (reserve + qs) * chip + sts * waiting + Number(hasOpen) * open + Number(hasMore) * more
        + Math.max(0, count - 1) * gap;
    };
    openCount = n > 0 && size(0, 0, true, false) <= width;
    waitingCount = stageCount > 0 && size(0, 0, openCount, true) <= width;
    const fits = (qs: number, sts: number) => size(qs, sts, openCount && qs < n, waitingCount && sts < stageCount) <= width;
    if (stageCount && fits(0, 1)) stages = 1;
    questions = Math.min(n, Math.floor(width / chip));
    while (questions && !fits(questions, stages)) questions--;
    for (let i = Math.min(3, stageCount); i > stages; i--) {
      if (fits(questions, i)) { stages = i; break; }
    }
  }
  let rest = questions;
  return {
    questions: questions === n ? queue : queue.filter(item => item === selected || rest-- > 0),
    stages: other.slice(0, stages),
    openCount: openCount && questions < n,
    waitingCount: waitingCount && stages < stageCount,
    hiddenQueue: n - questions,
    hiddenStages: stageCount - stages,
  };
}
