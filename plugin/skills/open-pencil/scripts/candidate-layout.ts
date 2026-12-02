import { layoutManifest as manifest } from "./layout-manifest.ts";

export type DesignNode = {
  id: string; type: string; name: string; x: number; y: number; width: number; height: number;
  rotation: number; text?: string; locked?: boolean; hasImage?: boolean; children: DesignNode[];
};
export type Report = (group: "structure" | "content" | "coverage", code: string, message: string, node?: DesignNode) => void;
export type PageDefinition = { role: string; name: string; required: boolean };
export type Viewport = { width: number; height: number };

type Cell = { screen: string; state: string; width: number; theme: string };
export type Section = { node: DesignNode; screens: DesignNode[] };
const delivery = manifest.delivery;

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
export function namedText(node: DesignNode, name: string) {
  return node.children.filter(child => child.type === "TEXT" && child.name === name);
}
export function readObject(value: string | undefined) {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(value);
    return record(parsed) ? parsed : undefined;
  } catch { return undefined; }
}
function label(value: unknown): value is string {
  return text(value) && value === value.trim() && !value.includes(delivery.frameSeparator) && !/[\r\n]/u.test(value);
}
export function names(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(label) && new Set(value).size === value.length;
}
export function viewports(value: unknown): value is Viewport[] {
  return Array.isArray(value) && value.length > 0 && value.every(view => record(view)
    && typeof view.width === "number" && Number.isSafeInteger(view.width) && view.width > 0
    && typeof view.height === "number" && Number.isSafeInteger(view.height) && view.height > 0)
    && new Set(value.map(view => view.width)).size === value.length;
}

function screenName(name: string) {
  return name === name.trim() && delivery.screenName.test(name);
}
function frameGrammar(name: string) {
  const parts = name.split(delivery.frameSeparator);
  if (parts.length !== delivery.frameParts.length || !label(parts[delivery.frameParts.indexOf("state")])
    || !label(parts[delivery.frameParts.indexOf("theme")])) return false;
  return screenName(parts[delivery.frameParts.indexOf("screen")])
    && delivery.widthLabel.test(parts[delivery.frameParts.indexOf("width")]);
}
function labeled(name: string, prefix: string) {
  return name.startsWith(prefix) && text(name.slice(prefix.length));
}
function overlap(note: DesignNode, screen: DesignNode, origin?: DesignNode) {
  const x = screen.x + (origin?.x ?? 0);
  const y = screen.y + (origin?.y ?? 0);
  return note.x < x + screen.width && x < note.x + note.width && note.y < y + screen.height && y < note.y + note.height;
}

