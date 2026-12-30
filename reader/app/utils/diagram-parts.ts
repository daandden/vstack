import type { DiagramModel } from "pele";

type Edge = { start: string; end: string; text: string; role?: string; dashed?: boolean };
type Part = { id: string; label: string; detail?: string; role?: string; next?: Edge; branches?: string[] };
export type DiagramGroup = { id: string; title?: string; parts: Part[]; notes?: boolean };

function label(id: string, text: string, role?: string): Part {
  const [name, ...lines] = text.split(/<br\s*\/?>/i);
  return { id, label: name!, detail: lines.join(" "), role };
}

/** Two or three separate paths under their own titles, such as before and after, read best side by side. */
export const inColumns = (groups: DiagramGroup[] | undefined) => !!groups && (groups.length === 2 || groups.length === 3)
  && groups.every(({ title, parts }) => title && parts.length > 1 && parts.every((part, i) => !part.branches && !!part.next === i < parts.length - 1));

export function diagramParts(model: DiagramModel, focus: string[]) {
  if (model.type !== "flowchart" && model.type !== "block") return;
  const parts = new Map<string, Part>();
  const edges: Edge[] = [];
  const groups = new Map<string, DiagramGroup>();
  const membership = new Map<string, string>();
  if (model.type === "flowchart") {
    for (const { id, text, classes } of model.nodes.values()) parts.set(id, label(id, text ?? id, classes[0]));
    for (const { start, end, text, classes, stroke } of model.edges) edges.push({ start, end, text, role: classes[0], dashed: stroke === "dotted" });
    for (const { id, title, nodes } of model.subgraphs) {
      groups.set(id, { id, title, parts: [] });
      for (const node of nodes) membership.set(node, id);
    }
  } else {
    for (const block of model.blocks) if (block.label) parts.set(block.id, label(block.id, block.label, block.classes?.[0]));
    for (const edge of model.edges) if (edge.start && edge.end) edges.push({ start: edge.start, end: edge.end, text: edge.label ?? "" });
  }
  if (!edges.length) return;
  for (const id of focus) {
    const part = parts.get(id);
    if (part) part.role = "focus";
  }
  const targets = new Set<string>();
  const outgoing = new Map<string, Edge[]>();
  for (const edge of edges) {
    if (!parts.has(edge.start) || !parts.has(edge.end)) return;
    targets.add(edge.end);
    const from = outgoing.get(edge.start);
    if (from) from.push(edge);
    else outgoing.set(edge.start, [edge]);
  }
  const seen = new Set<string>();
  const order = new Set<DiagramGroup>();
  function visit(id: string) {
    if (seen.has(id)) return;
    seen.add(id);
    const part = parts.get(id)!;
    const key = membership.get(id) ?? "";
    if (!groups.has(key)) groups.set(key, { id: key, title: model.title, parts: [] });
    const group = groups.get(key)!;
    order.add(group);
    group.parts.push(part);
    const links = outgoing.get(id) ?? [];
    const first = links[0];
    if (links.length === 1 && first && !seen.has(first.end) && (membership.get(first.end) ?? "") === key) part.next = first;
    else if (links.length) part.branches = links.map(edge => [edge.text, parts.get(edge.end)!.label].filter(Boolean).join(": "));
    for (const edge of links) visit(edge.end);
  }
  for (const id of parts.keys()) if (!targets.has(id)) visit(id);
  for (const id of parts.keys()) visit(id);
  for (const group of order) group.notes = !!group.title && !group.parts.some(part => part.next || part.branches);
  return [...order];
}
