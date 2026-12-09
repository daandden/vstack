import { expect, test } from "bun:test";
import { guardPreview } from "../plugin/skills/open-pencil/scripts/preview-guard.ts";

const panelTabs = [
  '      - group [ref=e66]',
  '        - tabgroup [ref=e67]: "Design" actions=press',
  '          - radio "Design" [ref=e68]: "true"',
  '          - radio "Code" [ref=e69]: "false"',
  '          - radio "AI" [ref=e70]: "false"',
  '          - radio "Lint" [ref=e71]: "false"',
].join("\n");

const cannotConfirm = "Cannot confirm the front OpenPencil document";

function fixture(extraTitles: string[] = [], secondTabStrip = "") {
  let title = "Checkout";
  let dirty = false;
  let axOverride: string | undefined;
  const effects: string[] = [];
  const editor = {
    async ax() {
      if (axOverride !== undefined) return axOverride;
      const label = `${title}${dirty ? " Unsaved changes" : ""}`;
      return [
        `      - tabgroup [ref=e4]: "${label}" actions=press`,
        '        - radio "Home" [ref=e5]: "false"',
        ...[title === "Checkout" ? "Decoy" : "Checkout", ...extraTitles].flatMap((name, i) => [
          `        - radio "${name}" [ref=e${6 + i * 2}]: "false"`,
          `        - button "Close ${name}" [ref=e${7 + i * 2}]`,
        ]),
        `        - radio "${label}" [ref=e18]: "true"`,
        `        - button "Close ${title}" [ref=e19]`,
        panelTabs,
        secondTabStrip,
      ].join("\n");
    },
    async screenshot() {
      effects.push(`captured ${title}`);
      return { path: "/fixture/preview.png" };
    },
    async click(x: number, y: number) {
      effects.push(`clicked ${title} at ${x},${y}`);
    },
    async press(key: string) {
      effects.push(`pressed ${key} in ${title}`);
    },
    async type(text: string) {
      effects.push(`typed ${text} in ${title}`);
    },
    ref(ref: string) {
      return {
        async focus() { effects.push(`focused ${ref} in ${title}`); },
        async press(key?: string) { effects.push(`pressed ${key ?? ref} in ${title}`); },
        async click() { effects.push(`clicked ${ref} in ${title}`); },
        async type(text: string) { effects.push(`typed ${text} at ${ref} in ${title}`); },
      };
    },
  };
  let secondWindow: typeof editor | undefined;
  return {
    computer: {
      async windows() {
        return secondWindow ? [{ id: "preview" }, { id: "editor" }] : [{ id: "editor" }];
      },
      async window(id: string | { app: string }) {
        if (id === "editor" || (typeof id === "object" && !secondWindow)) return editor;
        if (id === "preview" && secondWindow) return secondWindow;
        throw new Error("Cannot resolve one OpenPencil window");
      },
    },
    effects,
    showAx(tree: string) { axOverride = tree; },
    show(next: string, unsaved = false) { title = next; dirty = unsaved; },
    openSecondWindow(withDocument = false) {
      secondWindow = {
        ...editor,
        ax: withDocument ? editor.ax : async () => panelTabs,
        async click() { effects.push("clicked second window"); },
      };
    },
  };
}

test("a named document behind another document blocks the next click and screenshot", async () => {
  const { computer, effects, show } = fixture();
  const preview = guardPreview(computer, "Checkout");

  await expect(preview.screenshot()).resolves.toEqual({ path: "/fixture/preview.png" });
  show("Checkout Unsaved changes");
  await expect(preview.click(21, 34)).rejects.toThrow(cannotConfirm);
  await expect(preview.screenshot()).rejects.toThrow(cannotConfirm);
  expect(effects).toEqual(["captured Checkout"]);
});

test("the named document accepts desktop operations with unsaved changes and panel tabs", async () => {
  const { computer, effects, show } = fixture();
  const preview = guardPreview(computer, "Checkout");
  show("Checkout", true);

  expect(await preview.ax()).toContain('tabgroup [ref=e4]: "Checkout Unsaved changes"');
  await preview.pressRef("e20");
  await preview.click(21, 34);
  await preview.clickRef("e24");
  await preview.focusRef("e24");
  await preview.pressRef("e24", "space");
  await preview.press("tab");
  await preview.type("one");
  await preview.typeRef("e24", "two");
  expect(effects).toEqual([
    "pressed e20 in Checkout",
    "clicked Checkout at 21,34",
    "clicked e24 in Checkout",
    "focused e24 in Checkout",
    "pressed space in Checkout",
    "pressed tab in Checkout",
    "typed one in Checkout",
    "typed two at e24 in Checkout",
  ]);
});

