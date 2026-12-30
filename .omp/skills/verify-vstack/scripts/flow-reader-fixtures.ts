import type { Page } from 'playwright-core';
import type { Fixture } from './flow-reader-capture.ts';
import { editStoredFlow } from '../../../../tests/support/flow-store.ts';

type Flow = Pick<Fixture, 'home' | 'cli' | 'open' | 'stage' | 'send' | 'finish' | 'close' | 'file'>;
export type ScreenFixture = (flow: Flow) => {
	url: string;
	beforeOpen?: (page: Page) => Promise<void>;
	act?: (page: Page) => Promise<void>;
	check: (page: Page) => Promise<void>;
	diagram?: { agreed: string; reader: string };
};

const code: ScreenFixture = f => {
	const flow = f.open('Ctrl+Shift+T does nothing', 'diagnosing-bugs');
	const title = 'A Git hook stops new working copies';
	const { cause } = f.send(flow, {
		kind: 'result', ref: 'cause', shape: 'code', title,
		summary: 'Until it is repaired, Ctrl+Shift+T fails in this repo whenever a new copy already has its own `mcp.json`. Your company repo has a script that runs after each new checkout. It wants to link one settings file. When that place already holds something other than the expected link, it stops with an error, and Tern shows that error.',
		entries: [{
			file: 'component-magellan/.git/omp/hooks/dispatch', line: 8,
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
		state.results[0].captured = new Date(2026, 10, 11, 14, 59).toISOString();
	});
	return {
		url: `${flow.live.url}#${cause}`,
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			await page.getByRole('heading', { name: title, exact: true }).waitFor();
			await page.getByText('OMP: existing $target preserved', { exact: false }).first().waitFor();
			await page.waitForFunction(() => window.scrollY === 0);
		},
	};
};

export const fixtures: Partial<Record<number, ScreenFixture>> = { 60: code };
export const pageStates: Partial<Record<string, ScreenFixture>> = {};
