import type { Page } from "playwright-core";

export function stagesButton(page: Page) {
  return page.getByRole("navigation", { name: "Flow navigation", exact: true })
    .getByRole("button", { name: /^Stages(?: · .+)?$/ });
}
export function contentsButton(page: Page) {
  return page.getByRole("navigation", { name: "Flow navigation", exact: true }).getByRole("button", { name: "Contents", exact: true });
}

/** Opens the recorded tasks, checks and pull requests, which the Overview leaves out until asked. */
export async function openProgress(page: Page) {
  await contentsButton(page).click();
  await page.getByRole("dialog", { name: "Contents", exact: true }).getByRole("link", { name: "Progress", exact: true }).click();
  const row = page.getByRole("button", { name: /^Progress/, expanded: true });
  await row.waitFor();
  return row;
}

/** Waits until the browser has saved this visit, so that a later one can name what changed. */
export function savedVisit(page: Page) {
  return page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("flow-visit:")));
}

export async function openReader(page: Page) {
  await page.getByRole("button", { name: "Reader", exact: true }).click();
  const reader = page.getByRole("dialog", { name: "Reader", exact: true });
  await reader.waitFor();
  return reader;
}

export async function setReaderTheme(page: Page, theme: string) {
  const reader = await openReader(page);
  await reader.getByRole("button", { name: theme, exact: true }).click();
  await page.keyboard.press("Escape");
  await reader.waitFor({ state: "hidden" });
}

export function useWideReaderFont(page: Page) {
  return page.addStyleTag({ content: `
    @font-face {
      font-family: "Wide reader";
      src: local("Verdana"), local("DejaVu Sans");
      size-adjust: 125%;
    }
    :root {
      --font-sans: "Wide reader", monospace !important;
      --font-heading: var(--font-sans) !important;
      letter-spacing: 0.06em;
    }
  ` });
}

export function waitForReaderLayout(page: Page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    // Let ResizeObserver measure the new layout and Vue render the packed bar.
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
}
