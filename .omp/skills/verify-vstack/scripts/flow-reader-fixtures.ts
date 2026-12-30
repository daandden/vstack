import type { Page } from 'playwright-core';
import { charts, measurements, topics } from './flow-reader-measurements.ts';
import type { Fixture } from './flow-reader-capture.ts';
import { questionMedia } from './flow-reader-question-media.ts';
import { figures } from './flow-reader-figures.ts';
import { editStoredFlow } from '../../../../tests/support/flow-store.ts';
import { reviewFixtures } from './flow-reader-review.ts';
import { reask } from './flow-reader-reask.ts';
import { roundFixtures } from './flow-reader-round.ts';
import { comparison, tickets, timeline } from './flow-reader-rows.ts';
import { answerFixtures } from './flow-reader-answers.ts';
import { demo, files } from './flow-reader-files.ts';
import { readerStates } from './flow-reader-states.ts';
import { scriptQuiz, waitingQuiz } from './flow-reader-quiz.ts';
import { answerHistory } from './flow-reader-answer-history.ts';
import { finishedFixtures } from './flow-reader-finished.ts';
import { runningFixtures } from './flow-reader-running.ts';
import { overviewFixtures } from './flow-reader-overview.ts';
import { menuFixtures } from './flow-reader-menus.ts';
import { documentFixtures } from './flow-reader-documents.ts';

type Flow = Pick<Fixture, 'home' | 'cli' | 'open' | 'stage' | 'send' | 'finish' | 'close' | 'file' | 'migrate'>;
export type ScreenFixture = (flow: Flow) => {
	url: string;
	beforeOpen?: (page: Page) => Promise<void>;
	act?: (page: Page) => Promise<void>;
	check: (page: Page) => Promise<void>;
	diagram?: { agreed: string; reader: string };
	preview?: { agreed: string; reader: string };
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

export const fixtures: Partial<Record<number, ScreenFixture>> = {
	...overviewFixtures,
	...menuFixtures,
	...documentFixtures,
	...runningFixtures,
	...finishedFixtures,
	...questionMedia, 16: reask, 30: topics, 60: code,
	69: scriptQuiz, 70: waitingQuiz,
	...roundFixtures,
	...answerFixtures,
	62: measurements, 63: measurements, 64: charts, 65: charts, 66: charts,
	...answerHistory,
	48: comparison, 49: comparison, 57: tickets, 58: tickets, 59: timeline,
	...reviewFixtures,
	...figures,
	68: demo, 71: files,
};
export const pageStates: Partial<Record<string, ScreenFixture>> = { ...readerStates };
