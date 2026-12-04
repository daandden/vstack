const pages = {
  overview: { role: "overview", name: "01 Overview", required: true },
  delivery: { role: "delivery", name: "02 Delivery", required: true },
  flows: { role: "flows", name: "03 Flows", required: true },
  foundations: { role: "foundations", name: "04 Foundations", required: true },
} as const;

export const layoutManifest = {
  profiles: {
    product: {
      pages: [
        { role: "cover", name: "00 Cover", required: true },
        pages.overview, pages.delivery, pages.flows, pages.foundations,
        { role: "exploration", name: "05 Exploration", required: false },
      ],
    },
    feature: {
      pages: [
        pages.overview, pages.delivery,
        { ...pages.flows, required: false, when: "navigation-change" },
        { ...pages.foundations, required: false, when: "component-change" },
      ],
      oneScreenPerSection: true,
      overview: {
        ticket: "ticketLink",
        scope: "scope",
        inherits: "inherits",
        inheritedFields: ["tokens", "components", "breakpoints", "unchangedBehavior"],
      },
      comparison: {
        leadingColumns: 1,
        comparisonRow: 0,
        screenshot: {
          type: "RECTANGLE",
          locked: true,
          fillType: "IMAGE",
          prefix: "Shipped screenshot / ",
          role: "shipped",
          fields: { route: "route", build: "build", width: "width", theme: "theme", role: "role" },
        },
        callout: { type: "TEXT", prefix: "Change / ", kinds: ["Added", "Changed", "Removed"] },
      },
    },
  },
  cover: {
    frame: "Cover",
    width: 1920,
    height: 1080,
    fields: [
      { name: "Project" }, { name: "Feature" }, { name: "Owner" }, { name: "Ticket link", format: "link" },
      { name: "Date" }, { name: "Purpose", format: "single-line" },
    ],
  },
  overview: { frame: "Overview", inputs: "Layout inputs" },
  delivery: {
    sectionName: /^\d{2} [^/\s][^/\r\n]*$/u,
    screenName: /^\d{2} [^/\s][^/\r\n]*$/u,
    frameParts: ["screen", "state", "width", "theme"],
    frameSeparator: " / ",
    widthLabel: /^[1-9]\d*$/u,
    detailPrefix: "Detail / ",
    annotationPrefix: "Annotation / ",
    registerPrefix: "Coverage register / ",
    registerEntries: "Coverage entries",
    padding: 64,
    columnGap: 80,
    rowGap: 96,
    sectionGap: 160,
    defaults: [{ width: 1440, height: 900 }, { width: 390, height: 844 }],
    blockOrder: ["width", "theme"],
    grid: { columns: "screen", rows: "state" },
  },
} as const;

export type LayoutProfile = keyof typeof layoutManifest.profiles;
export type PageDefinition = { role: string; name: string; required: boolean; when?: string };

export function deliverySectionName(name: string, index: number) {
  return `${String(index + 1).padStart(2, "0")} ${name}`;
}

export function resolveLayoutPages(profile: LayoutProfile, selection?: unknown) {
  const pages: readonly PageDefinition[] = layoutManifest.profiles[profile].pages;
  const optional = (page: PageDefinition) => page.when ?? page.role;
  if (selection !== undefined && (!Array.isArray(selection) || new Set(selection).size !== selection.length
    || selection.some(key => !pages.some(page => !page.required && optional(page) === key)))) return;

  return pages.flatMap(page => {
    const selected = page.required || (selection?.includes(optional(page)) ?? false);
    if (page.when && selection !== undefined && !selected) return [];
    return [{ ...page, selected, required: page.required || (page.when !== undefined && selected) }];
  });
}
