import { names, record, viewports } from "./candidate-layout.ts";
import { deliverySectionName, layoutManifest as manifest, resolveLayoutPages, type LayoutProfile } from "./layout-manifest.ts";

function seed(input: unknown) {
  if (!record(input) || typeof input.profile !== "string" || !Object.hasOwn(manifest.profiles, input.profile)) {
    throw new Error("Choose the product or feature Design profile");
  }
  const profile = input.profile as LayoutProfile;
  const definition = manifest.profiles[profile];
  const optionalPages = input.optionalPages === undefined ? [] : input.optionalPages;
  const resolved = resolveLayoutPages(profile, optionalPages);
  if (!resolved) throw new Error(`Supply distinct optional page keys from the Layout manifest for ${profile}`);
  const pages = resolved.filter(page => page.selected);
  const sections = input.sections;
  const { delivery } = manifest;
  if (!names(sections) || sections.length > 99 || sections.some((name, index) => !delivery.sectionName.test(deliverySectionName(name, index)))) {
    throw new Error("Supply 1 to 99 distinct flow or screen names without slashes");
  }
  const sectionNames = sections.map(deliverySectionName);
  const widths = input.widths === undefined ? delivery.defaults : input.widths;
  if (!viewports(widths)) throw new Error("Supply distinct positive viewport widths and heights");
  if (!names(input.themes)) throw new Error("Supply the project's distinct themes in order");
  const layout = { profile, widths, themes: input.themes, sections, optionalPages };
  const structure = {
    overviewPage: pages.find(page => page.role === "overview")!.name,
    deliveryPage: pages.find(page => page.role === "delivery")!.name,
    overview: manifest.overview,
    layout,
    sectionNames,
    singleScreen: "oneScreenPerSection" in definition && definition.oneScreenPerSection,
    sectionWidth: Math.max(...widths.map(view => view.width)) + 2 * delivery.padding,
    sectionHeight: Math.max(...widths.map(view => view.height)) + 2 * delivery.padding,
    padding: delivery.padding,
    sectionGap: delivery.sectionGap,
    registerGap: delivery.columnGap,
    registerPrefix: delivery.registerPrefix,
    registerEntries: delivery.registerEntries,
  };
  return [
    { name: "eval", arguments: { code: `
const [first, ...rest] = figma.root.children;
if (!first || rest.length || first.id !== figma.currentPage.id || first.children.length) {
  throw new Error("Seed requires a new empty document with one page");
}
first.name = ${JSON.stringify(pages[0].name)};
return { id: first.id, name: first.name };` } },
    ...pages.slice(1).map(page => ({ name: "create_page", arguments: { name: page.name } })),
    { name: "eval", arguments: { code: `
const spec = ${JSON.stringify(structure)};
const overviewPage = figma.root.children.find(page => page.name === spec.overviewPage);
const deliveryPage = figma.root.children.find(page => page.name === spec.deliveryPage);
if (!overviewPage || !deliveryPage || overviewPage.children.length || deliveryPage.children.length) {
  throw new Error("Seed requires empty Overview and Delivery pages created by this plan");
}
const font = { family: "Inter", style: "Regular" };
await figma.loadFontAsync(font);
function place(parent, node, name, x, y, width, height) {
  node.name = name;
  parent.appendChild(node);
  node.x = x;
  node.y = y;
  node.resize(width, height);
  return node;
}
function record(parent, name, value) {
  const text = figma.createText();
  text.fontName = font;
  text.characters = JSON.stringify(value, null, 2);
  place(parent, text, name, spec.padding, spec.padding, parent.width - 2 * spec.padding, 1);
  text.textAutoResize = "HEIGHT";
}
const registerWidth = 512;
const overview = place(overviewPage, figma.createFrame(), spec.overview.frame, 0, 0, 720, 480);
record(overview, spec.overview.inputs, spec.layout);
const sections = spec.sectionNames.map((name, index) => {
  const y = index * (spec.sectionHeight + spec.sectionGap);
  const section = place(deliveryPage, figma.createSection(), name, 0, y, spec.sectionWidth, spec.sectionHeight);
  const register = place(deliveryPage, figma.createFrame(), spec.registerPrefix + name,
    spec.sectionWidth + spec.registerGap, y, registerWidth, 360);
  record(register, spec.registerEntries, { sectionId: section.id, screens: spec.singleScreen ? [name] : [], states: [], entries: [] });
  return { id: section.id, name };
});
return { sections };` } },
  ];
}

const [file, ...extra] = process.argv.slice(2);
try {
  if (!file || extra.length) throw new Error("Usage: bun --no-install seed.ts CASE.json");
  console.log(JSON.stringify(seed(await Bun.file(file).json()), null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
