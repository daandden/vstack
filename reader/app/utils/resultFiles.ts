import type { Attachment, Block, ResultView } from '#flow/model.ts';
import { esc, inline, inlineLinkLabel, size } from './format';

/** Where the canonical copy of a Result is, and which revision of it the page captured. */
export function canonicalSource({ canonical: c }: ResultView) {
  if (!c) return '';
  if ('file' in c) return ` from <code>${esc(c.file)}</code> at sha256 <code>${c.sha256.slice(0, 12)}</code>`;
  if ('commit' in c) return ` from commit <code>${esc(c.commit.slice(0, 12))}</code>`;
  return ` from ${inline(c.tracker)} at <code>${esc(c.revision)}</code>`;
}

function preview(a: Attachment) {
  return a.availability === 'captured' && (a.type === 'image' || a.type === 'video' || a.type === 'svg' || a.type === 'mermaid');
}

export function mediaSection(result: ResultView) {
  const doc = result.doc;
  if (!doc || doc.sections.length !== 1 || doc.citations.length || doc.limitations.length || !doc.figures.length) return;
  const section = doc.sections[0]!;
  const { blocks } = section;
  if (blocks.every((b): b is Extract<Block, { prose: string } | { figure: string }> =>
    'prose' in b || ('figure' in b && result.shown.some(a => a.id === b.figure && a.availability === 'captured' && (a.type === 'image' || a.type === 'video'))))) {
    return { anchor: section.anchor, heading: section.heading, blocks };
  }
}

export function filesFor(result: ResultView, shown: Map<string, Attachment>) {
  const section = mediaSection(result);
  const blocks = section?.blocks.map((block, i) => {
    const anchor = `${section.anchor}-f${i + 1}`;
    if ('prose' in block) return { anchor, prose: block.prose };
    const a = shown.get(block.figure)!;
    const before = section.blocks[i - 1];
    const labelled = before && 'prose' in before && before.prose.replace(/\*\*|`/g, '') === a.caption;
    return { anchor, a, labelled };
  });
  const media: { anchor: string; a: Attachment }[] = [];
  let lead: typeof media[number] | undefined;
  const files = [];
  for (const a of result.shown) {
    if (!result.attachments?.includes(a.id) || a.id === result.artifact || result.doc?.figures.includes(a.id)
        || result.comparison?.alternatives.some(side => side.attachments?.includes(a.id))) continue;
    const anchor = `${result.anchor}-${a.id}`;
    if (preview(a)) {
      if (!lead && result.doc && !section && a.type !== 'video') lead = { a, anchor };
      else media.push({ a, anchor });
      continue;
    }
    const download = a.availability === 'captured' && a.file ? { href: `assets/${a.file}`, name: a.name, size: a.size === undefined ? undefined : size(a.size) } : undefined;
    const viewer = a.runtime === 'local-app' || a.runtime === 'html';
    const status = a.reason ? `missing: ${a.reason}` : a.launch && !viewer ? `run it yourself: ${a.launch}` : '';
    files.push({ a, anchor, download, status: inlineLinkLabel(status), missing: !!a.reason, viewer });
  }
  return { section, blocks, lead, media, files };
}
