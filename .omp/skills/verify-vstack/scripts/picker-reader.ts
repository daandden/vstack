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
    const { label, question, advance, recorded, unreported } = JSON.parse(line);
    if (advance) await page.keyboard.press("n");
    const card = page.locator(`[data-stage-card][data-reading="${question}"]`);
    await card.waitFor();
    if (!recorded) await page.waitForURL(`${url}#${question}`);
    if (recorded === "cancelled") {
      const content = await (await update!).json();
      if (!content.questions.every((q: any) => q.open && q.answer.response.status === "cancelled")) throw new Error("Expected open cancelled questions");
      await page.getByRole("button", { name: "Needs you · 2", exact: true }).waitFor();
      await card.getByText("1 of 2 without an answer").waitFor();
    } else if (recorded === "D2") {
      await card.getByText("Q3 · Was agent decision D2").waitFor();
      await card.getByText("You wrote in Q1: “D2: ask me”", { exact: true }).waitFor();
      const source = card.getByRole("link", { name: "Q1", exact: true });
      if (await source.getAttribute("href") !== `#${first}`) throw Error("D2 lost its source answer");
    } else if (recorded) {
      const row = page.locator(`[data-reading="${first}"]`);
      await row.getByRole("button", { name: /Q1 .*You: Beta with a note$/ }).click();
      await row.getByText("You wrote: “D2: ask me”", { exact: true }).waitFor();
      await row.getByText("The agent reads this as: Ask about remote access.", { exact: true }).waitFor();
      await card.getByRole("heading", { name: "Which optional control should remain unpicked?" }).waitFor();
    }
    const tree = await page.locator("main").ariaSnapshot();
    if (unreported && !recorded) {
      await card.getByText(`${question === first ? 1 : 2} of 2 in this round`).waitFor();
      if (/in the picker now|picker still shows|not sent yet/.test(tree)) throw Error(`Unreported question named on screen at ${label}`);
    }
    if (reloaded || (!recorded && updated) || ((!recorded || recorded === "cancelled") && tree.includes("You: ")))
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
