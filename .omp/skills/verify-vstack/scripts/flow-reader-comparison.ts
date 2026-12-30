import type { Browser, Page } from 'playwright-core';

type Viewport = { width: number; height: number };
type Rect = Viewport & { x: number; y: number };
type Mark = { label: string; rect?: Rect; colour: string; size?: number; weight?: string };
type Finding = { kind: 'order' | 'text' | 'position' | 'colour' | 'text size' | 'font weight'; label: string; expected: unknown; actual: unknown };

export async function offlinePage(browser: Browser, viewport: Viewport, colorScheme: 'dark' | 'light') {
	const page = await browser.newPage({ viewport, colorScheme, deviceScaleFactor: 1, offline: true, serviceWorkers: 'block', reducedMotion: 'reduce' });
	await page.route('**/*', route => route.abort());
	return page;
}

type Inspection = { part?: string; viewportOnly?: boolean; diagram?: string; preview?: string };
export async function inspect(page: Page, { part, viewportOnly = false, diagram = '.canvas:has(.n, svg text)', preview }: Inspection = {}) {
	return page.evaluate(async ({ part, viewportOnly, diagram, preview }) => {
		await document.fonts.ready;
		await new Promise(requestAnimationFrame);
		const labels = part ? Array.from(document.querySelectorAll('main > div > p')).filter(p => p.textContent?.trim() === part) : [];
		const root = part ? labels[0]?.nextElementSibling : document.body;
		if (!root || (part && labels.length !== 1)) throw Error(`Expected one Design baseline part named ${part}`);
		const box = root.getBoundingClientRect();
		const crop = part ? { x: box.x + root.clientLeft, y: box.y + root.clientTop, width: root.clientWidth, height: root.clientHeight } : undefined;
		const marks: Mark[] = [];
		const range = document.createRange();
		// Doop writes hex values, while the reader uses OKLCH. Compare their rendered sRGB bytes.
		const pixel = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
		const inks = new Map<string, string>([['none', 'none']]);
		function ink(value: string) {
			let result = inks.get(value);
			if (!result) {
				pixel.clearRect(0, 0, 1, 1);
				pixel.fillStyle = value;
				pixel.fillRect(0, 0, 1, 1);
				result = pixel.getImageData(0, 0, 1, 1).data.join(',');
				inks.set(value, result);
			}
			return result;
		}
		function bounds(r: DOMRect): Rect | undefined {
			const x = r.x - (crop?.x ?? 0), y = r.y - (crop?.y ?? 0);
			if (!r.width || !r.height) return;
			if (viewportOnly) {
				const left = Math.max(0, x), top = Math.max(0, y);
				const width = Math.min(innerWidth, x + r.width) - left, height = Math.min(innerHeight, y + r.height) - top;
				if (width <= 0 || height <= 0) return;
				return { x: left, y: top, width, height };
			}
			return { x, y, width: r.width, height: r.height };
		}
		let diagramNumber = 0;
		type NodeBox = { rect: DOMRect; shape?: SVGGeometryElement; fill: string; border: string; words: string[] };
		const nodes: NodeBox[] = [];
		// Doop can draw the text beside the shape in the DOM. Use screen coordinates
		// only to find the smallest box behind each word, never to compare layouts.
		function labelNode(word: string, rect: DOMRect) {
			const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
			let owner: NodeBox | undefined;
			for (const node of nodes) {
				const { left, right, top, bottom, width, height } = node.rect;
				if (x < left || x > right || y < top || y > bottom) continue;
				if (owner && width * height > owner.rect.width * owner.rect.height) continue;
				if (node.shape && !node.shape.isPointInFill(new DOMPoint(x, y).matrixTransform(node.shape.getScreenCTM()!.inverse()))) continue;
				owner = node;
			}
			owner?.words.push(word);
		}
		function borders(style: CSSStyleDeclaration, colours: string[]) {
			for (const side of ['top', 'right', 'bottom', 'left']) {
				if (parseFloat(style.getPropertyValue(`border-${side}-width`))) colours.push(ink(style.getPropertyValue(`border-${side}-color`)));
			}
		}
		function walk(element: Element, background: string, palette?: Set<string>) {
			if (element.matches('script, style, template, .sr-only, defs, title, desc')) return;
			const style = getComputedStyle(element);
			if (style.display === 'none' || style.visibility !== 'visible' || style.opacity === '0') return;
			const fill = ink(style.backgroundColor);
			const painted = fill !== '0,0,0,0' && fill !== background;
			const screen = element.getBoundingClientRect();
			const rect = bounds(screen);
			if (preview && element.matches(preview)) {
				if (rect) marks.push({ label: 'preview image', rect, colour: '' });
				return;
			}
			if (rect && !palette && element instanceof SVGSVGElement && rect.width <= 24 && rect.height <= 24 && !element.querySelector('text')) {
				const paints = new Set<string>();
				for (const shape of element.querySelectorAll('path, line, polyline, polygon, rect, circle, ellipse')) {
					const { fill, stroke } = getComputedStyle(shape);
					if (fill !== 'none') paints.add(ink(fill));
					if (stroke !== 'none') paints.add(ink(stroke));
				}
				marks.push({ label: 'icon', rect, colour: [...paints].sort().join(' ') });
				return;
			}
			const frame = !palette && element.matches(diagram);
			if (frame) {
				if (!rect) return;
				palette = new Set();
				diagramNumber++;
			}
			if ((rect || palette) && (!part || element !== root)) {
				const colours: string[] = [];
				if (painted || style.maskImage !== 'none') colours.push(fill);
				const borderStart = colours.length;
				borders(style, colours);
				if (element instanceof SVGGeometryElement) {
					const fill = ink(style.fill), border = ink(style.stroke);
					colours.push(fill, border);
					if (palette && screen.width && screen.height && (fill !== 'none' || !element.matches('path, polyline'))) {
						nodes.push({ rect: screen, shape: element, fill, border, words: [] });
					}
				}
				if (palette && !frame) {
					for (const colour of colours) if (colour !== 'none') palette.add(colour);
					if (element.matches('.n, [data-figure-node]')) {
						const border = [...new Set(colours.slice(borderStart))].join(' ') || 'none';
						nodes.push({ rect: screen, fill: fill === '0,0,0,0' ? 'none' : fill, border, words: [] });
					}
					if (element instanceof HTMLElement) for (const pseudo of ['::before', '::after']) {
						const part = getComputedStyle(element, pseudo);
						if (['none', 'normal'].includes(part.content) || part.display === 'none' || part.visibility !== 'visible' || part.opacity === '0') continue;
						const paints = [ink(part.backgroundColor)];
						borders(part, paints);
						for (const colour of paints) if (colour !== '0,0,0,0') palette.add(colour);
					}
				} else if (frame || colours.length || element.matches('svg,img,video,canvas,iframe')) {
					const label = frame ? `diagram ${diagramNumber}` : style.maskImage !== 'none' ? 'icon' : 'block';
					marks.push({ label, rect, colour: colours.join(' ') });
				} else if (style.display === 'block' && element.matches('p,h1,h2,h3,figcaption,pre')) {
					marks.push({ label: 'text block', rect, colour: '' });
				}
			}
			for (const child of (element.shadowRoot ?? element).childNodes) {
				if (child instanceof Element) walk(child, painted ? fill : background, palette);
				if (!(child instanceof Text) || !parseFloat(style.fontSize)) continue;
				for (const match of child.data.matchAll(/\S+/gu)) {
					range.setStart(child, match.index);
					range.setEnd(child, match.index + match[0].length);
					const word = range.getBoundingClientRect();
					if (palette) labelNode(match[0], word);
					const rect = palette ? undefined : bounds(word);
					if (!rect && !palette) continue;
					const ctm = element instanceof SVGGraphicsElement ? element.getScreenCTM() : null;
					const size = parseFloat(style.fontSize) * (ctm ? Math.hypot(ctm.c, ctm.d) : 1);
					marks.push({
						label: `${palette ? `diagram ${diagramNumber} ` : ''}text: ${match[0]}`,
						rect, size, weight: style.fontWeight, colour: ink(element instanceof SVGElement ? style.fill : style.color),
					});
				}
			}
			if (frame) {
				for (const { words, fill, border } of nodes) {
					if (!words.length) continue;
					const label = words.join(' ');
					marks.push({ label: `diagram ${diagramNumber} fill: ${label}`, colour: fill });
					marks.push({ label: `diagram ${diagramNumber} border: ${label}`, colour: border });
				}
				nodes.length = 0;
				marks.push({ label: `diagram ${diagramNumber} paints`, colour: [...palette!].sort().join(' ') });
			}
		}
		// The body paints the whole canvas when the root has no background, however short its own box is.
		let background = ink(getComputedStyle(document.documentElement).backgroundColor);
		if (background === '0,0,0,0') background = ink(getComputedStyle(document.body).backgroundColor);
		if (!crop) marks.push({ label: 'block', rect: bounds(new DOMRect(0, 0, innerWidth, document.documentElement.scrollHeight)), colour: background });
		if (crop) {
			for (let parent: Element | null = root; parent; parent = parent.parentElement) {
				background = ink(getComputedStyle(parent).backgroundColor);
				if (background !== '0,0,0,0') break;
			}
			if (background !== '0,0,0,0') marks.push({
				label: 'block', rect: { x: 0, y: 0, width: crop.width, height: crop.height }, colour: background,
			});
		}
		walk(root, background);
		return { marks, crop };
	}, { part, viewportOnly, diagram, preview });
}