test("focusing a control does not authorize a later key press or AX read", async () => {
  const { computer, effects, show } = fixture();
  const preview = guardPreview(computer, "Checkout");

  await preview.focusRef("e24");
  show("Decoy");
  await expect(preview.pressRef("e24", "space")).rejects.toThrow(cannotConfirm);
  await expect(preview.ax()).rejects.toThrow(cannotConfirm);
  expect(effects).toEqual(["focused e24 in Checkout"]);
});

test.each([
  ["a focused front radio", " actions=press", " (focused)", ""],
  ["states and actions on the strip and Close button", " actions=press (readonly)", " (focused)", " (selected) (disabled) actions=press"],
])("the guard accepts %s", async (_scenario, groupTail, radioTail, closeTail) => {
  const { computer, effects, showAx } = fixture();
  showAx([
    `      - tabgroup [ref=e4]: "Checkout"${groupTail}`,
    '        - radio "Home" [ref=e5]: "false"',
    `        - radio "Checkout" [ref=e6]: "true"${radioTail}`,
    `        - button "Close Checkout" [ref=e7]${closeTail}`,
    '        - radio "Untitled Unsaved changes" [ref=e8]: "false"',
    '        - button "Close Untitled" [ref=e9]',
  ].join("\n"));

  const preview = guardPreview(computer, "Checkout");
  await expect(preview.ax()).resolves.toContain('- radio "Checkout" [ref=e6]: "true" (focused)');
  await preview.click(21, 34);
  expect(effects).toEqual(["clicked Checkout at 21,34"]);
});

test("a duplicate with states and actions on its Close button is still refused", async () => {
  const { computer, effects, showAx } = fixture();
  showAx([
    '      - tabgroup [ref=e4]: "Checkout" actions=press',
    '        - radio "Checkout" [ref=e6]: "true"',
    '        - button "Close Checkout" [ref=e7]',
    '        - radio "Checkout Unsaved changes" [ref=e8]: "false"',
    '        - button "Close Checkout" [ref=e9] (readonly) actions=press',
  ].join("\n"));

  await expect(guardPreview(computer, "Checkout").click(21, 34)).rejects.toThrow(cannotConfirm);
  expect(effects).toEqual([]);
});

test("panel tabs alone do not identify a front document", async () => {
  const { computer, effects, showAx } = fixture();
  showAx(panelTabs);

  await expect(guardPreview(computer, "Design").click(21, 34)).rejects.toThrow(cannotConfirm);
  expect(effects).toEqual([]);
});

test("the named front document is refused when another tab shares its name", async () => {
  const { computer, effects } = fixture(["Checkout"]);
  const preview = guardPreview(computer, "Checkout");

  await expect(preview.click(21, 34)).rejects.toThrow(cannotConfirm);
  expect(effects).toEqual([]);
});

test("a second document tab strip in the same window is ambiguous even without a group value", async () => {
  const secondTabStrip = [
    '      - tabgroup [ref=e72]',
    '        - radio "Untitled" [ref=e73]: "true"',
    '        - button "Close Untitled" [ref=e74]',
  ].join("\n");
  const { computer, effects } = fixture([], secondTabStrip);
  const preview = guardPreview(computer, "Checkout");

  await expect(preview.click(21, 34)).rejects.toThrow(cannotConfirm);
  expect(effects).toEqual([]);
});

test("a second window without document tabs does not redirect the next operation", async () => {
  const { computer, effects, openSecondWindow } = fixture();
  const preview = guardPreview(computer, "Checkout");

  await expect(preview.screenshot()).resolves.toEqual({ path: "/fixture/preview.png" });
  openSecondWindow();
  await preview.click(21, 34);
  expect(effects).toEqual(["captured Checkout", "clicked Checkout at 21,34"]);
});

test("document tab strips in two windows block desktop operations", async () => {
  const { computer, effects, openSecondWindow } = fixture();
  const preview = guardPreview(computer, "Checkout");

  openSecondWindow(true);
  await expect(preview.click(21, 34)).rejects.toThrow(cannotConfirm);
  expect(effects).toEqual([]);
});