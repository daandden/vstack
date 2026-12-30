import { editStoredFlow } from '../../../../tests/support/flow-store.ts';
import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { pick, q, round } from './flow-reader-stage-cases.ts';

export const topics: ScreenFixture = f => {
	const flow = f.open('Clean unused checkouts', 'clean-wt', 'remove working copies nobody uses, without losing work.', 'The approved removals are running.');
	const notes = [
		{
			ref: 'counts', title: 'Only 2 of 78 unused copies could go at once',
			summary: 'Of the 78 unused copies, two had no changes and are removed.',
			body: 'The other 76 hold changes and need a closer look first. The 120 unclear ones stay as they are.',
			sources: ['[which copies may go](#question-1)'],
			charts: [{ name: '227 working copies', unit: 'working copies', bars: [
				{ label: 'In use', value: 29 }, { label: 'Unused', value: 78 }, { label: 'Unclear', value: 120 },
			] }],
		},
		{
			ref: 'retry', title: 'Why the first counts were wrong',
			summary: 'Some checks ran from inside the folder they were checking.',
			body: 'The script saw its own process there and marked the folder as in use. The agent ran those checks again from a neutral folder. The rules that protect your files did not change.',
			sources: ['[the second batch](#question-2)'],
		},
		{
			ref: 'safety', title: 'Only the copies you ticked are removed',
			summary: 'Before each removal the script looks again.',
			body: 'It stops if someone uses the folder, if its content changed, or if it holds work that exists nowhere else.',
			sources: ['[the third batch](#question-3)'],
		},
	];
	const refs = f.send(flow, ...notes.map(note => ({ kind: 'topic', ...note })));
	for (const [i, names] of [['counts'], ['counts', 'retry'], ['safety']].entries()) {
		const { batch } = f.send(flow, round('The counts are ready.', q('batch', `Which copies may go in batch ${i + 1}?`, { topics: names.map(name => refs[name]) })));
		f.send(flow, pick(batch!));
	}
	return {
		url: `${flow.live.url}#topics`,
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			const view = page.getByRole('region', { name: 'Topic notes' });
			for (const { title } of notes) await view.getByRole('heading', { name: title }).waitFor();
			await view.getByRole('link', { name: 'Q3', exact: true }).waitFor();
			await view.getByText('227 working copies').waitFor();
		},
	};
};

function measured(f: Parameters<ScreenFixture>[0], flow: ReturnType<typeof f.open>, captured: string, title: string, facts: object) {
	const { report } = f.send(flow, { kind: 'result', ref: 'report', shape: 'metrics', title, ...facts });
	f.finish(flow);
	editStoredFlow(f.home, flow.flow, state => { state.results[0].captured = captured; });
	return { url: `${flow.live.url}#${report}`, async act(page) { await page.keyboard.press('Home'); }, async check(page) {
		await page.getByRole('heading', { name: title, exact: true }).waitFor();
		await page.waitForFunction(() => window.scrollY === 0);
	} } satisfies ReturnType<ScreenFixture>;
}

export const measurements: ScreenFixture = f => {
	const flow = f.open('Faster cleanup', 'implement', 'the cleanup check finishes while you wait.', 'The pull request is next.');
	return measured(f, flow, '2026-11-24T15:12:00Z', 'The check is 12 times faster: 23 minutes became 2', {
		workload: 'Speed test',
		outcome: 'It is faster because it reads far less from the disk. Checking 8 working copies at once was the fastest in this run and is the default. Checking 32 at once did not help.',
		environment: '“Before” was measured three times and “after” once, on this Mac, on the same 293 copies.',
		measurements: [
			{ ref: 'duration', name: 'Minutes for one full check.', unit: 'minutes', better: 'lower', note: 'Shorter is better. Blue: after the change.', bars: [
				{ label: 'Before', value: 23.1 }, { label: 'After, 1 at a time', value: 2, marked: true },
				{ label: 'After, 8 at a time', value: 1.9, marked: true }, { label: 'After, 32 at a time', value: 2, marked: true },
			] },
			{ ref: 'disk', name: 'Gigabytes read from disk.', unit: 'gigabytes', better: 'lower', note: 'Less is better. Blue: after the change.', bars: [
				{ label: 'Before', value: 206 }, { label: 'After, 8 at a time', value: 6, marked: true },
			] },
		],
	});
};