export function readLayout(pages: DesignNode[], definitions: readonly PageDefinition[], report: Report, uniqueSections: boolean) {
  const sectionNames = new Map<string, Set<string>>();
  const registers: DesignNode[] = [];
  const deliveryPage = definitions.find(definition => definition.role === "delivery")!.name;
  const sections: Section[] = [];
  const foundPages = new Set<string>();
  let last = -1;
  for (const page of pages) {
    const i = definitions.findIndex(known => known.name === page.name);
    if (i === -1) report("structure", "unexpected-page", `Unexpected page ${page.name}`, page);
    else if (foundPages.has(page.name)) report("structure", "duplicate-page", `Duplicate page ${page.name}`, page);
    else if (i < last) report("structure", "page-order", `${page.name} should precede ${definitions[last].name}`, page);
    else last = i;
    foundPages.add(page.name);
    const onDelivery = page.name === deliveryPage;
    function visit(node: DesignNode, parent: DesignNode, section?: DesignNode) {
      if (node.type === "SECTION" && (!onDelivery || parent !== page)) {
        report("structure", "section-hierarchy", `Section ${node.name} on ${page.name} must be a direct child of ${deliveryPage}`, node);
      }
      if (onDelivery && node.type === "FRAME") {
        if (labeled(node.name, delivery.registerPrefix)) {
          if (parent === page) registers.push(node);
          else report("structure", "register-hierarchy", `${node.name} must sit on ${page.name} beside its Section`, node);
        } else if ((!section || parent !== section) && frameGrammar(node.name)) {
          report("structure", "frame-hierarchy", `${node.name} must be a direct child of a Section on ${page.name}`, node);
        } else if (parent === page && !labeled(node.name, delivery.annotationPrefix) && !labeled(node.name, delivery.detailPrefix)) {
          report("structure", "frame-hierarchy", `${node.name} on ${page.name} must be in a Section or labeled as a documentary frame`, node);
        }
      }
      for (const child of node.children) visit(child, node, node.type === "SECTION" ? node : section);
    }
    for (const node of page.children) visit(node, page);
    if (!onDelivery) continue;
    const pageSections = page.children.filter(node => node.type === "SECTION");
    if (uniqueSections && pageSections.length === 0) {
      report("structure", "section-missing", `${page.name} needs a Section for each affected screen`, page);
    }
    const pageNotes = page.children.filter(node => node.type !== "SECTION" && (node.type !== "FRAME"
      || labeled(node.name, delivery.annotationPrefix) || labeled(node.name, delivery.detailPrefix) || labeled(node.name, delivery.registerPrefix)));
    for (const [i, node] of pageSections.entries()) {
      if (!delivery.sectionName.test(node.name) || node.name !== node.name.trim()) {
        report("structure", "section-name", `Invalid Section name ${node.name} on ${page.name}`, node);
      }
      for (let j = 0; j < i; j++) {
        const other = pageSections[j];
        const xGap = Math.max(node.x - other.x - other.width, other.x - node.x - node.width);
        const yGap = Math.max(node.y - other.y - other.height, other.y - node.y - node.height);
        if (Math.max(xGap, yGap) < delivery.sectionGap) {
          report("structure", "section-spacing", `${node.name} and ${other.name} need at least ${delivery.sectionGap} px between Sections`, node);
        }
      }
      let used = sectionNames.get(node.name);
      if (uniqueSections && used) {
        report("structure", "duplicate-section", `${page.name} repeats Section ${node.name}`, node);
      }
      if (!used) sectionNames.set(node.name, used = new Set());
      const screens: DesignNode[] = [];
      const annotations: DesignNode[] = [];
      for (const child of node.children) {
        if (child.type === "FRAME") {
          if (used.has(child.name)) report("structure", "duplicate-section-frame", `${node.name} repeats frame ${child.name}`, child);
          used.add(child.name);
        }
        if (child.type !== "FRAME" || labeled(child.name, delivery.annotationPrefix) || labeled(child.name, delivery.detailPrefix)) {
          annotations.push(child);
          continue;
        }
        if (labeled(child.name, delivery.registerPrefix)) continue;
        if (!frameGrammar(child.name)) report("structure", "frame-name", `Invalid screen frame name ${child.name} in ${node.name}`, child);
        screens.push(child);
      }
      for (const note of annotations) {
        const screen = screens.find(screen => overlap(note, screen));
        if (screen) report("structure", "annotation-overlap", `${note.name} overlaps screen frame ${screen.name} in ${node.name}`, note);
      }
      for (const note of pageNotes) {
        const screen = screens.find(screen => overlap(note, screen, node));
        if (screen) report("structure", "annotation-overlap", `${note.name} overlaps screen frame ${screen.name} in ${node.name}`, note);
      }
      sections.push({ node, screens });
    }
  }
  for (const page of definitions) {
    if (page.required && !foundPages.has(page.name)) report("structure", "required-page-missing", `Missing required page ${page.name}`);
  }
  return { sections, registers };
}

function* blocks(order: readonly ("width" | "theme")[], widths: readonly Viewport[], themes: string[]) {
  if (order[0] === "width") {
    for (const width of widths) for (const theme of themes) yield { ...width, theme };
  } else {
    for (const theme of themes) for (const width of widths) yield { ...width, theme };
  }
}
export function* grid(screens: string[], states: string[], widths: readonly Viewport[], themes: string[], leadingColumns = 0) {
  const axes = { screen: screens, state: states };
  const { columns, rows } = delivery.grid;
  let y: number = delivery.padding;
  for (const { width, height, theme } of blocks(delivery.blockOrder, widths, themes)) {
    for (const [rowIndex, row] of axes[rows].entries()) {
      let x = delivery.padding + leadingColumns * (width + delivery.columnGap);
      for (const column of axes[columns]) {
        const cell = { [columns]: column, [rows]: row, width, theme } as Cell;
        const name = delivery.frameParts.map(part => cell[part]).join(delivery.frameSeparator);
        yield { cell, name, width, height, x, y, rowIndex };
        x += width + delivery.columnGap;
      }
      y += height + delivery.rowGap;
    }
  }
}
export function checkGeometry(section: Section, frame: DesignNode, expected: { x: number; y: number; width: number; height: number }, report: Report) {
  const { x, y, width, height } = expected;
  if (frame.width !== width || frame.height !== height) {
    report("structure", "frame-size", `${frame.name} in ${section.node.name} is ${frame.width} × ${frame.height}; expected ${width} × ${height}`, frame);
  }
  if (frame.x !== x || frame.y !== y || frame.rotation !== 0) {
    report("structure", "frame-position", `${frame.name} in ${section.node.name} is at (${frame.x}, ${frame.y}) with rotation ${frame.rotation}; expected (${x}, ${y}) without rotation`, frame);
  }
  if (frame.x + frame.width + delivery.padding > section.node.width || frame.y + frame.height + delivery.padding > section.node.height) {
    report("structure", "section-padding", `${frame.name} is outside the padded bounds of ${section.node.name}`, frame);
  }
}
