import { expect, test } from "bun:test";
import { guardPreview } from "../plugin/skills/open-pencil/scripts/preview-guard.ts";

function fixture() {
  let title = "Checkout";
  let dirty = false;
  const effects: string[] = [];
  const window = {
    async ax() {
      const label = `${title}${dirty ? " Unsaved changes" : ""}`;
      return [
        `      - tabgroup [ref=e4]: "${label}" actions=press`,
        `        - radio "${label}" [ref=e18]: "true"`,
        `        - button "Close ${title}" [ref=e19]`,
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
  return {
    computer: { async window() { return window; } },
    effects,
    show(next: string, unsaved = false) { title = next; dirty = unsaved; },
  };
}

test("a different front document blocks the next click and screenshot", async () => {
  const { computer, effects, show } = fixture();
  const preview = guardPreview(computer, "Checkout");

  await expect(preview.screenshot()).resolves.toEqual({ path: "/fixture/preview.png" });
  show("Checkout Unsaved changes");
  await expect(preview.click(21, 34)).rejects.toThrow("Cannot confirm the front OpenPencil document");
  await expect(preview.screenshot()).rejects.toThrow("Cannot confirm the front OpenPencil document");
  expect(effects).toEqual(["captured Checkout"]);
});

test("the named document accepts desktop operations with unsaved changes", async () => {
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
  await expect(preview.pressRef("e24", "space")).rejects.toThrow("Cannot confirm the front OpenPencil document");
  await expect(preview.ax()).rejects.toThrow("Cannot confirm the front OpenPencil document");
  expect(effects).toEqual(["focused e24 in Checkout"]);
});