// Approximate lengths from the approved drawing. It gives the counts but no raw character lengths.
const lengths = [
	[176,6],[440,5],[807,7],[707,6],[634,4],[139,6],[239,6],[170,4],[389,5],[625,6],[361,6],[372,4],[506,4],[315,8],[656,2],[213,6],
	[156,4],[384,4],[111,9],[974,4],[764,2],[318,9],[349,6],[472,5],[631,7],[634,8],[57,4],[540,16],[358,4],[250,4],[568,4],[1426,12],
	[227,8],[455,6],[162,22],[281,4],[114,4],[108,6],[111,4],[506,8],[426,4],[94,6],[318,5],[534,6],[222,7],[341,6],[577,6],[980,5],
	[412,8],[222,5],[1321,8],[355,4],[1128,10],[432,8],[230,4],[298,4],[227,10],[526,5],[222,4],[1102,11],[369,4],[267,6],[852,11],[338,5],
	[435,4],[500,4],[162,4],[199,6],[491,7],[577,9],[273,6],[170,4],[602,6],[287,6],[901,7],[551,4],[392,11],[801,4],[395,5],[526,5],
	[202,6],[273,4],[264,4],[452,4],[392,6],[395,4],[321,5],[455,4],[116,4],[375,6],[236,4],[656,4],[332,7],[338,4],[520,4],[196,9],
	[313,4],[429,4],[545,4],[526,10],[315,10],[148,4],[753,5],[520,4],[398,4],[165,4],[190,6],[403,6],[932,7],[315,7],[384,13],[858,7],
	[372,5],[122,6],[273,24],[545,5],[477,4],[457,4],[449,4],[565,5],[503,6],[196,4],[193,4],[392,9],[227,4],[97,4],[210,4],[423,9],
	[599,5],[739,5],[332,6],[403,4],[744,4],[449,4],[304,9],[724,9],[250,5],[514,6],[526,9],[935,4],[82,8],[318,6],[401,10],[176,4],
	[403,5],[435,8],[210,4],[344,7],[136,6],[378,7],[310,6],[1565,10],[744,6],[531,5],[756,6],[338,4],[381,4],[304,6],[611,6],[298,4],
];

export const charts: ScreenFixture = f => {
	const flow = f.open('Flow page rewrite', 'research', 'a Flow page you can read in seconds.', 'Research is done, the design is next.');
	const counts = [9, 8, 12, 14, 0, 27, 3, 0, 0, 0, 0, 0, 11, 10, 21, 49, 14, 0, 0, 52, 29, 23, 0, 3, 6, 0, 0, 0, 28, 47, 7, 47];
	const view = measured(f, flow, '2026-12-12T09:10:00Z', 'The page must be fast for 3 questions and still work for 28', {
		workload: 'Your old tasks', outcome: 'The agent counted the questions in 74 old tasks. Three things follow for the page:',
		series: [{ ref: 'questions', label: 'Questions' }], measurements: [
			{ ref: 'tasks', name: 'Questions in one task, and how many tasks had that many.', unit: 'tasks', note: 'Blue: the smallest and the largest tasks.',
				finding: { title: '1. Open the question first, not a list.', detail: '41 tasks had 1 to 3 questions. For the five with 28 or more, old answers fold to one line.' },
				bars: [41, 9, 4, 7, 5, 1, 0, 0, 2, 5].map((value, i) => ({ label: i === 9 ? '28 or more' : `${3 * i + 1} to ${3 * i + 3}`, value, marked: i === 0 || i === 9 })) },
			{ ref: 'daily', name: 'Questions per day.', unit: 'questions', note: 'Blue: days with more than 45.',
				finding: { title: '2. Make each question clear on its own.', detail: 'On a busy day you answer about 50.' },
				bars: counts.map((value, i) => ({ date: new Date(Date.UTC(2026, 10, 11 + i)).toISOString().slice(0, 10), value, marked: value > 45 })) },
			{ ref: 'length', name: 'Number of pros and cons, by length of the question in characters.', unit: 'pros and cons', x_unit: 'characters', note: 'Each dot is one question.',
				finding: { title: '3. One option layout is enough.', detail: 'Longer questions do not have more pros and cons.' },
				chart: 'scatter', values: [{ series: 'questions', points: lengths.map(([x, y]) => ({ x, y })) }] },
		],
	});
	return { ...view, async check(page) {
		await view.check(page);
		await page.getByRole('button', { name: /^Exact numbers/, expanded: false }).waitFor();
		await page.getByText('52', { exact: true }).first().waitFor();
	} };
};
