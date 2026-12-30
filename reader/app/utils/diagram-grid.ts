import type { DiagramModel } from "pele";
import type { InjectionKey, Ref } from "vue";

export type Legend = { label: string; colour: string }[];
export const figureView: InjectionKey<{ zoomed: Ref<boolean>; legend: Ref<Legend>; scale: Ref<number> }> = Symbol("figure view");

// Pele places labels in the gaps between blocks. Repeated labels can instead
// key the routes below the drawing, leaving room for parallel and return paths.
export function alignDiagramGrid(svg: SVGSVGElement, model: Extract<DiagramModel, { type: "block" }>) {
  const columns = model.root.columns;
  const nodes = [...svg.querySelectorAll<SVGGElement>(".pele-node")];
  if (!columns || !nodes.length || model.title || nodes.length !== model.blocks.length || !model.edges.length
    || !model.blocks.every(b => b.type === "square" && b.widthInColumns === 1 && b.label?.includes("<br"))
    || !model.edges.every(e => e.label && e.arrowTypeEnd === "arrow_point" && e.arrowTypeStart === "arrow_open")) return;
  const labels = [...new Set(model.edges.map(e => e.label!))];
  const inks = ["blue", "yellow-text", "subtext0", "teal", "mauve", "peach"];
  if (labels.length === model.edges.length || labels.length > inks.length) return;
  const legend = labels.map((label, i) => ({ label, colour: `var(--color-${inks[i]})` }));
  const boxes = nodes.map(node => node.querySelector("rect")!);
  const width = Math.max(236, ...boxes.map(box => Math.ceil(box.width.baseVal.value)));
  const height = Math.max(...boxes.map(box => box.height.baseVal.value));
  const right = columns * (width + 34) - 34;
  const bottom = Math.ceil(nodes.length / columns) * (height + 30) - 30;
  const centres = new Map<string, { x: number; y: number }>();
  for (const [i, node] of nodes.entries()) {
    const x = i % columns * (width + 34), y = Math.floor(i / columns) * (height + 30);
    centres.set(node.dataset.id!, { x: x + width / 2, y: y + height / 2 });
    node.setAttribute("transform", `translate(${x} ${y})`);
    const rect = boxes[i]!;
    rect.setAttribute("x", "0.5");
    rect.setAttribute("y", "0.5");
    rect.setAttribute("width", String(width - 1));
    rect.setAttribute("height", String(height - 1));
    for (const [row, line] of node.querySelectorAll("tspan").entries()) {
      line.setAttribute("x", "12");
      line.setAttribute("y", String(row ? 23 + row * 20 : 22));
    }
  }
  const pairs = Map.groupBy(model.edges, edge => [edge.start, edge.end].sort().join("\n"));
  const paths = new Map([...svg.querySelectorAll<SVGGElement>(".pele-edge")].map(edge => [edge.dataset.id, edge]));
  for (const pair of pairs.values()) for (const [i, edge] of pair.entries()) {
    const group = paths.get(edge.id)!;
    const from = centres.get(edge.start!)!, to = centres.get(edge.end!)!;
    const dx = to.x - from.x, dy = to.y - from.y;
    const lane = (i + 1) / (pair.length + 1) - 0.5;
    let path: string, x: number, y: number, angle: number;
    if (!dy && Math.abs(dx) > width + 34) {
      x = to.x; y = to.y + height / 2 + 1; angle = -90;
      path = `M${from.x} ${from.y + height / 2}V${bottom + 22}H${x}V${y}`;
    } else if (!dx && Math.abs(dy) > height + 30) {
      x = to.x + width / 2 + 1; y = to.y; angle = 180;
      path = `M${from.x + width / 2} ${from.y}H${right + 11}V${y}H${x}`;
    } else if (!dy) {
      x = to.x - Math.sign(dx) * (width / 2 + 1); y = from.y + lane * height; angle = dx > 0 ? 0 : 180;
      path = `M${from.x + Math.sign(dx) * width / 2} ${y}H${x}`;
    } else {
      x = to.x + lane * width; y = to.y - Math.sign(dy) * (height / 2 + 1); angle = dy > 0 ? 90 : -90;
      path = `M${from.x + lane * width} ${from.y + Math.sign(dy) * height / 2}V${(from.y + to.y) / 2}H${x}V${y}`;
    }
    group.style.stroke = legend[labels.indexOf(edge.label!)]!.colour;
    group.querySelector("path")!.setAttribute("d", path);
    const marker = group.querySelector(".pele-marker")!;
    marker.setAttribute("d", "M-7 -4.5L0 0L-7 4.5");
    marker.setAttribute("transform", `translate(${x} ${y}) rotate(${angle})`);
    marker.setAttribute("stroke", "inherit");
    marker.setAttribute("fill", "none");
  }
  svg.querySelector(".pele-edge-labels")?.remove();
  svg.setAttribute("viewBox", `0 0 ${right + 13} ${bottom + 26}`);
  svg.removeAttribute("height");
  svg.style.width = "100%";
  const css = `
    :host { inline-size: 100%; }
    svg { background: transparent; min-width: ${right}px; }
    .pele-edges { stroke-width: 1.5; }
    .pele-node rect { fill: var(--color-mantle) !important; fill-opacity: 1 !important; rx: 6px !important; }
    .pele-node rect[stroke="var(--_b)"] { stroke: var(--color-surface1); }
    .pele-node.warn rect { stroke: var(--color-yellow-text) !important; }
    .pele-label { text-anchor: start; }
    .pele-label tspan:first-child { font-weight: var(--font-weight-semibold); }
    .pele-label tspan + tspan { fill: var(--color-subtext0); }
    :host([data-fit]) { overflow: visible; }
    :host([data-fit]) svg { min-width: 0; width: 100cqi !important; overflow: visible; }
  `;
  return { legend, css };
}
