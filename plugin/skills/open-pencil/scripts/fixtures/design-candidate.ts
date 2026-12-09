import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openPencilCLI } from "../openpencil-cli.ts";

const run = openPencilCLI();
const [variant, output] = process.argv.slice(2);
if (!variant || !output?.endsWith(".fig")) {
  throw new Error("Usage: bun --no-install design-candidate.ts VARIANT OUTPUT.fig");
}

const code = `
const variant = ${JSON.stringify(variant)};
await figma.loadFontAsync({ family: "Inter", style: "Regular" });
function frame(parent, name, x, y, width, height) {
  const f = figma.createFrame();
  parent.appendChild(f);
  f.name = name; f.x = x; f.y = y; f.resize(width, height);
  return f;
}
function text(parent, name, value, y = 0) {
  const t = figma.createText();
  parent.appendChild(t);
  t.name = name; t.fontSize = 16; t.characters = value; t.y = y;
  return t;
}
const palette = {
  Light: { canvas: "FFFFFF", text: "172033" },
  Dark: { canvas: "172033", text: "F5F7FA" },
  Warm: { canvas: "FFF8EE", text: "38261A" },
};
function solid(hex) {
  const [r, g, b] = hex.match(/../g).map(channel => parseInt(channel, 16) / 255);
  return [{ type: "SOLID", color: { r, g, b } }];
}
function screenTitle(parent, theme, name, value) {
  const colors = palette[theme];
  parent.fills = solid(colors.canvas);
  const heading = text(parent, name, value, 24);
  heading.x = 24;
  heading.resize(parent.width - 48, 1);
  heading.textAutoResize = "HEIGHT";
  heading.fills = solid(colors.text);
}
function documentText(parent, name, value) {
  const layer = text(parent, name, value, 24);
  layer.x = 24;
  layer.resize(parent.width - 48, 1);
  layer.textAutoResize = "HEIGHT";
  return layer;
}
function writeOverview(inputs, layout, widths, themes, scope) {
  if (layout) documentText(inputs, "Layout inputs", JSON.stringify(layout, null, 2));
  documentText(inputs, "Design brief", [
    "Scope: " + scope,
    "Non-goals: Order actions, navigation, and live order retrieval.",
    "Delivery index: " + (variant === "with-returns" ? "01 Orders, 02 Returns." : "01 Orders."),
    "Viewports: " + widths.map(view => view.width + " × " + view.height).join(", ") + ".",
    "Layout: Keep the same reading order at every viewport. Wrap long headings within 24 px insets. The static screen has no scrolling region.",
    "Token source: Orders fixture tokens. Use Inter for headings and the theme's canvas and text roles.",
    ...themes.map(theme => theme + ": canvas #" + palette[theme].canvas + ", text #" + palette[theme].text),
    "Review: Check the Coverage register, theme contrast, and reading and focus requirements before agreement. The static content needs no Preview trial.",
  ].join("\\n"));
  documentText(inputs, "Accessibility requirements", [
    "Target: WCAG 2.2 AA.",
    "Names and roles: Label the main landmark with its visible heading. Expose the title as a level-one heading and any status copy as plain text.",
    "Reading order: Main landmark, heading, then any status copy. Keep the same order at every viewport.",
    "Focus order and restoration: Add no tab stops. Static content does not move or restore focus.",
    "Announcements: Do not use a live region for static content.",
    "Contrast: Text must have at least 4.5:1 contrast against the canvas in every theme.",
    "Target size: No targets on these screens. Any added control must have a target of at least 24 by 24 CSS px.",
    "Reduced motion: No motion ships, so there is no separate reduced-motion treatment.",
  ].join("\\n"));
  inputs.layoutMode = "VERTICAL";
  inputs.counterAxisSizingMode = "FIXED";
  inputs.paddingTop = inputs.paddingRight = inputs.paddingBottom = inputs.paddingLeft = 24;
  inputs.itemSpacing = 24;
  inputs.primaryAxisSizingMode = "AUTO";
}
function coverageRegister(page, section, x, screens, states, entries, lint) {
  const register = frame(page, "Coverage register / " + section.name, x, section.y, 800, 400);
  const value = JSON.stringify({ sectionId: section.id, screens, states, entries, ...(lint?.length && { lint }) }, null, 2);
  register.resize(register.width, documentText(register, "Coverage entries", value).height + 48);
}
const staticStateReasons = {
  Empty: "The page always includes a fixed heading and has no order list to empty.",
  Loading: "The page shows shipped copy and does not wait for a request.",
  Partial: "The page has no independently loaded regions.",
  Error: "Displaying the shipped copy does not read external data or submit input.",
  Pending: "The page has no action that starts a pending operation.",
  Success: "The page has no action that completes with a confirmation.",
  Failure: "The page has no action that can fail.",
  Offline: "The page is part of the shipped app and does not require a connection.",
  Permission: "The page does not read protected data or request a permission.",
};
const coverageStates = ["Ideal", ...Object.keys(staticStateReasons)];
function staticState(cell) {
  return { ...cell, kind: "not-applicable", basis: "product-fact", reason: staticStateReasons[cell.state] };
}
function gridGeometry(columns, widths) {
  const padding = 64, columnGap = 80, rowGap = 96;
  const widest = widths.reduce((max, view) => Math.max(max, view.width), 0);
  const sectionWidth = 2 * padding + widest * columns + (columns - 1) * columnGap;
  return {
    padding, sectionWidth, registerX: sectionWidth + columnGap,
    columnX: (width, column) => padding + column * (width + columnGap),
    nextRow: (y, height) => y + height + rowGap,
    sectionHeight: y => y - rowGap + padding,
  };
}
if (variant === "legacy") {
  const page = figma.currentPage;
  page.name = "Design";
  const checkout = frame(page, "Checkout", 0, 0, 390, 640);
  text(checkout, "Order summary", "Your orders");
  return { id: checkout.id, frameName: checkout.name };
}
if (variant.startsWith("feature-")) {
  const overview = figma.currentPage; overview.name = "01 Overview";
  const delivery = figma.createPage(); delivery.name = "02 Delivery";
  if (variant === "feature-page-order") {
    figma.createPage().name = "04 Foundations";
    figma.createPage().name = "03 Flows";
  } else {
    if (variant === "feature-optional-pages" || variant === "feature-flows") figma.createPage().name = "03 Flows";
    if (variant === "feature-optional-pages" || variant === "feature-foundations") figma.createPage().name = "04 Foundations";
  }
  if (variant === "feature-cover") figma.createPage().name = "00 Cover";
  if (variant === "feature-exploration") figma.createPage().name = "05 Exploration";
  const inputs = frame(overview, "Overview", 0, 0, 800, 400);
  const widths = [{ width: 1440, height: 900 }, { width: 390, height: 844 }];
  const themes = ["Light", "Dark"];
  writeOverview(inputs, {
    profile: variant === "feature-product-rules" ? "product" : "feature", widths, themes,
    ticketLink: variant === "feature-invalid-ticket" ? "orders" : "https://example.test/orders",
    scope: "Show the updated order summary.",
    inherits: { tokens: "Orders tokens", components: "Order card", breakpoints: "Orders app viewports",
      ...(variant !== "feature-no-inheritance" && { unchangedBehavior: "Order history" }) }
  }, widths, themes, "Show a read-only Orders heading and the empty message when the shipped order archive has no entries.");
  const section = figma.createSection();
  delivery.appendChild(section); section.name = "01 Orders"; section.x = 0; section.y = 0;
  const screens = ["01 Orders"];
  const states = coverageStates;
  const entries = [];
  const image = figma.createImage(new Uint8Array(${JSON.stringify([...Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxGQAAAAASUVORK5CYII=", "base64"
  )])}));
  const layout = gridGeometry(2, widths);
  let y = layout.padding;
  let proposed;
  for (const { width, height } of widths) for (const theme of themes) {
    const drift = width === 1440 && theme === "Dark";
    if (!drift || variant !== "feature-missing-screenshot") {
      const shipped = figma.createRectangle();
      section.appendChild(shipped);
      shipped.name = "Shipped screenshot / " + JSON.stringify({ role: "shipped", route: "/orders",
        ...(!drift || variant !== "feature-screenshot-labels" ? { build: "v1.9.0" } : {}), width, theme });
      shipped.x = layout.padding; shipped.y = y; shipped.resize(width, height);
      if (!drift || variant !== "feature-fake-screenshot") {
        shipped.fills = [{ type: "IMAGE", imageHash: image.hash, scaleMode: "FILL" }];
      }
      shipped.locked = !drift || variant !== "feature-unlocked-screenshot";
    }
    for (const state of states) {
      const cell = { screen: "01 Orders", state, width, theme };
      if (state !== "Ideal" && state !== "Empty") {
        entries.push(staticState(cell));
        y = layout.nextRow(y, height);
        continue;
      }
      const reason = state === "Empty" ? { reason: "The shipped order archive can contain zero entries." } : {};
      if ((width === 390 && theme === "Light" && state === "Ideal" && variant === "feature-missing-width")
        || (drift && state === "Ideal" && variant === "feature-missing-theme")) {
        entries.push({ ...cell, kind: "frame", frameId: "999:999" });
      } else if (drift && state === "Empty" && variant === "feature-missing-register-frame") {
        entries.push({ ...cell, kind: "frame", frameId: "999:999", ...reason });
      } else if (drift && (variant === "feature-na" && state === "Empty" || variant === "feature-na-proposed" && state === "Ideal")) {
        entries.push({ ...cell, kind: "not-applicable", basis: "product-fact", reason: "The shipped Orders page always shows the order archive for dark mode." });
      } else {
        const f = frame(section, ["01 Orders", state, width, theme].join(" / "), layout.columnX(width, 1), y, width, height);
        proposed ??= f;
        screenTitle(f, theme, "Order summary", state === "Ideal" ? "Your orders" : "No orders yet");
        entries.push({ ...cell, kind: "frame", frameId: f.id, ...reason });
        if (state === "Ideal" && (!drift || variant !== "feature-missing-callout")) {
          const kind = width === 390 ? "Added" : drift ? "Removed" : "Changed";
          const callout = text(section, "Change / " + kind + " / " + f.id, "Order summary", y + height);
          callout.x = f.x;
        }
      }
      y = layout.nextRow(y, height);
    }
  }
  section.resizeWithoutConstraints(layout.sectionWidth, layout.sectionHeight(y));
  coverageRegister(delivery, section, layout.registerX, screens, states, entries);
  if (variant === "feature-missing-overview") overview.name = "Unmarked notes";
  if (variant === "feature-misnamed-section") section.name = "01 Not Orders";
  if (variant === "feature-misnamed-frame") proposed.name = "Proposed Orders";
  if (variant === "feature-frame-position") proposed.x -= 24;
  return { id: proposed.id, frameName: proposed.name };
}
const cover = figma.currentPage;
const badFace = variant === "render-failure" ? cover.children[0] : undefined;
cover.name = "00 Cover";
const overview = figma.createPage(); overview.name = "01 Overview";
const delivery = figma.createPage(); delivery.name = "02 Delivery";
if (variant === "page-order") {
  figma.createPage().name = "04 Foundations";
  figma.createPage().name = "03 Flows";
} else {
  figma.createPage().name = "03 Flows";
  if (variant !== "missing-page") figma.createPage().name = "04 Foundations";
}
const title = frame(cover, "Cover", 0, 0, 1920, 1080);
title.layoutMode = "VERTICAL";
title.primaryAxisSizingMode = "FIXED";
title.counterAxisSizingMode = "FIXED";
title.itemSpacing = 16;
Object.entries({ Project: "Fixture", Feature: "Orders", Owner: "Design team", "Ticket link": "https://example.test/orders", Date: "2026-12-02", Purpose: "Show customer orders." })
  .forEach(([name, value], i) => text(title, name, value, 32 * i));
const inputs = frame(overview, "Overview", 0, 0, 800, 400);
const custom = variant === "custom-width" || variant === "grid";
const widths = custom ? [{ width: 880, height: 620 }] : [{ width: 1440, height: 900 }, { width: 390, height: 844 }];
const themes = custom ? ["Warm"] : ["Light", "Dark"];
writeOverview(inputs, variant === "no-profile" ? undefined : {
  profile: "product", ...(variant !== "defaults" && { widths }), themes,
  sections: variant === "with-returns" ? ["Orders", "Returns"] : ["Orders"],
}, widths, themes, variant === "grid" ? "Show sample orders, order detail, and stored read failures."
  : variant === "with-returns" ? "Show static order and return information."
  : "Show the static Orders page. It has no list or operable controls.");
const section = figma.createSection();
delivery.appendChild(section); section.name = "01 Orders"; section.x = 0; section.y = 0;
const screens = variant === "grid" ? ["01 Orders", "02 Detail"] : ["01 Orders"];
const states = coverageStates;
if (variant === "ambiguous-profile") {
  const duplicate = frame(figma.root.children.find(page => page.name === "03 Flows"), "Copied Overview", 0, 0, 800, 400);
  text(duplicate, "Layout inputs", JSON.stringify({ profile: "product", widths, themes }));
}
const entries = [];
const lint = [];
const layout = gridGeometry(screens.length, widths);
let y = layout.padding;
let proposed;
for (const { width, height } of widths) for (const theme of themes) for (const state of states) {
  for (let column = 0; column < screens.length; column++) {
    const screen = screens[column];
    const cell = { screen, state, width, theme };
    if (state !== "Ideal" && !(variant === "grid" && state === "Error")) {
      entries.push(staticState(cell));
      continue;
    }
    let draw = true;
    if (width === 1440 && theme === "Dark") {
      if (variant === "missing-theme") draw = false;
      if (variant === "missing-register-frame") {
        entries.push({ ...cell, kind: "frame", frameId: "999:999" });
        draw = false;
      }
      if (variant === "product-na" || variant === "tool-limit") {
        const product = variant === "product-na";
        entries.push({ ...cell, kind: "not-applicable", basis: product ? "product-fact" : "tool-limit",
          reason: product ? "Order history is disabled in this project theme." : "OpenPencil cannot run Select." });
        draw = false;
      }
    }
    if (draw) {
      const f = frame(section, [screen, state, width, theme].join(" / "), layout.columnX(width, column), y, width, height);
      proposed ??= f;
      screenTitle(f, theme, "Order summary", state === "Error" ? "Order information unavailable" : "Your orders");
      if (variant === "grid" && screen === "02 Detail" && state === "Error") {
        entries.push({ ...cell, kind: "preview", frameId: f.id, result: "passed",
          reason: "The saved grid sample can show a read failure. Preview displayed the order error message." });
      } else {
        entries.push({ ...cell, kind: "frame", frameId: f.id,
          ...(state === "Error" && { reason: "The saved grid sample can show an order-read failure." }) });
      }
    }
  }
  y = layout.nextRow(y, height);
}
if (badFace) proposed.appendChild(badFace);
if (variant === "lint" || variant === "lint-accounted") {
  const blemish = proposed.children[0];
  blemish.name = "Text";
  if (variant === "lint-accounted") lint.push({ ruleId: "no-default-names", nodeId: blemish.id, reason: "Fixture simulates imported UI." });
}
section.resizeWithoutConstraints(layout.sectionWidth, layout.sectionHeight(y));
coverageRegister(delivery, section, layout.registerX, screens, states, entries, lint);
if (variant === "with-returns") {
  const returns = figma.createSection();
  delivery.appendChild(returns);
  returns.name = "02 Returns"; returns.x = 0; returns.y = section.height + 160;
  const screens = ["01 Returns"];
  const originals = new Map(section.children.map(node => [node.id, node]));
  const returnEntries = entries.map(entry => {
    const screen = screens[0];
    if (entry.kind === "not-applicable") return { ...entry, screen };
    const original = originals.get(entry.frameId);
    const f = frame(returns, [screen, entry.state, entry.width, entry.theme].join(" / "),
      original.x, original.y, original.width, original.height);
    screenTitle(f, entry.theme, "Return summary", "Your returns");
    return { ...entry, screen, frameId: f.id };
  });
  returns.resizeWithoutConstraints(section.width, section.height);
  coverageRegister(delivery, returns, layout.registerX, screens, states, returnEntries);
}
if (variant === "misnamed-frame") proposed.name = "Orders screen";
if (variant === "duplicate-frame") {
  const duplicate = figma.createSection();
  delivery.appendChild(duplicate); duplicate.name = section.name; duplicate.y = section.height + 160;
  const copy = frame(duplicate, proposed.name, proposed.x, proposed.y, proposed.width, proposed.height);
  screenTitle(copy, themes[0], "Order summary", "Your orders");
}
if (variant === "frame-position") proposed.y += 24;
if (variant === "frame-size") proposed.resize(1439, 900);
if (variant === "outside-delivery") {
  const stray = figma.createSection();
  cover.appendChild(stray); stray.name = "01 Stray flow";
}
if (variant === "frame-hierarchy") delivery.appendChild(proposed);
if (variant === "exploration") {
  const exploration = figma.createPage(); exploration.name = "05 Exploration";
  proposed = frame(exploration, "Alternate orders", 0, 0, 390, 844);
  text(proposed, "Alternative title", "Explore the order list.");
}
return { id: proposed.id, frameName: proposed.name };
`;

const work = mkdtempSync(join(tmpdir(), "open-pencil-fixture-"));
try {
  const seed = join(work, "blank.pen");
  const children = variant === "render-failure"
    ? [{ type: "text", id: "missing-face", name: "Unavailable fixture face", content: "Unavailable fixture face",
        fontFamily: "Vstack Fixture Font That Does Not Exist", fontSize: 16, x: 100, y: 100 }]
    : [];
  writeFileSync(seed, JSON.stringify({ version: "2.8", children }));
  const generated = run(["tool", "call", "eval", seed, "--args", JSON.stringify({ code }),
    "--output", resolve(output), "--json"]);
  if (generated.exitCode !== 0) throw new Error(`${generated.stdout}${generated.stderr}`);
  process.stdout.write(generated.stdout);
} finally {
  rmSync(work, { recursive: true });
}