type Frame = Awaited<ReturnType<typeof inspect>>;
export function compare(reference: Frame, reader: Frame) {
	const findings: Finding[] = [];
	const byLabel = Map.groupBy(reader.marks, mark => mark.label);
	const seen = new Map<string, number>();
	const matched = new Set<Mark>();
	let previous: { expected: Rect; actual: Rect } | undefined;
	const flips = (before: number, after: number) => before * after < 0 && Math.abs(before - after) > 4;
	const order: Mark[] = [];
	for (const expected of reference.marks) {
		const { label } = expected;
		const index = seen.get(label) ?? 0;
		seen.set(label, index + 1);
		const actual = byLabel.get(label)?.[index];
		if (!actual) {
			findings.push({ kind: expected.size === undefined ? 'position' : 'text', label, expected, actual: null });
			continue;
		}
		matched.add(actual);
		if (expected.size !== undefined && expected.rect) order.push(actual);
		if (expected.colour !== actual.colour) findings.push({ kind: 'colour', label, expected: expected.colour, actual: actual.colour });
		if (expected.size !== actual.size) findings.push({ kind: 'text size', label, expected: expected.size, actual: actual.size });
		if (expected.weight !== actual.weight) findings.push({ kind: 'font weight', label, expected: expected.weight, actual: actual.weight });
		const a = expected.rect, b = actual.rect;
		if (a && b && expected.size !== undefined) {
			if (previous) {
				const left = previous.expected, right = previous.actual;
				if (flips(left.y - a.y, right.y - b.y) || (Math.abs(left.y - a.y) < 2 && Math.abs(right.y - b.y) < 2 && flips(left.x - a.x, right.x - b.x))) {
					findings.push({ kind: 'order', label, expected: a, actual: b });
				}
			}
			previous = { expected: a, actual: b };
		}
		if (a && b && (Math.abs(a.x - b.x) > 2 || Math.abs(a.y - b.y) > 2 || Math.abs(a.width - b.width) > 2 || Math.abs(a.height - b.height) > 2)) {
			findings.push({ kind: 'position', label, expected: a, actual: b });
		}
	}
	let index = 0;
	for (const actual of reader.marks) {
		const { label } = actual;
		if (!matched.has(actual)) findings.push({ kind: actual.size === undefined ? 'position' : 'text', label, expected: null, actual });
		else if (actual.size !== undefined && actual.rect && order[index++] !== actual) {
			findings.push({ kind: 'order', label: `word ${index}`, expected: order[index - 1].label, actual: label });
		}
	}
	return findings;
}
