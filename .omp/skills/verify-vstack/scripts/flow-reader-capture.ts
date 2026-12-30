import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { stages, results, states } from './flow-reader-cases.ts';
import { design } from './flow-reader-design.ts';
import { installFlowRuntimePackage } from '../../../../tests/support/flow-runtime-package.ts';

export type Receipt = { flow: string; stage: string; revision: number; live: { url: string }; refs: Record<string, string> };
export const themes = ['dark', 'light'] as const;
export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
export const unfold = async (page: Page, name: string | RegExp) => {
	const control = button(page, name).first();
	if (await control.getAttribute('aria-expanded') !== 'true') await control.click();
};

const [output, session, agent, group, ...screens] = process.argv.slice(2);
const groups = ['questions', 'history', 'overview', 'menus', 'results', 'states', 'compare'];
if (!output || !session || !agent || !group || !groups.includes(group)) {
	throw Error(`Usage: flow-reader-capture.ts <new evidence directory> <session> <agent> <${groups.join('|')}> [screen numbers | all]`);
}
if (process.env.FLOW_READER_ASSETS || process.env.FLOW_READER_SERVER) throw Error('Unset candidate reader overrides');
const out = resolve(output);
const root = process.cwd();
if (out === root || out.startsWith(`${root}/`)) throw Error('Keep capture evidence outside the checkout');
mkdirSync(out);
const home = join(out, 'home');
let project = join(out, 'project');
mkdirSync(project);
const socket = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } });
const port = socket.port;
socket.stop(true);
const env = { PATH: process.env.PATH!, HOME: join(out, 'default-home'), VSTACK_FLOW_PORT: String(port), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', TZ: 'UTC' };
const log = (file: string, value: unknown) => appendFileSync(join(out, `${file}.jsonl`), `${JSON.stringify(value)}\n`);
const save = (file: string, value: unknown) => writeFileSync(join(out, `${file}.json`), JSON.stringify(value, null, 2));
// The last release before questions refused skill names (8f1e940a). Its Stages could also finish without a result.
const EARLIER_RELEASE = 'df52bd1dbc322bd5bbbb6d5559847c88e24bbab7';
let installed: string | undefined;
function earlierPlugin() {
	if (installed) return installed;
	const folder = join(out, 'earlier-release');
	mkdirSync(folder);
	const skills = ['flow-page', 'vstack-tmp', 'vstack-figures'].map(name => `plugin/skills/${name}`);
	const r = Bun.spawnSync(['bash', '-c', 'set -o pipefail; git archive "$1" "${@:3}" | tar -x -C "$2"', '_', EARLIER_RELEASE, folder, 'plugin/package.json', ...skills], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
	if (r.exitCode) throw Error(r.stderr.toString());
	installFlowRuntimePackage(join(folder, 'plugin'));
	return installed = join(folder, 'plugin');
}
let time: string | undefined, earlier = false;
/** Runs the commands in `act` on a past day. */
function at<T>(when: string, act: () => T): T {
	const previous = time;
	time = when;
	try { return act(); } finally { time = previous; }
}
/** Runs the commands in `act` with the earlier release, for records that today's commands refuse. */
function inEarlierRelease<T>(act: () => T): T {
	earlier = true;
	try { return act(); } finally { earlier = false; }
}
function cli(args: string[], items?: object[]): Receipt {
	const plugin = earlier ? earlierPlugin() : join(root, 'plugin');
	const clock = time ? ['--preload', join(import.meta.dir, 'flow-reader-clock.ts')] : [];
	const command = [process.execPath, ...clock, join(plugin, 'skills/flow-page/scripts/flow-page.ts'), ...args, '--home', home, '--session', session!, '--agent', agent!];
	const r = Bun.spawnSync(command, { cwd: project, env: { ...env, ...(time ? { FLOW_CAPTURE_TIME: time } : {}), ...(earlier ? { VSTACK_FLOW_HOST: 'off' } : {}) }, stdin: items ? Buffer.from(JSON.stringify({ version: 1, items })) : 'ignore', stdout: 'pipe', stderr: 'pipe' });
	log('commands', { command, time, items, exit: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() });
	if (r.exitCode) throw Error(`${args[0]}: ${r.stderr}`);
	const receipt = JSON.parse(r.stdout.toString());
	if (!earlier && receipt.live && !receipt.live.url) throw Error(`${args[0]}: ${JSON.stringify(receipt.live)}`);
	return receipt;
}
const open = (title: string, skill = 'grill-with-docs', goal = title, status = 'Reviewing the change.') => cli(['open', '--skill', skill, '--title', title, '--goal', goal, '--status', status]);
const stage = (flow: Receipt, skill: string, ...args: string[]) => cli(['open', '--status', 'Reviewing the change.', '--flow', flow.flow, '--skill', skill, ...args]);
const send = (flow: Receipt, ...items: object[]) => cli(['submit', '--flow', flow.flow, '--stage', flow.stage], items).refs;
const finish = (flow: Receipt) => {
	const shown = cli(['show', '--flow', flow.flow]) as unknown as { stages: { id: string; status?: { sentence: string }; assumed: object[]; questions: object[] }[] };
	const stage = shown.stages.find(s => s.id === flow.stage)!;
	return send(flow, { kind: 'stage', state: 'finished', result: stage.status?.sentence ?? 'Review complete.',
		meaning: stage.assumed.length || stage.questions.length ? ['The recorded decisions apply.'] : undefined });
};
const close = (flow: Receipt) => cli(['close', '--flow', flow.flow]);
const migrate = (name: string, records: object[], stage = 'grill') => {
	const r = Bun.spawnSync([process.execPath, join(root, 'plugin/skills/vstack-tmp/scripts/path.ts'), '--home', home], { cwd: project, env, stdout: 'pipe', stderr: 'pipe' });
	if (r.exitCode) throw Error(r.stderr.toString());
	const folder = join(r.stdout.toString().trim(), 'grilling', name);
	mkdirSync(folder, { recursive: true });
	writeFileSync(join(folder, 'page.jsonl'), records.map(record => JSON.stringify(record)).join('\n') + '\n');
	return { ...cli(['migrate', folder]), stage };
};
const newProject = (name: string) => {
	project = join(out, name);
	mkdirSync(project);
	const r = Bun.spawnSync(['git', 'init', '-q', '-b', 'fixture'], { cwd: project, env, stdout: 'pipe', stderr: 'pipe' });
	if (r.exitCode) throw Error(r.stderr.toString());
	return project;
};
const file = (name: string, text: string | Uint8Array) => writeFileSync(join(project, name), text);
const browser = await chromium.launch({ headless: true });
const failures: string[] = [];
type Check = (page: Page) => Promise<unknown>;
type ViewOptions = { keepScroll?: boolean; width?: number; engine?: typeof browser; check?: Check };
const visibleView = (page: Page) => page.locator('main [data-tab]:visible');
const openPage = async (theme: typeof themes[number], height: number, opts: { width?: number; engine?: typeof browser } = {}) => {
	const context = await (opts.engine ?? browser).newContext({ viewport: { width: opts.width ?? 880, height }, colorScheme: theme, reducedMotion: 'reduce', deviceScaleFactor: 1 });
	const page = await context.newPage();
	page.setDefaultTimeout(4000);
	const errors: string[] = [];
	page.on('pageerror', error => errors.push(error.message));
	return { page, errors };
};
const go = async (page: Page, target: string, selector = 'main') => {
	const response = await page.goto(target);
	if (response && !response.ok()) throw Error(`Navigation HTTP ${response.status()}`);
	await page.locator(selector).first().waitFor();
	await page.waitForFunction(() => 'flowReaderAgent' in window);
};
const shot = async (name: string, page: Page, theme: typeof themes[number], { keepScroll = false, errors = [], check }: { keepScroll?: boolean; errors?: string[]; check: Check }) => {
	await page.evaluate(async keep => {
		await document.fonts.ready;
		if (!keep) scrollTo(0, 0);
		await new Promise(requestAnimationFrame);
	}, keepScroll);
	await check(page);
	log('actions', { name, theme, state: 'verified before capture', url: page.url() });
	const geometry = await page.evaluate(() => {
		const selectors = '.bar, main, .catch-up, [data-stage-card], [data-reading], h1, h2, h3, summary, button, [role="dialog"], figure, table, .state-dot, .observation-row, .step-done, .progress-separator, pre, dl, dt, dd, time, b, strong, a, code, hr';
		const text = [];
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		const range = document.createRange();
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const value = node.nodeValue!;
			const parent = node.parentElement!;
			if (!value.trim() || !parent.getClientRects().length || parent.closest('script,style,svg,.sr-only')) continue;
			const style = getComputedStyle(parent);
			if (style.visibility !== 'visible') continue;
			const words = [];
			for (const match of value.matchAll(/\S+/gu)) {
				range.setStart(node, match.index);
				range.setEnd(node, match.index + match[0].length);
				const rects = Array.from(range.getClientRects(), r => [r.x, r.y, r.width, r.height]);
				if (rects.length) words.push({ text: match[0], rects });
			}
			if (words.length) text.push({ value, words, size: style.fontSize, weight: style.fontWeight, color: style.color });
		}
		return {
			viewport: [innerWidth, innerHeight], scrollY, dark: document.documentElement.classList.contains('dark'),
			overflow: document.documentElement.scrollWidth - innerWidth, fragment: location.hash,
			text,
			controls: Array.from(document.querySelectorAll('input:not([type="hidden"]), [role="radio"], [data-reader-button][data-disabled], .decision-visual, .decision-visual img, .figure-backdrop')).filter(el => el.getClientRects().length).map(el => {
				const s = getComputedStyle(el);
				return {
					tag: el.tagName, slot: el.getAttribute('data-slot'), text: el.getAttribute('aria-label') ?? el.getAttribute('alt') ?? el.textContent?.trim(),
					rect: el.getBoundingClientRect().toJSON(), checked: el.getAttribute('aria-checked'), state: el.hasAttribute('data-checked'),
					color: s.color, background: s.backgroundColor, border: s.borderTop, opacity: s.opacity, padding: s.padding,
				};
			}),
			parts: Array.from(document.querySelectorAll(selectors)).filter(el => el.getClientRects().length).map(el => {
				const s = getComputedStyle(el);
				return { text: el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 110), rect: el.getBoundingClientRect().toJSON(), active: document.activeElement === el,
					font: s.font, color: s.color, background: s.backgroundColor, borderRadius: s.borderRadius, padding: s.padding, outline: s.outline, outlineOffset: s.outlineOffset };
			}),
		};
	});
	const cdp = await page.context().newCDPSession(page);
	const fonts: Record<string, unknown> = {};
	try {
		await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
		const { root: dom } = await cdp.send('DOM.getDocument');
		for (const selector of ['[data-stage-card] h2', 'main h1', 'main h2', '.catch-up [role=status]', '[data-stage-card] p', '.needs-you']) {
			const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: dom.nodeId, selector });
			if (nodeId) fonts[selector] = (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts;
		}
	} finally { await cdp.detach(); }
	const file = `${name}-${theme === 'dark' ? 'mocha' : 'latte'}`;
	const png = await page.screenshot({ animations: 'disabled' });
	await Bun.write(join(out, `${file}.webp`), await new Bun.Image(png).webp({ lossless: true }).bytes());
	const full = await page.screenshot({ animations: 'disabled', fullPage: true });
	await Bun.write(join(out, `${file}.full.webp`), await new Bun.Image(full).webp({ lossless: true }).bytes());
	writeFileSync(join(out, `${file}.aria.txt`), await page.locator('body').ariaSnapshot());
	save(file, { name, theme, fonts, errors, ...geometry });
	if ((theme === 'dark') !== geometry.dark || geometry.overflow > 0 || errors.length) {
		throw Error(`${file}: wrong theme, overflow, or browser error; see capture JSON`);
	}
	log('captures', { name, theme, file });
};
const report = (name: string, error: unknown) => {
	failures.push(`${name}: ${String(error)}`); log('failures', failures.at(-1));
};
const view = async (name: string, height: number, target: string, action: Check, opts?: ViewOptions) => {
	for (const theme of themes) {
		const { page, errors } = await openPage(theme, height, opts);
		try {
			await go(page, target);
			const active = visibleView(page);
			await active.waitFor();
			const initialView = await active.getAttribute('data-tab');
			await action(page);
			await shot(name, page, theme, { ...opts, errors, check: async () => {
				if (!await active.isVisible() || await active.getAttribute('data-tab') !== initialView) throw Error(`Expected view ${initialView}`);
				await opts?.check?.(page);
			} });
		} catch (error) { report(`${name}/${theme}`, error); }
		finally { await page.context().close(); }
	}
};
const fixture = { root, out, home, browser, cli, at, inEarlierRelease, open, stage, send, finish, close, migrate, newProject, file, openPage, go, shot, report, view };
export type Fixture = typeof fixture;
try {
	save('browser', { backend: 'Playwright headless Chromium', version: browser.version(), executable: chromium.executablePath(), hostPort: port, main: `${root}/plugin/skills/flow-page/reader/server/index.mjs` });
	if (group === 'compare') await design(fixture, screens);
	else if (group === 'results') await results(fixture, process.env.FLOW_READER_CASE);
	else if (group === 'states') await states(fixture);
	else await stages(fixture, group);
} finally {
	await browser.close();
	cli(['host', 'stop']);
}
if (failures.length) throw Error(failures.join('\n'));
