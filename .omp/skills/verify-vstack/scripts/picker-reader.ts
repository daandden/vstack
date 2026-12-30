import { join } from "node:path";
import { chromium } from "playwright-core";

const [out, url, first] = Bun.argv.slice(2);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 880, height: 900 } });
  page.setDefaultTimeout(6000);
  await page.goto(`${url}#${first}`);
  let reloaded = false;
  let updated = false;
  page.on("request", request => {
    if (request.isNavigationRequest()) reloaded = true;
    if (request.url().endsWith("/content")) updated = true;
  });
  let update: ReturnType<typeof page.waitForResponse> | undefined;
  for await (const line of console) {
    if (!line) break;
    const { label, question, advance, recorded } = JSON.parse(line);
    if (advance) await page.keyboard.press("n");
    const card = page.locator(`[data-stage-card][data-reading="${question}"]`);
    await card.waitFor();
    await page.waitForURL(`${url}#${question}`);
    if (recorded === "cancelled") {
      const content = await (await update!).json();
      if (!content.questions.every((q: any) => q.open && q.answer.response.status === "cancelled")) throw new Error("Expected open cancelled questions");
      await page.getByRole("button", { name: /^Needs you · . of 2$/ }).waitFor();
    } else if (recorded) await card.getByText(recorded, { exact: true }).waitFor();
    const tree = await page.locator("main").ariaSnapshot();
    if (reloaded || (!recorded && updated) || (recorded !== "You: Beta" && tree.includes("You: ")))
      throw new Error(`Unexpected answer or reload at ${label}`);
    const path = join(out, `${label}.reader`);
    await Bun.write(`${path}.aria.txt`, tree);
    await Bun.write(`${path}.webp`, await new Bun.Image(await page.screenshot({ fullPage: true })).webp({ lossless: true }).bytes());
    if (label === "before-cancel") update = page.waitForResponse(response => response.url().endsWith("/content"));
    console.log(label);
  }
} finally {
  await browser.close();
}
