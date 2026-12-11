import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "..", "plugin", "skills", "doop", "scripts", "design-baseline.ts");

let dir: string;
let n = 0;
beforeAll(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "vstack-design-baseline-test-")));
});
afterAll(() => {
  const unlock = (path: string) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const child = join(path, entry.name);
      if (entry.isDirectory()) unlock(child);
      else chmodSync(child, 0o600);
    }
  };
  if (existsSync(dir)) unlock(dir);
  rmSync(dir, { recursive: true, force: true });
});

const sha = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function run(...args: string[]) {
  const r = Bun.spawnSync([process.execPath, SCRIPT, ...args], { stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH ?? "" } });
  return { code: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
}

type Stored = { file: string; sha256: string; locator: string; reused: boolean };

const agreed = (...files: string[]) => files.flatMap((file) => ["--sha256", sha(readFileSync(file)), file]);

function fixture() {
  const root = join(dir, `case-${++n}`);
  const sources = join(root, "sources");
  mkdirSync(sources, { recursive: true });
  const stores = {
    standard: join(root, "home", ".local", "share", "vstack", "design-baselines"),
    private: join(root, "repo.git", "vstack", "artifacts", "checkout-redesign", "design-baseline"),
  };
  const source = (name: string, bytes: string | Uint8Array) => {
    const path = join(sources, name);
    writeFileSync(path, bytes);
    return path;
  };
  return { root, sources, stores, source };
}

const STANDARD_HTML = `<!doctype html><html><head><style>@font-face{font-family:Inter;src:url(data:font/woff2;base64,d09GMgABAAAA)}</style></head><body><img src="data:image/png;base64,iVBORw0KGgo="><a href="https://example.com/help">Help</a></body></html>`;
const PRIVATE_STATES = {
  "checkout-desktop-light-default.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
  "checkout-desktop-dark-error.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 4, 5, 6]),
};

test.each(["standard", "private"] as const)("%s store names new files by digest, writes them read-only, and reports store-relative locators", (mode) => {
  const f = fixture();
  const store = f.stores[mode];
  const files = mode === "standard"
    ? [f.source("checkout-default.html", STANDARD_HTML)]
    : Object.entries(PRIVATE_STATES).map(([name, bytes]) => f.source(name, bytes));
  const r = run("store", "--store", store, ...agreed(...files));
  expect(r.code).toBe(0);
  const stored = JSON.parse(r.stdout).files as Stored[];
  expect(stored).toHaveLength(files.length);
  for (const [i, file] of files.entries()) {
    const bytes = readFileSync(file);
    const digest = sha(bytes);
    const ext = mode === "standard" ? ".html" : ".png";
    expect(stored[i]).toEqual({ file, sha256: digest, locator: `${digest}${ext}`, reused: false });
    const object = join(store, `${digest}${ext}`);
    expect(readFileSync(object).equals(bytes)).toBe(true);
    expect(statSync(object).mode & 0o222).toBe(0);
  }
  expect(readdirSync(store).sort()).toEqual(stored.map((s) => s.locator).sort());
});

test.each(["standard", "private"] as const)("%s store reuses an existing object only when its bytes match and leaves it untouched", (mode) => {
  const f = fixture();
  const store = f.stores[mode];
  const bytes = mode === "standard" ? STANDARD_HTML : PRIVATE_STATES["checkout-desktop-light-default.png"];
  const name = mode === "standard" ? "checkout.html" : "checkout.png";
  const first = run("store", "--store", store, ...agreed(f.source(name, bytes)));
  expect(first.code).toBe(0);
  const locator = (JSON.parse(first.stdout).files as Stored[])[0].locator;
  const before = statSync(join(store, locator));

  const again = f.source(`again-${name}`, bytes);
  const second = run("store", "--store", store, ...agreed(again));
  expect(second.code).toBe(0);
  expect(JSON.parse(second.stdout).files).toEqual([{ file: again, sha256: sha(bytes), locator, reused: true }]);
  const after = statSync(join(store, locator));
  expect([after.ino, after.mtimeMs]).toEqual([before.ino, before.mtimeMs]);
  expect(readdirSync(store)).toEqual([locator]);
});

