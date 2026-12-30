// Keep Pele's paths, labels and vertical layout. Each independent edge gets the
// centre of its row, with equal space on either side for the two explanations.
export function alignDiagramRows(svg: SVGSVGElement, enlarged = false) {
  const nodes = svg.querySelectorAll<SVGGElement>(".pele-node");
  const centre = svg.querySelector<SVGRectElement>(".pele-edge-label rect")!;
  const x = centre.x.baseVal.value + centre.width.baseVal.value / 2;
  let halfGap = Infinity, column = 0;
  for (const node of nodes) {
    const width = node.querySelector("rect")!.width.baseVal.value;
    const offset = node.transform.baseVal.getItem(0).matrix;
    halfGap = Math.min(halfGap, Math.abs(x - offset.e) - width / 2);
    column = Math.max(column, width);
  }
  if (enlarged) {
    const pitch = 114;
    const height = nodes.length / 2 * pitch - 22;
    svg.height.baseVal.value = height + 2;
    const move = (selector: string) => {
      for (const [i, group] of svg.querySelectorAll<SVGGElement>(selector).entries()) {
        group.style.transform = `translateY(${i * pitch + 47 - nodes[i * 2]!.transform.baseVal.getItem(0).matrix.f}px)`;
      }
    };
    move(".pele-edge");
    move(".pele-edge-label");
  }
  // Keep the reading order of each independent row: source, edge label, destination.
  const labels = svg.querySelector(".pele-edge-labels")!;
  for (const [i, label] of labels.querySelectorAll(".pele-edge-label").entries()) {
    const group = labels.cloneNode(false) as Element;
    group.append(label);
    nodes[i * 2]!.after(group);
  }
  labels.remove();
  svg.removeAttribute("viewBox");
  svg.style.width = "100%";
  svg.style.height = `${svg.height.baseVal.value}px`;
  svg.style.minWidth = `${2 * (column + halfGap)}px`;
  for (const node of nodes) {
    const rect = node.querySelector("rect")!;
    const offset = node.transform.baseVal.getItem(0).matrix;
    const left = offset.e < x ? "1px" : `calc(50% + ${halfGap}px)`;
    const y = enlarged ? 47 + Math.round((offset.f - 30) / 70) * 114 : offset.f;
    node.style.transform = `translate(${left}, ${y}px)`;
    rect.setAttribute("x", "0");
    rect.style.width = `calc(50% - ${halfGap + 1}px)`;
    if (enlarged) {
      rect.y.baseVal.value = -45.5;
      rect.height.baseVal.value = 91;
      for (const [i, line] of node.querySelectorAll("tspan").entries()) line.setAttribute("y", String(i * 27 - 7));
    } else {
      rect.y.baseVal.value += 1;
      rect.height.baseVal.value -= 2;
    }
  }
  return `
    :host { inline-size: 100%; }
    svg { margin-block: -1px; }
    .pele-edges { transform: translate(calc(50% - ${x}px), 8px); }
    .pele-edge-labels { transform: translate(calc(50% - ${x}px), -6px); }
    .pele-edge-label text { fill: var(--color-subtext0) !important; }
    .pele-node rect[stroke="var(--_b)"] { stroke: var(--color-surface1); }
    .pele-node rect { rx: 6px; fill: var(--color-mantle) !important; fill-opacity: 1 !important; }
    .pele-edge-label rect { display: none; }
    .pele-label { transform: translateX(12px); text-anchor: start; }
    .pele-label tspan:first-child { font-weight: var(--font-weight-semibold); }
    .pele-label tspan + tspan { fill: var(--color-subtext0); }
    ${enlarged ? `.pele-label { font-size: 19px; transform: translateX(20px); }
    .pele-edge-label text { font-size: 15px; }` : ""}
  `;
}
