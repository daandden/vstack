import { editStoredFlow } from '../../../../tests/support/flow-store.ts';
import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { questionMedia } from './flow-reader-question-media.ts';

const wide = `block-beta
  columns 3
  sub["Subagents<br/>send what they find.<br/>Only the agent asks you"] files["Pictures and files<br/>copied, so the page works<br/>when originals are gone"] builds["GitHub and builds<br/>only read, for the state<br/>of tickets and checks"]
  agent["1. Agent<br/>writes the question and<br/>waits for your answer"] command["2. flow-page command<br/>checks each question<br/>and records each answer"] record["3. Task record<br/>keeps every version of it<br/>on your Mac"]
  picker["7. Question picker in omp<br/>the only place to answer:<br/>pick, or type a note"] plugin["vstack in omp<br/>notices the open picker<br/>and its question"] server["4. Page server<br/>runs on your Mac, sends<br/>changes to the open page"]
  user["6. You<br/>read on the page,<br/>answer in the picker"] link["Link above the picker<br/>opens the page when<br/>it is not open yet"] page["5. Flow page in Tern<br/>shows the full question,<br/>has no answer button"]
  class user warn
  ${['agent command', 'command record', 'record server', 'server page', 'page user', 'agent picker'].map(edge => edge.replace(' ', ' -- "the question on its way to you" --> ')).join('\n  ')}
  ${['user picker', 'picker agent', 'agent command', 'command record'].map(edge => edge.replace(' ', ' -- "your answer on its way back" --> ')).join('\n  ')}
  ${['sub agent', 'command files', 'builds server', 'picker plugin', 'plugin server', 'plugin link', 'link page'].map(edge => edge.replace(' ', ' -- "helpers" --> ')).join('\n  ')}`;

const narrow = `flowchart TD
  subgraph send[The question on its way to you]
    agent["1. Agent<br/>writes the question and waits"] one@--> command["2. flow-page command<br/>checks the question and gives it a Q number"]
    command two@--> record["3. Task record<br/>keeps every version of it on your Mac"]
    record three@--> server["4. Page server<br/>sends the change to the open page"]
    server four@--> page["5. Flow page in Tern<br/>shows the full question, has no answer button"]
    page five@--> user["6. You<br/>read on the page, answer in the picker"]:::warn
  end
  subgraph reply[Your answer on its way back]
    picker["7. Question picker in omp<br/>the only place to answer: pick, or type a note"] six@--> back["Back to 1. Agent<br/>reads your answer and continues"]
    back seven@--> capture["Then 2. flow-page command<br/>records your answer"]
    capture eight@--> save["Then 3. Task record<br/>keeps your exact words"]
  end
  subgraph helpers[Helpers]
    sub["Subagents<br/>to the Agent: what they found"]
    plugin["vstack in omp<br/>from the picker to the Page server: which question is open"]
    link["Link above the picker<br/>to the Flow page, when it is not open"]
    files["Pictures and files<br/>from the command: copies of the originals"]
    builds["GitHub and builds<br/>to the Page server: state of tickets and checks"]
  end
  class one,two,three,four,five changed
  class six,seven,eight warn`;

const result: ScreenFixture = f => {
	const flow = f.open('Flow page rewrite', 'research', 'a Flow page you can read in seconds.', 'Research is done, the design is next.');
	const title = 'A stopped page can never lose your answer';
	const caption = 'Your answer goes 7, 1, 2, 3 and never passes the page or its server.';
	f.file('delivery.mmd', wide);
	f.file('paths.mmd', narrow);
	const { guide } = f.send(flow,
		{ kind: 'attachment', ref: 'delivery', type: 'mermaid', caption, origin: 'Delivery audit', path: 'delivery.mmd', narrow_path: 'paths.mmd' },
		{ kind: 'result', ref: 'guide', shape: 'document', title,
			summary: 'You read on the page and answer in the picker. For example, when the page server stops, the picker still works, and your answer is saved in the task record. The page catches up later.',
			sections: [{ heading: 'How it works', blocks: [{ figure: 'delivery' }] }],
		});
	f.finish(flow);
	editStoredFlow(f.home, flow.flow, state => { state.results[0]!.captured = '2026-12-12T09:25:00Z'; });
	return {
		url: `${flow.live.url}#${guide}`,
		diagram: { agreed: '.canvas, .menu > svg', reader: '.decision-visual, .figure-viewport' },
		async act(page) { await page.keyboard.press('Home'); },
		async check(page) {
			await page.getByRole('heading', { name: title, exact: true }).waitFor();
			const figure = page.getByRole('img', { name: caption });
			if (page.viewportSize()!.width === 400) await figure.getByText('Then 3. Task record').waitFor();
			else await figure.locator('svg').waitFor();
			await page.waitForFunction(() => window.scrollY === 0);
		},
	};
};

function enlarge(source: ScreenFixture, zoom = false): ScreenFixture {
	return f => {
		const view = source(f);
		return {
			...view,
			diagram: source === result ? view.diagram : { agreed: '.canvas.f3', reader: '.decision-visual, .figure-viewport' },
			async act(page) {
				await view.act?.(page);
				await view.check(page);
				await page.getByRole('button', { name: /^Enlarge figure:/ }).first().click();
				const dialog = page.getByRole('dialog');
				await dialog.getByRole('img').locator('svg').waitFor();
				if (zoom) await dialog.getByRole('button', { name: 'Zoom figure' }).click();
			},
			async check(page) {
				const dialog = page.getByRole('dialog');
				await dialog.getByRole('button', { name: 'Zoom figure', pressed: zoom }).waitFor();
				if (zoom) await dialog.getByRole('img', { name: 'Figure position' }).waitFor();
			},
		};
	};
}

export const figures = { 51: result, 52: result, 53: result, 54: enlarge(result), 55: enlarge(result, true), 56: enlarge(questionMedia[7]) };
