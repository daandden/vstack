import type { Page } from 'playwright-core';
import { charts, measurements, topics } from './flow-reader-measurements.ts';
import type { Fixture } from './flow-reader-capture.ts';
import { decisionBrief } from '../../../../tests/support/decision-brief.ts';
import { editStoredFlow } from '../../../../tests/support/flow-store.ts';
import { reviewFixtures } from './flow-reader-review.ts';
import { reask } from './flow-reader-reask.ts';

type Flow = Pick<Fixture, 'home' | 'cli' | 'open' | 'stage' | 'send' | 'finish' | 'close' | 'file'>;
export type ScreenFixture = (flow: Flow) => {
	url: string;
	beforeOpen?: (page: Page) => Promise<void>;
	act?: (page: Page) => Promise<void>;
	check: (page: Page) => Promise<void>;
	diagram?: { agreed: string; reader: string };
};

const code: ScreenFixture = f => {
	const flow = f.open('Ctrl+Shift+T does nothing', 'diagnosing-bugs', 'Ctrl+Shift+T opens a new working copy in Tern.', 'The agent proposes a repair next.');
	const title = 'A Git hook stops new working copies';
	const { cause } = f.send(flow, {
		kind: 'result', ref: 'cause', shape: 'code', label: 'Cause', title,
		summary: '**Until it is repaired,** Ctrl+Shift+T fails in this repo whenever a new copy already has its own `mcp.json`.\n\nYour company repo has a script that runs after each new checkout. It wants to link one settings file. When that place already holds something other than the expected link, it stops with an error, and Tern shows that error.',
		entries: [{
			file: 'component-magellan/.git/omp/hooks/dispatch', line: 8, mark: 12,
			code: `if [ ! -e "$target" ] && [ ! -L "$target" ]; then
   ln -s "$common/omp/mcp.json" "$target"
elif [ "$(readlink "$target")" != "$common/omp/mcp.json" ]; then
   echo "OMP: existing $target preserved" >&2
   exit 1
fi`,
			note: 'Line 12 is the one that stops everything: `exit 1` tells Git that the checkout failed.',
		}],
	});
	editStoredFlow(f.home, flow.flow, state => {
		state.results[0]!.captured = '2026-11-11T14:59:00Z';
	});
	return {
		url: `${flow.live.url}#${cause}`,
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			await page.getByRole('heading', { name: title, exact: true }).waitFor();
			await page.getByText('OMP: existing $target preserved', { exact: false }).first().waitFor();
			await page.locator('mark').filter({ hasText: 'exit 1' }).waitFor();
			await page.waitForFunction(() => window.scrollY === 0);
		},
	};
};

const waiting: ScreenFixture = f => {
	const now = 'The change is built and tested on a branch. Nothing is live yet.';
	const flow = f.open('Improve the diagram drawer', 'implement', 'draw diagrams with fewer tokens and no loss in quality.', now);
	const title = 'The new drawing instructions make worse diagrams. Fix them, ship them, or stop?';
	const { drawing } = f.send(flow, {
		kind: 'round', now, questions: [{
			ref: 'drawing', title,
			description: 'The change removes the limit on how many boxes a diagram may hold. It also adds a reading map: a list of which rule pages to read and which to skip.',
			example: 'For example, crossing arrows lose the small bridge that shows they are separate.',
			brief: decisionBrief('the drawing instructions', { recommended: true }),
			needs: [{ kind: 'prose', need: 'Compare diagram quality and token savings.' }],
			options: [
				{ label: 'Test again without the reading map', does: 'Agents read all rule pages again. The box limit stays removed. Then the 24 comparisons run once more.', recommended: 'Best first step, because it shows whether the map is the cause.', gains: ['Shows whether removing the limit alone helps.'], costs: ['About 15 more minutes.'] },
				{ label: 'Add the skipped page to the map', does: 'The map keeps skipping other pages but includes the arrow rules. Then the 24 comparisons run once more.', gains: ['Still skips the other pages, so a part of the saving stays.'], costs: ['The cause is a guess, so it can lose again.'] },
				{ label: 'Ship it as it is', does: 'The new instructions go live for every diagram.', gains: ['Normal drawings cost 28% fewer tokens.'], costs: ['Diagrams get worse. The new drawing won only 5 of 24 comparisons.'] },
				{ label: 'Stop here', does: 'The work stays on its branch, with these results. Diagrams stay as they are today.', gains: ['Nothing gets worse, and the work is kept.'], costs: ['The task stays open.'] },
			],
		}],
	});
	return {
		url: `${flow.live.url}#${drawing}`,
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			const titleLink = page.getByRole('link', { name: 'Improve the diagram drawer', exact: true });
			if (await titleLink.evaluate(el => el.scrollWidth > el.clientWidth)) throw Error('Clipped Flow title');
			await page.getByRole('button', { name: 'Needs you · 1', exact: true }).waitFor();
			await page.getByRole('status').filter({ hasText: now }).waitFor();
			await page.getByRole('heading', { name: title, exact: true }).waitFor();
			await page.waitForFunction(() => window.scrollY === 0);
		},
	};
};

export const fixtures: Partial<Record<number, ScreenFixture>> = {
	1: waiting, 2: waiting, 3: waiting, 16: reask, 30: topics, 60: code,
	62: measurements, 63: measurements, 64: charts, 65: charts, 66: charts,
	...reviewFixtures,
};
export const pageStates: Partial<Record<string, ScreenFixture>> = {};
