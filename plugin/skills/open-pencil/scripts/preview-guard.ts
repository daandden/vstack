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
  windows(filter: { app: string }): Promise<{ id: string }[]>;
  window(id: string): Promise<PreviewWindow>;
}

const cannotConfirm = "Cannot confirm the front OpenPencil document. End the Preview trial.";

export function guardPreview(computer: PreviewDesktop, documentTitle: string) {
  async function check() {
    let checked: { win: PreviewWindow; tree: string } | undefined;
    for (const { id } of await computer.windows({ app: "OpenPencil" })) {
      const win = await computer.window(id);
      const tree = await win.ax({ maxDepth: 40 });
      for (const namedFront of documentTabStrips(tree, documentTitle)) {
        if (checked || !namedFront) throw new Error(cannotConfirm);
        checked = { win, tree };
      }
    }
    if (!checked) throw new Error(cannotConfirm);
    return checked;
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

function parseAxLine(line: string) {
  // An unparseable node still marks its place in the tree.
  const match = /^([ \t]*)-(?: (\S+)(?: "(.*)")? \[ref=e\d+\](?:: "(.*)")?(?: \([^()]+\))*(?: actions=.+)?[ \t]*$)?/.exec(line);
  if (!match) return;
  const [, indent, role, label, value] = match;
  return { indent, role, label, value };
}

function* documentTabStrips(tree: string, documentTitle: string) {
  const nodes = tree.split("\n").map(parseAxLine);
  const closePrefix = "Close ";
  const namedClose = closePrefix + documentTitle;
  const dirtyTitle = `${documentTitle} Unsaved changes`;

  for (let i = 0; i < nodes.length; i++) {
    const group = nodes[i];
    if (group?.role !== "tabgroup") continue;

    let hasClose = false;
    let namedCloses = 0;
    let selectedTabs = 0;
    let namedSelected = false;
    for (let j = i + 1; j < nodes.length; j++) {
      const button = nodes[j];
      if (!button || button.indent.length <= group.indent.length || !button.indent.startsWith(group.indent)) break;
      if (button.role !== "button" || !button.label?.startsWith(closePrefix) || button.label === closePrefix) continue;
      hasClose = true;
      if (button.label === namedClose) namedCloses++;

      // The radio can have an unsaved marker that its adjacent Close button lacks.
      const radio = nodes[j - 1];
      if (radio?.role !== "radio" || radio.value !== "true" || !radio.label || radio.indent !== button.indent) continue;
      selectedTabs++;
      if (radio.label === group.value && button.label === namedClose) namedSelected = true;
    }
    if (hasClose) {
      yield (group.value === documentTitle || group.value === dirtyTitle) &&
        selectedTabs === 1 && namedSelected && namedCloses === 1;
    }
  }
}
