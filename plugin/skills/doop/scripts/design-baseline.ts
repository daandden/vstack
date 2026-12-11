// Exit codes: 0 done; 1 a refusal (mismatch, missing file, outside resource); 2 usage error.

import { createHash, randomBytes } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";

const USAGE = `Usage: design-baseline.ts store --store <root> --sha256 <hex> <file> [--sha256 <hex> <file>]...
       design-baseline.ts verify --sha256 <hex> <file>
       design-baseline.ts check-offline <html>`;

function usage(message: string): never {
  console.error(`${message}\n${USAGE}`);
  process.exit(2);
}

function refuse(message: string): never {
  console.error(message);
  process.exit(1);
}

const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function read(file: string): Buffer {
  try {
    return readFileSync(file);
  } catch (error) {
    refuse(`cannot read ${file}: ${(error as Error).message}`);
  }
}

const SHA256 = /^[0-9a-f]{64}$/;

function store(root: string, agreed: { file: string; expected: string }[]) {
  const planned = agreed.map(({ file, expected }) => {
    const bytes = read(file);
    const sha256 = digest(bytes);
    if (sha256 !== expected) refuse(`refusing ${file}: its SHA-256 is ${sha256}, not the agreed ${expected}; nothing was written`);
    const locator = `${sha256}${extname(file).toLowerCase()}`;
    const object = join(root, locator);
    const reused = existsSync(object);
    if (reused && !read(object).equals(bytes)) {
      refuse(`refusing ${file}: the store already has ${locator} with different bytes (${digest(read(object))}); nothing was written`);
    }
    return { file, bytes, sha256, locator, object, reused };
  });
  mkdirSync(root, { recursive: true, mode: 0o700 });
  for (const p of planned) {
    if (p.reused) continue;
    // Write a private temp file in the same directory, then hard-link it to the final name: the link fails when the
    // name already exists, so a concurrent writer can never be overwritten.
    const temp = join(root, `.${basename(p.locator)}.${randomBytes(6).toString("hex")}.tmp`);
    const fd = openSync(temp, "wx", 0o600);
    try {
      writeSync(fd, p.bytes);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    chmodSync(temp, 0o444);
    try {
      linkSync(temp, p.object);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || !read(p.object).equals(p.bytes)) {
        rmSync(temp, { force: true });
        refuse(`refusing ${p.file}: could not add ${p.locator} to the store: ${(error as Error).message}`);
      }
      p.reused = true;
    }
    rmSync(temp, { force: true });
  }
  console.log(JSON.stringify({ files: planned.map(({ file, sha256, locator, reused }) => ({ file, sha256, locator, reused })) }));
}

function verify(expected: string, file: string) {
  if (!existsSync(file)) refuse(`missing Design baseline file ${file}; expected SHA-256 ${expected}`);
  const actual = digest(read(file));
  if (actual !== expected) refuse(`SHA-256 mismatch for ${file}: expected ${expected}, found ${actual}`);
  console.log(JSON.stringify({ file, sha256: actual, match: true }));
}

type Reference = { kind: string; value: string };

