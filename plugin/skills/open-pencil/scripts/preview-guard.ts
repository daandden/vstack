interface PreviewElement {
  click(): Promise<unknown>;
  focus(): Promise<unknown>;
  press(key?: string): Promise<unknown>;
  type(text: string): Promise<unknown>;
}

interface PreviewWindow {
  ax(options: { maxDepth: number }): Promise<string>;
  screenshot(options?: { silent?: boolean }): Promise<unknown>;
  click(x: number, y: number): Promise<unknown>;
  press(key: string): Promise<unknown>;
  type(text: string): Promise<unknown>;
  ref(ref: string): PreviewElement;
}

interface PreviewDesktop {
  window(filter: { app: string }): Promise<PreviewWindow>;
}

export function guardPreview(computer: PreviewDesktop, documentTitle: string) {
  async function check() {
    const win = await computer.window({ app: "OpenPencil" });
    const tree = await win.ax({ maxDepth: 40 });
    if (!isNamedFrontTab(tree, documentTitle)) {
      throw new Error("Cannot confirm the front OpenPencil document. End the Preview trial.");
    }
    return { win, tree };
  }
  return {
    async ax() { return (await check()).tree; },
    async screenshot(options?: { silent?: boolean }) { return (await check()).win.screenshot(options); },
    async click(x: number, y: number) { return (await check()).win.click(x, y); },
    async press(key: string) { return (await check()).win.press(key); },
    async type(text: string) { return (await check()).win.type(text); },
    async clickRef(ref: string) { return (await check()).win.ref(ref).click(); },
    async focusRef(ref: string) { return (await check()).win.ref(ref).focus(); },
    async pressRef(ref: string, key?: string) { return (await check()).win.ref(ref).press(key); },
    async typeRef(ref: string, text: string) { return (await check()).win.ref(ref).type(text); },
  };
}

function isNamedFrontTab(tree: string, documentTitle: string) {
  const groups = tree.matchAll(/^([ \t]*)- tabgroup \[ref=e\d+\]: "(.+)"(?: actions=[^\n]+)?\n((?:\1[ \t]+-[^\n]*(?:\n|$))*)/gm);
  const group = groups.next().value;
  if (!group || !groups.next().done) return false;
  const [, , label, tabs] = group;
  if (label !== documentTitle && label !== `${documentTitle} Unsaved changes`) return false;

  // OpenPencil adds the dirty marker to the selected radio, not to its adjacent Close button.
  const selected = tabs.matchAll(/^([ \t]*)- radio "(.+)" \[ref=e\d+\]: "true"(?: actions=[^\n]+)?\n\1- button "Close (.+)" \[ref=e\d+\](?: actions=[^\n]+)?$/gm);
  const tab = selected.next().value;
  if (tab?.[2] !== label || tab[3] !== documentTitle || !selected.next().done) return false;

  let matches = 0;
  for (const [, name] of tabs.matchAll(/^[ \t]*- button "Close (.+)" \[ref=e\d+\](?: actions=[^\n]+)?$/gm)) {
    if (name === documentTitle && ++matches > 1) return false;
  }
  return true;
}
