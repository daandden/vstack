import { readFileSync } from 'node:fs';
import type { ScreenFixture } from './flow-reader-fixtures.ts';
import { option, pick, q, round, words } from './flow-reader-stage-cases.ts';
import { account, sessions } from './flow-reader-round.ts';

const blank = (question: string) => ({ kind: 'answer', question, response: { status: 'empty' } });

const lastQuestion: ScreenFixture = f => {
	const now = 'One answer is left, then the build starts.';
	const flow = f.open('UI SDK and OpenPencil', 'implement-spec', 'agents build web pages with UI SDK and hand over designs from OpenPencil.', now);
	const refs = f.send(flow, round(now, sessions, account));
	f.send(flow, pick(refs.sessions!), blank(refs.account!));
	return {
		url: `${flow.live.url}#${flow.stage}`,
		async check(page) {
			await page.getByRole('heading', { name: account.title }).waitFor();
			await page.getByRole('button', { name: /Q1 .*You: Yes, for this run/ }).waitFor();
		},
	};
};

function repairs(answered: boolean): ScreenFixture {
	return f => {
		const now = 'The cause is found and nothing is changed yet.';
		const flow = f.open('Missing question pop-ups', 'diagnosing-bugs', 'a question never opens without its page link.', now);
		const title = 'Which of these should the agent repair or build?';
		const { how, what } = f.send(flow, { kind: 'status', verdict: 'Your answer sets the repair.', sentence: now }, round(now,
			q('how', 'How do we repair the missing link card?', { options: [
				option('Listen for the new signal', 'The card works on the new omp.', 'Old versions need a separate check.'),
				option('Return to the older omp', 'No new code.', 'You lose later fixes.'),
			] }),
			q('what', title, {
				multi: true, brief: { no_recommendation: 'The agent recommends nothing here, because only you know what you missed.' },
				description: 'After omp updated to 19.3.0, the link card and the jump to the question stopped working. Opening the page by itself was never built, but you may have expected it. Q1 settled how the agent repairs. Here you say what it repairs. For example, if you leave out A, the card stays missing.',
				options: [
					{ label: 'The link card in omp', does: 'The card above the message box with the page link. It worked before 19.3.0.', gains: ['You see the link before every question, also when no page is open.'], costs: ['One more card above the message box, every time.'] },
					{ label: 'The open page jumps to the question', does: 'A Flow page that is already open in Tern moves to the question. It worked before 19.3.0.', gains: ['The full question is in front of you at once. You do not search for it.'], costs: ['It moves the page away from what you were reading, and you go back yourself.'] },
					{ label: 'Tern opens the page by itself', does: 'A new page opens beside omp when none is open. This would be a new feature.', gains: ['Every question comes with its page, also in a new session.'], costs: ['Panes open without you asking for them.', 'Each one takes space beside omp until you close it.'] },
				],
			})));
		f.send(flow, pick(how!), blank(what!));
		if (answered) f.send(flow, { kind: 'answer', question: what, response: { status: 'answered', picks: ['A', 'B'] } },
			{ kind: 'status', sentence: 'The agent repairs the card and the jump.' });
		return {
			url: `${flow.live.url}#${flow.stage}`,
			async act(page) {
				await page.keyboard.press('Home');
				if (answered) await page.getByRole('button', { name: /^Q2 Which of these/ }).click();
			},
			async check(page) {
				await page.getByRole('button', { name: /Q1 .*You: Listen for the new signal/ }).waitFor();
				if (answered) await page.getByRole('button', { name: /Q2 .*You: The link card in omp · The open page jumps to the question/, expanded: true }).waitFor();
				else await page.getByText('Q2 · Pick all that apply').waitFor();
				await page.getByRole('list', { name: 'Choices' }).getByText('Tern opens the page by itself').waitFor();
			},
		};
	};
}