test.each(["standard", "private"] as const)("%s store refuses different bytes under an existing name and writes nothing", (mode) => {
  const f = fixture();
  const store = f.stores[mode];
  const ext = mode === "standard" ? ".html" : ".png";
  const agreedBytes = mode === "standard" ? STANDARD_HTML : PRIVATE_STATES["checkout-desktop-light-default.png"];
  const other = mode === "standard" ? "<!doctype html><p>decoy</p>" : PRIVATE_STATES["checkout-desktop-dark-error.png"];
  const digest = sha(agreedBytes);
  mkdirSync(store, { recursive: true });
  writeFileSync(join(store, `${digest}${ext}`), other);
  const fresh = mode === "standard" ? "<!doctype html><p>another state</p>" : new Uint8Array([0x89, 0x50, 0x4e, 0x47, 7, 8, 9]);

  const r = run("store", "--store", store, ...agreed(f.source(`fresh${ext}`, fresh), f.source(`agreed${ext}`, agreedBytes)));
  expect(r.code).toBe(1);
  expect(r.stderr).toContain(`${digest}${ext}`);
  expect(readFileSync(join(store, `${digest}${ext}`)).equals(Buffer.from(other))).toBe(true);
  expect(readdirSync(store)).toEqual([`${digest}${ext}`]);
});

test("store refuses a missing source file before writing any object", () => {
  const f = fixture();
  const present = f.source("present.html", STANDARD_HTML);
  const r = run("store", "--store", f.stores.standard, ...agreed(present), "--sha256", "0".repeat(64), join(f.sources, "absent.html"));
  expect(r.code).toBe(1);
  expect(r.stderr).toContain("absent.html");
  expect(existsSync(join(f.stores.standard, `${sha(STANDARD_HTML)}.html`))).toBe(false);
});

test.each(["standard", "private"] as const)("%s verify accepts the exact digest and refuses changed or missing bytes, naming both digests", (mode) => {
  const f = fixture();
  const bytes = mode === "standard" ? STANDARD_HTML : PRIVATE_STATES["checkout-desktop-light-default.png"];
  const ext = mode === "standard" ? ".html" : ".png";
  const stored = JSON.parse(run("store", "--store", f.stores[mode], ...agreed(f.source(`agreed${ext}`, bytes))).stdout).files as Stored[];
  const object = join(f.stores[mode], stored[0].locator);
  const digest = sha(bytes);

  expect(run("verify", "--sha256", digest, object).code).toBe(0);

  const changed = f.source(`changed${ext}`, typeof bytes === "string" ? `${bytes}\n` : new Uint8Array([...bytes, 0]));
  const mismatch = run("verify", "--sha256", digest, changed);
  expect(mismatch.code).toBe(1);
  expect(mismatch.stderr).toContain(digest);
  expect(mismatch.stderr).toContain(sha(readFileSync(changed)));

  const missing = join(f.stores[mode], `${"0".repeat(64)}${ext}`);
  const absent = run("verify", "--sha256", "0".repeat(64), missing);
  expect(absent.code).toBe(1);
  expect(absent.stderr).toContain(missing);
});

test("verify rejects a malformed digest as a usage error", () => {
  const f = fixture();
  expect(run("verify", "--sha256", "abc", f.source("x.html", "x")).code).toBe(2);
});

test.each([
  ["img src", `<img src="assets/hero.png">`, "assets/hero.png"],
  ["script src", `<script src='https://cdn.example.com/app.js'></script>`, "https://cdn.example.com/app.js"],
  ["srcset", `<img src="data:image/png;base64,AA==" srcset="data:image/png;base64,AA== 1x, /hero@2x.png 2x">`, "/hero@2x.png"],
  ["poster", `<video poster="poster.jpg"></video>`, "poster.jpg"],
  ["link href", `<link rel="stylesheet" href="https://fonts.example.com/inter.css">`, "https://fonts.example.com/inter.css"],
  ["CSS url()", `<div style="background-image:url('/textures/paper.png')"></div>`, "/textures/paper.png"],
  ["@font-face url()", `<style>@font-face{font-family:Inter;src:url(fonts/inter.woff2) format("woff2")}</style>`, "fonts/inter.woff2"],
  ["@import", `<style>@import "theme.css";</style>`, "theme.css"],
])("check-offline refuses a %s reference to an outside resource and names it", (_kind, body, reference) => {
  const f = fixture();
  const r = run("check-offline", f.source("frame.html", `<!doctype html><html><head></head><body>${body}</body></html>`));
  expect(r.code).toBe(1);
  expect(JSON.parse(r.stdout).references.map((ref: { value: string }) => ref.value)).toContain(reference);
});