const isInline = (value: string) => /^data:/i.test(value) || value.startsWith("#");
const unquote = (value: string) => value.trim().replace(/^(['"])(.*)\1$/s, "$2").trim();
const ENTITIES: Record<string, string> = { quot: '"', apos: "'", amp: "&", lt: "<", gt: ">" };
const decodeEntities = (value: string) => value.replace(/&(#(?:x[0-9a-f]+|\d+)|quot|apos|amp|lt|gt);/gi, (entity, name: string) => {
  if (!name.startsWith("#")) return ENTITIES[name.toLowerCase()] ?? entity;
  const hex = name[1].toLowerCase() === "x";
  const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\ufffd";
});
const TAG = /<([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTRIBUTE = /([^\s"'=<>/]+)\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+)/g;
const SRCSET_DESCRIPTOR = /^\d+(\.\d+)?[wxh],?$/;
const FONT_FACE = /@font-face\s*\{([^}]*)\}/gi;
const CSS_WIDE = new Set(["inherit", "initial", "unset", "revert", "revert-layer"]);

function outsideReferences(html: string): Reference[] {
  const references: Reference[] = [];
  const documents = [html];
  while (documents.length) scanDocument(documents.pop()!, references, documents);
  return references;
}

function scanDocument(html: string, references: Reference[], documents: string[]) {
  const add = (kind: string, raw: string) => {
    const value = unquote(raw);
    if (value && !isInline(value)) references.push({ kind, value });
  };
  let scanFrom = 0;
  const outerHtml: string[] = [];
  const css: string[] = [];
  const families: string[] = [];
  for (const tagMatch of html.matchAll(TAG)) {
    const [, tagName, attributes] = tagMatch;
    const tag = tagName.toLowerCase();
    for (const attrMatch of attributes.matchAll(ATTRIBUTE)) {
      const [, attributeName, raw] = attrMatch;
      const attribute = attributeName.toLowerCase();
      if (attribute === "src" || attribute === "poster") add(attribute, raw);
      else if (attribute === "srcset") {
        for (const token of unquote(raw).split(/\s+/)) {
          if (token && !SRCSET_DESCRIPTOR.test(token)) add("srcset", token.replace(/,$/, ""));
        }
      } else if ((attribute === "href" || attribute === "xlink:href") && ["link", "image", "use", "feimage"].includes(tag)) add(`<${tag} ${attribute}>`, raw);
      else if (attribute === "data" && tag === "object") add("<object data>", raw);
      else if (attribute === "srcdoc" && tag === "iframe") {
        documents.push(decodeEntities(unquote(raw)));
        const start = tagMatch.index + 1 + tagName.length + attrMatch.index;
        outerHtml.push(html.slice(scanFrom, start));
        scanFrom = start + attrMatch[0].length;
      } else if (attribute === "style") css.push(decodeEntities(unquote(raw)));
      else if (attribute === "font-family") families.push(decodeEntities(unquote(raw)));
    }
  }
  if (scanFrom) {
    outerHtml.push(html.slice(scanFrom));
    html = outerHtml.join(" ");
  }
  for (const [, text] of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) css.push(text);
  for (const [, importUrl, importQuoted, url] of html.matchAll(/@import\s+(?:url\(\s*([^)]*)\)|("[^"]*"|'[^']*'))|url\(\s*("[^"]*"|'[^']*'|[^)]*)\)/gi)) {
    if (url === undefined) add("@import", importUrl ?? importQuoted);
    else add("url()", url);
  }
  const embedded = new Set<string>();
  for (const text of css) {
    for (const [, face] of text.matchAll(FONT_FACE)) {
      const family = /font-family\s*:\s*([^;]+)/i.exec(face)?.[1];
      if (family) embedded.add(unquote(family).toLowerCase());
      for (const [, name] of face.matchAll(/local\(\s*([^)]*)\)/gi)) references.push({ kind: "@font-face local()", value: unquote(name) });
    }
    for (const [, value] of text.replace(FONT_FACE, "").matchAll(/font-family\s*:\s*([^;}]+)/gi)) families.push(value);
  }
  for (const value of families) {
    const first = unquote(value.replace(/!important\s*$/i, "").split(",")[0]);
    if (first && !CSS_WIDE.has(first.toLowerCase()) && !/^var\(/i.test(first) && !embedded.has(first.toLowerCase())) {
      references.push({ kind: "font-family without an embedded @font-face", value: first });
    }
  }
}

function checkOffline(file: string) {
  const references = outsideReferences(read(file).toString("utf8"));
  console.log(JSON.stringify({ file, references }));
  if (references.length > 0) {
    refuse(`${file} loads ${references.length} resource(s) from outside the file or a substituted font:\n${references.map((r) => `  ${r.kind}: ${r.value}`).join("\n")}`);
  }
}

const [command, ...rest] = process.argv.slice(2);
if (command === "--help" || command === "-h") {
  console.log(USAGE);
  process.exit(0);
}
if (command === "store") {
  if (rest[0] !== "--store" || !rest[1]) usage("store needs --store <root>");
  const pairs = rest.slice(2);
  if (pairs.length === 0 || pairs.length % 3 !== 0) usage("store needs --sha256 <hex> <file> for each file");
  const agreed: { file: string; expected: string }[] = [];
  for (let i = 0; i < pairs.length; i += 3) {
    const expected = pairs[i + 1].toLowerCase();
    if (pairs[i] !== "--sha256" || !SHA256.test(expected)) usage(`store needs --sha256 <64 hex characters> <file> for each file, got ${JSON.stringify(pairs.slice(i, i + 3))}`);
    agreed.push({ file: resolve(pairs[i + 2]), expected });
  }
  store(resolve(rest[1]), agreed);
} else if (command === "verify") {
  if (rest.length !== 3 || rest[0] !== "--sha256") usage("verify needs --sha256 <hex> <file>");
  const expected = rest[1].toLowerCase();
  if (!SHA256.test(expected)) usage(`--sha256 needs 64 hex characters, got ${JSON.stringify(rest[1])}`);
  verify(expected, resolve(rest[2]));
} else if (command === "check-offline") {
  if (rest.length !== 1) usage("check-offline needs one HTML file");
  checkOffline(resolve(rest[0]));
} else {
  usage(command ? `unknown command ${command}` : "missing command");
}
