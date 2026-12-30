import type { ComparisonView, ResultView } from '#flow/model.ts';
import { askLabel, hasRows, type Flow } from './flow';
import { eventRowTime, eventTime, inline, inlineLinkLabel, OUTCOME_LABELS, prose, SHAPE_LABELS, shortReadingTime } from './format';
import { mediaSection } from './resultFiles';

export const paragraphs = (text: string) => prose(text).replace(/<p>\*\*((?:[^*<]|<code>[^<]*<\/code>)+)\*\*/g, '<p><strong>$1</strong>');

export function rowHeader(result: ResultView, flow: Flow) {
  if (!hasRows(result) && !result.script) return;
  const links = result.questions.map(id => {
    const stage = flow.question.get(id)?.stage;
    const other = stage && stage !== result.stage && flow.stage.get(stage);
    return { id, label: askLabel(flow, id) + (other ? ` in ${other.label}` : '') };
  });
  return {
    links, label: result.script ? 'Proof' : result.demo || result.rows ? SHAPE_LABELS.demo : mediaSection(result)?.heading ?? result.label ?? SHAPE_LABELS[result.shape],
    time: result.captured && shortReadingTime(result.captured),
    summary: !result.script && result.summary && paragraphs(result.summary),
  };
}

const statusStates: Record<string, string> = {
  works: 'succeeded', finished: 'finished', passed: 'succeeded', closed: 'closed', merged: 'finished',
  active: 'in-progress', open: 'in-progress', reopened: 'reopened', waiting: 'waiting', pending: 'unknown',
  failed: 'failed', blocked: 'blocked', unresolved: 'unresolved', picked: 'picked', interpreted: 'resolved',
  retired: 'retired', 'not started': 'not-started', skipped: 'skipped', unknown: 'unknown',
};

export function tableFor(r: ResultView) {
  const columns = r.columns!.map(c => typeof c === 'string' ? { label: c, type: 'text' } : c);
  const ticketFields = ['no.', 'ticket', 'what you get', 'starts after', 'size'];
  const tickets = columns.length === ticketFields.length && columns.every((c, i) => c.label.toLowerCase() === ticketFields[i]);
  const linked = r.entries.some(e => e.questions.length);
  const rows = r.entries.map(entry => {
    const values = entry.cells as string[];
    const cells = values.map((value, i) => {
      const column = columns[i]!;
      const key = column.type === 'status' && value.trim().toLowerCase();
      return { ...column, value: inline(value), state: key && Object.hasOwn(statusStates, key) ? statusStates[key] : undefined };
    });
    const ticket = tickets && !entry.correction && !entry.corrects.length ? {
      name: cells[1]!.value, description: cells[2]!.value,
      facts: [cells[0]!.value, cells[4]!.value, values[3] === 'nothing' ? 'starts first' : `after ${cells[3]!.value}`].join(' · '),
    } : undefined;
    return { entry, cells, ticket };
  });
  return { columns, tickets, rows, linked };
}

export function comparisonFor(c: ComparisonView) {
  const width = c.alternatives.length;
  const complete = c.max_score !== undefined && c.cells.every(cell => cell.assessment?.score !== undefined);
  const maximum = complete ? Number((c.max_score! * c.criteria.length).toPrecision(15)) : undefined;
  const alternatives = c.alternatives.map(a => ({
    ...a, name: inlineLinkLabel(a.name), source: inline(a.name), chosen: a.ref === c.verdict.alternative, total: 0,
  }));
  const rows = c.criteria.map((criterion, i) => {
    const cells = alternatives.map((alternative, j) => {
      const cell = c.cells[i * width + j]!;
      if (complete) alternative.total += cell.assessment!.score!;
      const finding = cell.assessment?.finding;
      return { ...cell, alternative, finding: finding && (finding.includes('\n') || finding.startsWith('- ') ? prose(finding) : inline(finding)) };
    });
    const first = cells[0]!.assessment;
    const equal = first?.score !== undefined && cells.every(cell => cell.assessment?.score === first.score);
    const sameReason = equal && cells.every(cell => cell.assessment?.finding === first.finding && !cell.assessment.evidence);
    return { ...criterion, cells, equal, sameReason, first };
  });
  const chosen = alternatives.find(a => a.chosen);
  const totals = maximum === undefined ? [] : alternatives.toSorted((a, b) => Number(b.chosen) - Number(a.chosen) || b.total - a.total);
  for (const a of totals) a.total = Number(a.total.toPrecision(15));
  const equal = rows.filter(row => row.equal);
  const shared = equal.map((row, i) => {
    const before = !i ? '' : i === equal.length - 1 ? ' and ' : ', ';
    const points = i ? '' : row.first!.score === 1 ? ' point' : ' points';
    const reason = row.sameReason && row.name !== row.first!.finding ? `: ${row.first!.finding}` : '';
    const title = `${row.first!.score}${points} for ${row.name}${row.description ? `: ${row.description}` : ''}${reason}`;
    const end = i === equal.length - 1 && !/[.!?]$/.test(title) ? '.' : '';
    const details = row.cells.map(({ anchor, alternative, assessment }, j) => ({
      anchor, html: row.sameReason ? '' : `${j ? '; ' : ': '}${alternative.name}: ${inline(assessment!.finding)}${assessment!.evidence ? ` ${inline(assessment!.evidence)}` : ''}`,
    }));
    return { anchor: row.anchor, before, title: inline(title + (row.sameReason ? end : '')), details };
  });
  const distinct = rows.filter(row => !row.equal);
  const method = [c.method, c.limits].filter(Boolean).join(' ');
  return {
    alternatives, chosen, totals, maximum, shared, distinct,
    sharedLead: `${width === 2 ? 'Both' : width === 3 ? 'All three' : `All ${width}`} ${distinct.length ? 'also ' : ''}got`,
    method: method && paragraphs(method), showVerdict: !chosen || !complete,
    sources: alternatives.filter(a => a.source !== a.name).map(a => a.source),
    sides: alternatives.filter(a => a.attachments?.length),
  };
}

export function timelineFor(r: ResultView) {
  let previous = r.captured;
  let milestoneTime = previous;
  let notes = 0;
  const rows = r.entries.map(entry => {
    const outcome = entry.outcome as string | { state: string; text: string };
    const state = typeof outcome === 'string' ? outcome : outcome.state;
    const label = typeof outcome === 'string' ? OUTCOME_LABELS[state] : outcome.text;
    const time = entry.time as string | undefined;
    const note = state === 'noted';
    if (note) notes++;
    const fullTime = time && eventTime(time);
    const short = time && eventRowTime(time, previous);
    const milestone = time && eventRowTime(time, milestoneTime);
    if (time) {
      previous = time;
      if (!note) milestoneTime = time;
    }
    const evidence = entry.evidence as string | undefined;
    const detail = [entry.detail, evidence].filter(Boolean).join(' ');
    const attachments = ((entry.attachments as string[] | undefined) ?? []).map(id => r.shown.find(a => a.id === id)).filter(a => a !== undefined);
    return {
      entry, state, label, title: String(entry.title), time: short, milestone, note,
      fullTime, detail: detail && paragraphs(detail), attachments,
      expandable: !!(detail || attachments.length || entry.questions.length || entry.correction || entry.corrects.length),
    };
  });
  const summary = rows.length > 6 && notes > 0 && notes < rows.length;
  return { rows, summary, allId: `${r.anchor}-all` };
}
