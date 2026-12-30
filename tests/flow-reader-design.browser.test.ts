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

test('a recorded preview must occupy the whole space of the proposed look', async () => {
	await page.setContent('<div class="look" style="height:100px">Proposed note</div><p>Next choice</p>');
	const reference = await inspect(page, { preview: '.look' });
	await page.setContent('<img alt="Proposed note" style="display:block;width:100%;height:90px"><p>Next choice</p>');
	const findings = compare(reference, await inspect(page, { preview: 'img' }));
	expect(findings).toContainEqual(expect.objectContaining({ kind: 'position', label: 'preview image' }));
	expect(findings).toContainEqual(expect.objectContaining({ kind: 'position', label: 'text: Next' }));
});

test('reports lost emphasis even when monospace words keep their width', async () => {
	const original = await render('<pre>Use <b>this</b> option</pre>');
	expect(compare(original, await render('<pre>Use this option</pre>'))).toContainEqual({
		kind: 'font weight', label: 'text: this', expected: '700', actual: '400',
	});
});

test('a CSS arrow and an SVG edge must use the same paint', async () => {
	const css = '<style>.arrow::before {content:"";border-top:1px solid green}</style><div class="canvas" style="height:20px"><div class="n arrow"></div></div>';
	const line = '<div class="canvas" style="height:20px"><svg width="100" height="20"><path d="M0 10H90" stroke="green" fill="none"/><text></text></svg></div>';
	const drawn = await render(line);
	expect(compare(await render(css), drawn)).toEqual([]);
	expect(compare(await render(css.replace('green', 'red')), drawn).map(f => f.kind)).toContain('colour');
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

const nodes = {
	HTML: (fill: string, otherFill: string, border: string, otherBorder: string) => `<div class="canvas" style="height:90px">
		<div class="n" style="background:${fill};border:1px solid ${border}"><b>Work</b> item</div>
		<div class="n" style="background:${otherFill};border:1px solid ${otherBorder}">Done</div>
	</div>`,
	SVG: (fill: string, otherFill: string, border: string, otherBorder: string) => `<div class="canvas"><svg width="300" height="90" style="display:block">
		<rect x="160" y="10" width="90" height="40" fill="${otherFill}" stroke="${otherBorder}"/>
		<text x="170" y="35">Done</text>
		<g transform="translate(10 30)"><rect width="100" height="50" fill="${fill}" stroke="${border}"/>
			<text><tspan x="10" y="20" font-weight="bold">Work</tspan><tspan x="10" y="40">item</tspan></text></g>
	</svg></div>`,
};

for (const [form, draw] of Object.entries(nodes)) {
	test(`${form} diagram reports the labels whose fills or borders swapped`, async () => {
		const original = await render(draw('red', 'blue', 'green', 'purple'));
		const fills = compare(original, await render(draw('blue', 'red', 'green', 'purple')));
		expect(fills).toContainEqual({ kind: 'colour', label: 'diagram 1 fill: Work item', expected: '255,0,0,255', actual: '0,0,255,255' });
		expect(fills).toContainEqual({ kind: 'colour', label: 'diagram 1 fill: Done', expected: '0,0,255,255', actual: '255,0,0,255' });
		const borders = compare(original, await render(draw('red', 'blue', 'purple', 'green')));
		expect(borders).toContainEqual({ kind: 'colour', label: 'diagram 1 border: Work item', expected: '0,128,0,255', actual: '128,0,128,255' });
	});
}

test('matches HTML and SVG nodes despite a different order, layout and label wrapping', async () => {
	const colours = ['red', 'blue', 'green', 'purple'] as const;
	expect(compare(await render(nodes.HTML(...colours)), await render(nodes.SVG(...colours)))).toEqual([]);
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

test('a page state includes its surrounding page colour but not the border around the example', async () => {
	const frame = '<body style="margin:0;background:navy"><main><div><p>Reading</p><div style="border:1px solid grey"><div>Saved</div></div></div></main></body>';
	const agreed = await render(frame, 'Reading');
	const { width, height } = agreed.crop!;
	const viewport = page.viewportSize()!;
	await page.setViewportSize({ width, height });
	try {
		const reader = '<body style="margin:0;background:navy"><div>Saved</div></body>';
		expect(compare(agreed, await render(reader))).toEqual([]);
		expect(compare(agreed, await render(reader.replace('navy', 'red'))).map(f => f.kind)).toContain('colour');
	} finally { await page.setViewportSize(viewport); }
});

test('does not let baseline HTML reach even a loopback resource', async () => {
	let reached = false;
	const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch() { reached = true; return new Response(''); } });
	try {
		await page.setContent(`<img src="${server.url}">`);
		expect(reached).toBe(false);
	} finally { server.stop(true); }
});

async function agreedScreen(number: number) {
	const { sha256, width, height } = screens.find(s => s.number === number)!;
	const file = join(process.env.VSTACK_DESIGN_BASELINES!, `${sha256}.html`);
	const verified = Bun.spawnSync([process.execPath, 'plugin/skills/doop/scripts/design-baseline.ts', 'verify', '--sha256', sha256, file]);
	expect(verified.exitCode, verified.stderr.toString()).toBe(0);
	await page.setViewportSize({ width, height });
	return Bun.file(file).text();
}

for (const [number, first, second] of [[1, 'The agent reads', 'The map skips'], [7, 'Nothing', 'A process started by omp'], [33, 'PikPak, with the second key', 'Upload step'], [51, 'Subagents', '6. You']] as const) {
	test.if(!!process.env.VSTACK_DESIGN_BASELINES)(`agreed screen ${number} detects swapped node colours`, async () => {
		await page.setContent(await agreedScreen(number));
		const original = await inspect(page);
		expect(compare(original, await inspect(page))).toEqual([]);
		await page.evaluate(labels => {
			const boxes = labels.map(label => {
				const html = Array.from(document.querySelectorAll('.n')).find(node => node.checkVisibility() && node.textContent!.includes(label));
				if (html) return html as HTMLElement;
				const text = Array.from(document.querySelectorAll('svg text')).find(node => node.textContent!.includes(label))!;
				const { x, y } = text.getBoundingClientRect();
				return Array.from(document.querySelectorAll('svg rect')).findLast(node => {
					const { left, right, top, bottom } = node.getBoundingClientRect();
					return left <= x && x <= right && top <= y && y <= bottom;
				}) as SVGRectElement;
			});
			const [a, b] = boxes.map(box => ({ border: getComputedStyle(box).borderColor, stroke: getComputedStyle(box).stroke }));
			for (const [box, paint] of [[boxes[0]!, b!], [boxes[1]!, a!]] as const) {
				if (box instanceof HTMLElement) box.style.borderColor = paint.border;
				else box.style.stroke = paint.stroke;
			}
		}, [first, second]);
		const findings = compare(original, await inspect(page));
		for (const label of [first, second]) {
			expect(findings.some(f => f.kind === 'colour' && f.label.includes('border') && f.label.includes(label))).toBe(true);
		}
	});
}

// The planted differences keep the comparison honest whenever it learns to ignore something.
const planted = {
	order: (words: HTMLElement[]) => {
		const [first, second] = words.map(word => [word, word.nextElementSibling]).find(([a, b]) => b?.textContent!.trim()
			&& a!.textContent !== b.textContent && b.getBoundingClientRect().top >= a!.getBoundingClientRect().bottom) as Element[];
		second!.after(first!);
	},
	position: (words: HTMLElement[]) => { words[0]!.style.translate = '3px'; },
	text: (words: HTMLElement[]) => { words[0]!.textContent = 'Another'; },
	colour: (words: HTMLElement[]) => { words[0]!.style.color = 'rgb(1 2 3)'; },
	'text size': (words: HTMLElement[]) => { words[0]!.style.fontSize = '15px'; },
	'font weight': (words: HTMLElement[]) => { words[0]!.style.fontWeight = '300'; },
	'hidden text': (words: HTMLElement[]) => { words[0]!.style.fontSize = '0'; },
	'page background': () => { document.documentElement.style.background = 'rgb(1 2 3)'; },
};
for (const number of [5, 45, 57, 60]) {
	test.if(!!process.env.VSTACK_DESIGN_BASELINES)(`agreed screen ${number} matches itself and detects each planted difference`, async () => {
		const html = await agreedScreen(number);
		await page.setContent(html);
		const original = await inspect(page);
		for (const [name, plant] of Object.entries(planted)) {
			await page.setContent(html);
			expect(compare(original, await inspect(page))).toEqual([]);
			await page.evaluate(`(${plant})(Array.from(document.querySelectorAll('main *')).filter(el => !el.childElementCount && el.textContent.trim() && el instanceof HTMLElement && el.checkVisibility() && getComputedStyle(el).fontSize !== '0px'))`);
			const kind = { 'hidden text': 'text', 'page background': 'colour' }[name] ?? name;
			expect<string[]>(compare(original, await inspect(page)).map(f => f.kind), name).toContain(kind);
		}
	});
}

test.if(!!process.env.VSTACK_DESIGN_BASELINES)('a planted difference in the last page state of agreed screen 72 stays in that state', async () => {
	const html = await agreedScreen(72);
	await page.setContent(html);
	const parts = await page.locator('main > div > p').allTextContents();
	const originals = await Promise.all(parts.map(part => inspect(page, { part })));
	const word = 'Another';
	await page.locator('main > div > p').last().evaluate((label, word) => {
		const text = document.createTreeWalker(label.nextElementSibling!, NodeFilter.SHOW_TEXT, node => node.textContent!.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP).nextNode()!;
		text.textContent = word;
	}, word);
	for (const [i, part] of parts.entries()) {
		const kinds = compare(originals[i]!, await inspect(page, { part })).map(f => f.kind);
		if (i === parts.length - 1) expect(kinds).toContain('text');
		else expect(kinds).toEqual([]);
	}
});
