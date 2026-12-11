import type { createAgent } from "@ui-sdk/vue/agent";
import { expect } from "bun:test";
import type { Page } from "playwright-core";

export async function actThroughReader(page: Page, label: string, action: string, ...args: (boolean | string)[]) {
  const result = await page.evaluate(async ({ label, action, args }) => {
    const agent = (window as unknown as { flowReaderAgent: ReturnType<typeof createAgent> }).flowReaderAgent;
    const controls = agent.snapshot();
    const exact = controls.filter(e => !e.offPage && e.label === label && e.actions.includes(action));
    const matches = exact.length ? exact : controls.filter(e => !e.offPage && e.label?.startsWith(label) && e.actions.includes(action));
    if (matches.length !== 1) throw new Error(`Expected one ${label} control for ${action}. ${JSON.stringify(controls)}`);
    return agent.act({ steps: [{ ref: matches[0]!.ref, action, args }] });
  }, { label, action, args });
  expect(result.ok, result.error?.message).toBe(true);
}
