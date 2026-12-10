import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(process.env.OPENPENCIL_ENTRY);
const { fontManager } = await import(pathToFileURL(require.resolve('@open-pencil/core/text')));
fontManager.setOnlineFontProviders({});
fontManager.setWebFontFetch(null);
for (const [family, style, file] of [
	['IosevkaTerm Nerd Font Mono', 'Regular', 'IosevkaTermNerdFontMono-Regular.ttf'],
	['IosevkaTerm Nerd Font Mono', 'SemiBold', 'IosevkaTermNerdFontMono-SemiBold.ttf'],
	['IosevkaTermSlab Nerd Font Mono', 'Bold', 'IosevkaTermSlabNerdFontMono-Bold.ttf'],
]) {
	let bytes;
	try {
		bytes = await readFile(join(process.env.FLOW_READER_FONT_DIR, file));
	} catch (cause) {
		throw new Error(`Strict render needs ${family} ${style}: ${file}`, { cause });
	}
	await fontManager.markLoaded(family, style, Uint8Array.from(bytes).buffer, 'local');
}