const notes: ScreenFixture = f => {
	const now = 'The look is the last open point. Nothing is built yet.';
	const flow = f.open('Notes in chat', 'grill-with-docs', 'ask, /btw and coach notes that look native in Tern.', now);
	const title = 'Which look should the three notes in your chat share?';
	const window = 'Who draws the question window in Tern?';
	const side = 'Which `/btw` note do we follow?';
	const first = f.send(flow, round('The three notes need a shared design.', q('window', window), q('side', side), q('look', title)));
	f.send(flow, words(first.look!, 'need visual for these first', { outcome: 'question', unresolved: 'Show the three proposals.' }));
	const image = (ref: string, caption: string) => {
		const path = `${ref}.webp`;
		f.file(path, readFileSync(new URL(`../fixtures/chat-notes/${path}`, import.meta.url)));
		return { kind: 'attachment', ref, path, caption, type: 'image', origin: 'Tern chat note comparison' };
	};
	const preview = (attachment: string) => ({ kind: 'option-preview', attachment });
	const refs = f.send(flow,
		image('today', 'Today, from the top: the `/btw` answer, the English coach, the Flow page link'),
		image('grey', 'Grey Tern notes with btw, coach and flow tags'), image('callout', 'Tinted notes with an info icon'), image('advisor', 'White cards with bold titles and the source on the right'),
		round(now,
			q('window', window, { again: first.window, brief: { asked_again_because: 'The first picker left the window undecided.' }, options: [option('Our own plugin', 'We control the layout.', 'We maintain it.'), option('Tern', 'It shares app controls.', 'It depends on a Tern release.')] }),
			q('side', side, { again: first.side, brief: { asked_again_because: 'The first picker left the note style undecided.' }, options: [option('Tern’s own, in each app', 'Matches its app.', 'Two versions to test.'), option('One shared note', 'One design to test.', 'It looks different from Tern.')] }),
			q('look', title, {
				again: first.look, brief: { asked_again_because: 'the agent took pictures of today and drew all three looks.' },
				description: 'Three notes appear in your chat: the `/btw` answer, the English coach, and the Flow page link. In Q2 you chose Tern’s own note for `/btw`. That is the grey card in option A, and it is not built yet. Today each of the three still has its own look. The look you pick now is used for all three.',
				needs: [{ kind: 'source-view', need: 'Recognise the current notes.' }, { kind: 'option-preview', need: 'Compare each proposal.' }],
				figures: [{ kind: 'source-view', attachment: 'today' }],
				options: [
					{ label: 'Tern’s grey note', does: 'Light grey card. A small tag, `btw`, `coach` or `flow`, sits before a one-line title.', recommended: 'Best here, because you already chose it once.', gains: ['Matches what you chose for `/btw`.', 'One look for all three.'], costs: ['Loses the purple that sets notes apart from chat.'], preview: preview('grey') },
					{ label: 'Callout', does: 'Tinted card with an info icon, like a note in Markdown.', gains: ['The icon marks it as a note at once.', 'Notes in Markdown already look like this.'], costs: ['Reads like part of a chat reply, so you may skip it.'], preview: preview('callout') },
					{ label: 'Advisor card', does: 'Icon, bold title, and the source on the right.', gains: ['Shows on the right where each note comes from.'], costs: ['Differs from what you chose for `/btw`.', 'Has the most parts: icon, title and source.'], preview: preview('advisor') },
				],
			})));
	f.send(flow, pick(refs.window!), pick(refs.side!), blank(refs.look!));
	return {
		url: `${flow.live.url}#${refs.look}`,
		preview: { agreed: '.opt .look', reader: 'article ol img' },
		async act(page) {
			await page.getByRole('heading', { name: title }).waitFor();
			await page.keyboard.press('Home');
		},
		async check(page) {
			await page.getByRole('list', { name: 'Choices' }).getByRole('img').nth(2).waitFor();
			await page.getByRole('button', { name: /Q2 .*You: Tern’s own/ }).waitFor();
			await page.waitForFunction(() => scrollY === 0 && [...document.images].every(image => image.complete && image.naturalWidth));
		},
	};
};

export const answerFixtures = { 6: notes, 11: repairs(false), 12: repairs(true), 15: lastQuestion };
