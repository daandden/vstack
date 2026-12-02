export const layoutManifest = {
  profiles: {
    product: {
      pages: [
        { role: "cover", name: "00 Cover", required: true },
        { role: "overview", name: "01 Overview", required: true },
        { role: "delivery", name: "02 Delivery", required: true },
        { role: "flows", name: "03 Flows", required: true },
        { role: "foundations", name: "04 Foundations", required: true },
        { role: "exploration", name: "05 Exploration", required: false },
      ],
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
