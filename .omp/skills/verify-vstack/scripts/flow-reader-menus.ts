import type { Page } from 'playwright-core';
import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { finished } from './flow-reader-finished.ts';
import { running } from './flow-reader-overview.ts';
import { round } from './flow-reader-round.ts';
import { longStage } from './flow-reader-running.ts';

type Menu = { name: 'Stages' | 'Contents' | 'Reader'; row?: string | RegExp; open: (page: Page) => Promise<void> };

/** The screen behind the menu with that menu open on `row`. */
export const over = (screen: ScreenFixture, menu: Menu): ScreenFixture => f => {
	const view = screen(f);
	return {
		...view,
		async act(page) {
			await page.waitForFunction(() => 'flowReaderAgent' in window);
			await view.act?.(page);
			await view.check(page);
			await menu.open(page);
			await page.mouse.move(0, 0);
		},
		async check(page) {
			const panel = page.getByRole('dialog', { name: menu.name, exact: true });
			await panel.waitFor();
			if (!menu.row) return;
			const row = await panel.getByRole('link', { name: menu.row }).elementHandle();
			await page.waitForFunction(el => el === document.activeElement, row);
		},
	};
};
/** Presses `j` until the wanted control has focus. */
export const moveTo = async (page: Page, name: RegExp, role: 'button' | 'link') => {
	const target = await page.getByRole(role, { name }).filter({ visible: true }).elementHandle();
	for (let i = 0; i < 40; i++) {
		if (await target!.evaluate(el => el === document.activeElement)) return;
		const from = await page.evaluateHandle(() => document.activeElement);
		await page.keyboard.press('j');
		await page.waitForFunction(el => el !== document.activeElement, from);
	}
	throw Error(`j never reached ${name}`);
};

const stages = over(running, { name: 'Stages', row: /^Overview/, open: page => page.keyboard.press('m') });
const contents = over(finished(36), { name: 'Contents', row: /^Q6 /, async open(page) {
	await moveTo(page, /^Q6 What/, 'button');
	await page.keyboard.press('Home');
	await page.waitForFunction(() => scrollY === 0);
	await page.keyboard.press('g');
} });
const openRound = over(round(false), { name: 'Contents', row: /^Q1 .*in the picker now/, open: page => page.keyboard.press('g') });
const reader = over(running, { name: 'Reader', open: page => page.getByRole('button', { name: 'Reader', exact: true }).click() });
const heavy = over(longStage, { name: 'Contents', row: /^Q10 /, async open(page) {
	await page.keyboard.press('g');
	await page.getByRole('dialog', { name: 'Contents', exact: true }).waitFor();
	await moveTo(page, /^Q10 /, 'link');
} });

export const menuFixtures = { 24: stages, 25: stages, 26: contents, 27: contents, 28: openRound, 29: reader, 40: heavy };
