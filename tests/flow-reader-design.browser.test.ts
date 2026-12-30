import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chromium, type Browser, type Page } from 'playwright-core';
import { compare, inspect, offlinePage } from '../.omp/skills/verify-vstack/scripts/flow-reader-comparison.ts';
import screens from '../.omp/skills/verify-vstack/scripts/flow-reader-screens.json';
import { join } from 'node:path';

let browser: Browser;
let page: Page;
beforeAll(async () => {
	browser = await chromium.launch();
	page = await offlinePage(browser, { width: 880, height: 1000 }, 'dark');
});
afterAll(async () => { await browser.close(); });

async function render(html: string, part?: string) {
	await page.setContent(`<!doctype html>${html}`);
	return inspect(page, { part });
}

test('compares what the reader sees, including a status dot, not font smoothing or a two-pixel move', async () => {
	const html = '<main><p>First</p><p>Second</p><i style="display:block;background:blue;width:6px;height:6px"></i></main>';
	const original = await render(html);
	const changes = async (copy: string) => compare(original, await render(copy)).map(f => f.kind);
	expect(await changes(html)).toEqual([]);
	expect(await changes(html.replace('<main>', '<main style="transform:translateX(2px);-webkit-font-smoothing:antialiased">'))).toEqual([]);
	expect(await changes(html.replace('First</p><p>Second', 'Second</p><p>First'))).toContain('order');
	expect(await changes(html.replace('width:6px', 'width:9px'))).toContain('position');
	expect(await changes(html.replace('First', 'Missing'))).toContain('text');
	expect(await changes(html.replace('blue', 'red'))).toContain('colour');
	expect(await changes(html.replace('<p>', '<p style="font-size:18px">'))).toContain('text size');
});

test('compares rendered colours, block sizes and visual reading order across different markup', async () => {
	const html = '<main style="display:flex;color:white"><p style="width:200px">First</p><p>Second</p></main>';
	const original = await render(html);
	const changes = async (copy: string) => compare(original, await render(copy)).map(f => f.kind);
	expect(await changes(html.replace('white', 'oklch(1 0 none)').replace('First', '<span>First</span>'))).toEqual([]);
	expect(await changes(html.replace('flex', 'flex;flex-direction:row-reverse'))).toContain('order');
	expect(await changes(html.replace('200px', '203px'))).toContain('position');
});

test('matches the same bar icon drawn with an SVG path or a CSS mask', async () => {
	const svg = '<svg style="display:block" width="16" height="16"><path d="M0 0H16V16H0Z" fill="blue"/></svg>';
	const mask = '<i style="display:block;width:16px;height:16px;background:blue;mask-image:linear-gradient(black,black)"></i>';
	const original = await render(svg);
	expect(compare(original, await render(mask))).toEqual([]);
	expect(compare(original, await render(mask.replace('blue', 'red'))).map(f => f.kind)).toContain('colour');
});

test('compares a diagram frame, caption, text and paints, but lets Pele move the boxes', async () => {
	const html = `<figure><div class="canvas"><svg width="300" height="90">
		<g transform="translate(5 20)"><rect width="50" height="30" fill="teal"/><text y="15">Work</text></g>
		<text x="180" y="45">Done</text></svg></div><figcaption>Process</figcaption></figure>`;
	const original = await render(html);
	const changes = async (copy: string) => compare(original, await render(copy)).map(f => f.kind);
	expect(await changes(html.replace('5 20', '80 30'))).toEqual([]);
	expect(await changes(html.replace('teal', 'blue'))).toContain('colour');
	expect(await changes(html.replace('Work', 'Start'))).toContain('text');
	expect(await changes(html.replace('<text y', '<text font-size="12" y'))).toContain('text size');
	expect(await changes(html.replace('Process', 'Timeline'))).toContain('text');
	expect(await changes(html.replace('height="90"', 'height="100"'))).toContain('position');
});

test('isolates a named state and compares the first viewport independently of the full page', async () => {
	const html = '<main><div><p>First</p><div>Loading</div></div><div><p>Next</p><div>Closed</div></div></main>';
	const part = await render(html, 'Next');
	expect(compare(part, await render(html.replace('Loading', 'Other'), 'Next'))).toEqual([]);
	expect(compare(part, await render(html.replace('Closed', 'Open'), 'Next')).map(f => f.kind)).toContain('text');
	await expect(render(html, 'Absent')).rejects.toThrow('Absent');
	const tall = '<p style="margin-top:1100px">Below</p>';
	const full = await render(tall);
	const first = await inspect(page, { viewportOnly: true });
	expect(compare(full, await render(tall.replace('Below', 'Different'))).map(f => f.kind)).toContain('text');
	expect(compare(first, await inspect(page, { viewportOnly: true }))).toEqual([]);
});

test('does not let baseline HTML reach even a loopback resource', async () => {
	let reached = false;
	const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch() { reached = true; return new Response(''); } });
	try {
		await page.setContent(`<img src="${server.url}">`);
		expect(reached).toBe(false);
	} finally { server.stop(true); }
});

test.if(!!process.env.VSTACK_DESIGN_BASELINES)('agreed screen 60 matches itself and detects each planted difference', async () => {
	const { sha256, width, height } = screens.find(s => s.number === 60)!;
	const file = join(process.env.VSTACK_DESIGN_BASELINES!, `${sha256}.html`);
	const verified = Bun.spawnSync([process.execPath, 'plugin/skills/doop/scripts/design-baseline.ts', 'verify', '--sha256', sha256, file]);
	expect(verified.exitCode, verified.stderr.toString()).toBe(0);
	const html = await Bun.file(file).text();
	await page.setViewportSize({ width, height });
	await page.setContent(html);
	const original = await inspect(page);
	const changes = async (copy: string) => {
		await page.setContent(copy);
		return compare(original, await inspect(page)).map(f => f.kind);
	};
	expect(await changes(html)).toEqual([]);
	expect(await changes(html.replace(/(<p><strong>Until.*?<\/p>)(<p>Your company.*?<\/p>)/s, '$2$1'))).toContain('order');
	expect(await changes(html.replace('<h1>', '<h1 style="transform:translateX(2px)">'))).toEqual([]);
	expect(await changes(html.replace('<h1>', '<h1 style="transform:translateX(3px)">'))).toContain('position');
	expect(await changes(html.replace('A Git hook', 'A hook'))).toContain('text');
	expect(await changes(html.replace('class="d blue"', 'class="d red"'))).toContain('colour');
	expect(await changes(html.replace('<h1>', '<h1 style="font-size:16px">'))).toContain('text size');
});