const inSrcdoc = (html: string) => `<iframe srcdoc="${html.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}"></iframe>`;

test.each([1, 2])("check-offline refuses a relative image in iframe srcdoc at depth %i", (depth) => {
  const f = fixture();
  let html = '<img src="assets/frame.png">';
  for (let i = 0; i < depth; i++) html = inSrcdoc(html);
  const r = run("check-offline", f.source("frame.html", html));
  expect(r.code).toBe(1);
  expect(r.stderr).toContain("assets/frame.png");
});

test("check-offline accepts nested iframe srcdoc with only data: resources", () => {
  const f = fixture();
  const html = inSrcdoc(inSrcdoc('<img src="data:image/png;base64,AA==">'));
  const r = run("check-offline", f.source("frame.html", html));
  expect(r.code).toBe(0);
  expect(JSON.parse(r.stdout).references).toEqual([]);
});

test("check-offline accepts data: URIs, fragments, embedded font families, and ordinary links", () => {
  const f = fixture();
  const html = `<!doctype html><html><head>
<link rel="icon" href="data:image/png;base64,AA==">
<style>@import url(data:text/css;base64,Ym9keXt9);@font-face{font-family:"Inter Display";src:url("data:font/woff2;base64,d09GMg==")}.a{fill:url(#grad)}body{font-family:'Inter Display', sans-serif}.b{font-family:inherit}</style>
</head><body>
<img src="data:image/png;base64,AA==" srcset="data:image/png;base64,AA== 1x, data:image/png;base64,AB== 2x">
<video poster="data:image/png;base64,AA=="></video>
<svg><use href="#icon"></use></svg>
<p style="font-family: &quot;Inter Display&quot;, system-ui">Text</p><svg><text font-family="Inter Display">Label</text></svg><a href="https://example.com/docs">Docs</a><a href="/account">Account</a>
</body></html>`;
  const r = run("check-offline", f.source("frame.html", html));
  expect(r.code).toBe(0);
  expect(JSON.parse(r.stdout).references).toEqual([]);
});

test.each([
  ["a local() font source", `<style>@font-face{font-family:Inter;src:local("Inter"), url(data:font/woff2;base64,d09GMg==)}body{font-family:Inter}</style>`, "Inter"],
  ["a first font family with no embedded face", `<style>@font-face{font-family:Inter;src:url(data:font/woff2;base64,d09GMg==)}</style><p style="font-family:'Helvetica Neue', Inter">Text</p>`, "Helvetica Neue"],
  ["a generic first font family", `<style>h1{font-family:sans-serif}</style>`, "sans-serif"],
])("check-offline refuses %s as a font substitution", (_kind, body, family) => {
  const f = fixture();
  const r = run("check-offline", f.source("frame.html", `<!doctype html><html><head></head><body>${body}<h1>Title</h1></body></html>`));
  expect(r.code).toBe(1);
  expect(JSON.parse(r.stdout).references.map((ref: { value: string }) => ref.value)).toContain(family);
});

test("store refuses a file whose bytes differ from its agreed digest and writes nothing", () => {
  const f = fixture();
  const first = f.source("default.html", STANDARD_HTML);
  const changed = f.source("error.html", "<!doctype html><p>changed after agreement</p>");
  const r = run("store", "--store", f.stores.standard, ...agreed(first), "--sha256", sha("<!doctype html><p>agreed</p>"), changed);
  expect(r.code).toBe(1);
  expect(existsSync(f.stores.standard)).toBe(false);
});

test("store needs an agreed digest for every file", () => {
  const f = fixture();
  expect(run("store", "--store", f.stores.standard, f.source("x.html", STANDARD_HTML)).code).toBe(2);
  expect(existsSync(f.stores.standard)).toBe(false);
});

test("store prints store-relative locators without the store's absolute root", () => {
  const f = fixture();
  const r = run("store", "--store", f.stores.standard, ...agreed(f.source("x.html", STANDARD_HTML)));
  expect(r.code).toBe(0);
  expect(r.stdout).not.toContain(f.stores.standard);
});
