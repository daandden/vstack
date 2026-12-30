import type { TicketMap } from "./running";

export function ticketDiagram(root: SVGSVGElement, tickets: TicketMap["nodes"]) {
  for (const node of root.querySelectorAll<SVGGElement>(".pele-node")) {
    const ticket = tickets[Number(node.dataset.id!.slice(1))]!;
    const rect = node.querySelector("rect")!;
    rect.setAttribute("y", "-25");
    rect.setAttribute("height", "50");
    rect.setAttribute("stroke", ticket.colour === "blue" || ticket.colour === "peach" ? `var(--color-${ticket.colour})` : "var(--color-surface1)");
    const left = rect.x.baseVal.value + 12;
    const [title, status] = node.querySelectorAll("tspan");
    title!.textContent = ticket.title;
    title!.setAttribute("x", String(left));
    status!.textContent = ticket.status;
    status!.setAttribute("x", String(left + 12));
    const dot = root.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "circle");
    dot.setAttribute("cx", String(left + 3));
    dot.setAttribute("cy", "11");
    dot.setAttribute("r", "3");
    dot.setAttribute("fill", `var(--color-${ticket.colour})`);
    node.append(dot);
  }
  return `
    svg { background: transparent; --pele-line: var(--color-subtext0); }
    .pele-node rect { rx: 6px; fill: var(--color-mantle); }
    .pele-label { text-anchor: start; }
    .pele-label tspan + tspan { font-size: var(--text-small); fill: var(--color-subtext0); }
  `;
}
