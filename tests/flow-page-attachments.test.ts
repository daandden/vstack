import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { storedFolder } from "./support/flow-store.ts";
import { flowContent } from "./support/flow-client.ts";
import { attachment, change, CODE, contribution, flowPageFixture, PNG, question, round } from "./support/flow-page-fixture.ts";

const fixture = flowPageFixture();
const { run, openFlow, submit, show, observed, put, bytesOf } = fixture;

const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

const doc = (ref: string, extra: object = {}) => ({
  kind: "result",
  ref,
  shape: "document",
  title: "How checkout limits work",
  sections: [
    { heading: "Today", blocks: [{ prose: "Limits apply per cart [@adr].\n\n- one\n- two" }, { code: CODE, language: "ts", source: "src/cart.ts:10" }] },
    { heading: "Proof", blocks: [{ figure: "shot" }, { list: ["Measured once [@web].", "Checked by hand."], ordered: true }] },
  ],
  citations: [{ ref: "adr", source: "docs/adr/0040.md" }, { ref: "web", source: "[Spec](https://example.com/spec)" }],
  limitations: ["Measured on one machine."],
  sources: ["GLOSSARY.md"],
  ...extra,
});

test("a Document Result keeps ordered sections, citations, figures, limitations, and sources", () => {
  openFlow("s-1");
  put("shot.png", PNG);
  const r = submit("s-1", attachment("shot", "image", { path: "shot.png" }), doc("doc"));
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  const { refs, flow } = r.json;
  const res = show(flow).stages[0].results.find((x: any) => x.id === refs.doc);
  expect(res.shape).toBe("document");
  const d = res.document;
  expect(d.sections.length).toBe(2);
  expect(new Set(d.sections).size).toBe(2);
  expect(d.figures).toEqual([refs.shot]);
  expect(d.limitations).toBe(1);
  expect(d.limitations_anchor).toBeString();
  expect(d.citations.map((c: any) => c.cited_in)).toEqual([[d.sections[0]], [d.sections[1]]]);
  expect(bytesOf(flow, refs.shot)).toEqual(PNG);
  const sources = show(flow).sources;
  for (const src of res.document.sources) expect(sources.find((x: any) => x.id === src).cited_by).toContain(refs.doc);
});

test("a Document Mermaid parse error refuses the whole contribution without a partial write", () => {
  openFlow("s-1");
  const before = observed();
  const invalid = "flowchart LR\n  a[Unclosed";
  const r = submit("s-1",
    { kind: "topic", ref: "pending", title: "Not committed", summary: "Part of the refused contribution.", body: "Nothing is stored.", sources: ["fixture"] },
    doc("doc", { sections: [{ heading: "Broken diagram", blocks: [{ code: invalid, language: "mermaid" }] }], citations: undefined }));
  expect(r.code).toBe(1);
  expect(r.json).toMatchObject({ ok: false, diagnostics: expect.arrayContaining([expect.objectContaining({
    path: "$.items[1].sections[0].blocks[0]",
    message: expect.stringContaining("Expecting 'SQE', 'UNICODE_TEXT', 'TEXT', 'TAGSTART', got '$end'"),
  })]) });
  expect(observed()).toEqual(before);
});

test("Document Mermaid blocks accept authored paints and unchecked roles while other languages stay plain", () => {
  openFlow("s-1");
  const code = [
    "flowchart LR",
    "  a[Start]:::unknown --> b[End]:::ok",
    "  classDef ok fill:#a6e3a1,stroke:#cba6f7,color:#cdd6f4",
    "  style a fill:#123456",
    "  linkStyle 0 stroke:#eba0ac",
  ].join("\n");
  const r = submit("s-1", doc("doc", { sections: [{ heading: "Styled diagram", blocks: [
    { code, language: "mermaid" },
    { code: "flowchart LR\n  a[Unclosed", language: "text" },
  ] }], citations: undefined }));
  expect(r.code).toBe(0);
  expect(r.stderr).toBe("");
  const content = flowContent(fixture.home, fixture.cwd, r.json.flow);
  expect(content.stages[0].results[0].doc!.sections[0].blocks).toEqual([
    { code, language: "mermaid" },
    { code: "flowchart LR\n  a[Unclosed", language: "text" },
  ]);
});

const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom"), Buffer.alloc(12)]);

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><style>rect{fill:#a6e3a1}</style><rect width="40" height="20"/></svg>`;

test("every attachment type keeps its caption, origin, captured revision, and availability, and survives moving the Flow", () => {
  openFlow("s-1");
  const files: Record<string, [string, string, Uint8Array | string]> = {
    shot: ["image", "media/shot.png", PNG],
    clip: ["video", "media/clip.mp4", MP4],
    fig: ["svg", "media/fig.svg", SVG],
    table: ["file", "out/report.csv", "a,b\n1,2\n"],
    spans: ["trace", "out/trace.json", '{"spans":[]}\n'],
    log: ["evidence", "out/run.log", "token <REDACTED> accepted\n"],
  };
  for (const [, rel, bytes] of Object.values(files)) put(rel, bytes);
  const items = [
    ...Object.entries(files).map(([ref, [type, path]]) => attachment(ref, type, { path })),
    attachment("app", "artifact", { launch: "Run `bun run dev`, then open the URL.", revision: "abc1234", url: "http://127.0.0.1:3000/" }),
    attachment("gone", "video", { unavailable: "No screen recorder in a headless run." }),
  ];
  const refsOf = [...Object.keys(files), "app", "gone"];
  const r = submit("s-1", ...items, { kind: "result", ref: "proof", shape: "table", title: "Proof", columns: ["Check"], rows: [{ cells: ["ok"] }], attachments: refsOf });
  expect(r.stderr).toBe("");
  const { refs, flow } = r.json;

  const check = () => {
    const snap = show(flow);
    const byId = new Map(snap.attachments.map((a: any) => [a.id, a]));
    const content = new Map(flowContent(fixture.home, fixture.cwd, flow).attachments.map(a => [a.id, a]));
    expect(snap.stages[0].results[0].attachments).toEqual(refsOf.map((x) => refs[x]));
    for (const [ref, [type, , bytes]] of Object.entries(files)) {
      const a: any = byId.get(refs[ref]);
      const s = content.get(refs[ref])!;
      expect([a.type, a.availability, a.revision, s.caption, s.origin]).toEqual([type, "captured", sha(bytes), `Caption of ${ref}`, `Origin of ${ref}`]);
      expect(bytesOf(flow, refs[ref])).toEqual(Buffer.from(bytes));
    }
    const app: any = byId.get(refs.app);
    expect([app.availability, app.revision, app.file]).toEqual(["external", "abc1234", undefined]);
    const gone: any = byId.get(refs.gone);
    expect([gone.availability, gone.file]).toEqual(["unavailable", undefined]);
    return { snap, folder: storedFolder(fixture.home, flow) };
  };
  const before = check();
  const moved = join(dirname(fixture.home), "moved-home");
  renameSync(fixture.home, moved);
  fixture.home = moved;
  const after = check();
  expect(after.folder).not.toBe(before.folder);
  expect(after.snap.attachments).toEqual(before.snap.attachments);
});

test("a Mermaid attachment captures its optional narrow drawing or refuses both drawings together", () => {
  const { flow } = openFlow();
  const wide = "flowchart LR\n  a[Read] --> b[Reply]";
  const narrow = "flowchart TD\n  a[Read] --> b[Reply]";
  put("wide.mmd", wide);
  put("pane.mmd", narrow);
  put("broken.mmd", "flowchart LR\n  a[Unclosed");
  const send = (fields: object) => contribution(attachment("shot", "mermaid", fields), doc("guide"));
  const before = observed();
  for (const fields of [{ path: "wide.mmd", narrow_path: "broken.mmd" }, { unavailable: "Not captured", narrow_path: "pane.mmd" }]) {
    for (const command of ["validate", "submit"]) {
      const refused = run([command], { session: "s-1", stdin: send(fields) });
      expect(refused.code).toBe(1);
      expect(refused.stderr).toMatch(/broken.mmd|narrow_path/);
      expect(observed()).toEqual(before);
    }
  }
  const stdin = contribution(attachment("shot", "mermaid", { path: "wide.mmd", narrow_path: "pane.mmd" }),
    attachment("bare", "mermaid", { path: "wide.mmd" }), doc("guide", { attachments: ["bare"] }));
  expect(run(["validate"], { session: "s-1", stdin }).code).toBe(0);
  expect(observed()).toEqual(before);
  const submitted = run(["submit"], { session: "s-1", stdin });
  expect(submitted.code).toBe(0);
  const [pair, bare] = show(flow).attachments;
  expect(pair).toMatchObject({ revision: sha(wide), narrow: { revision: sha(narrow), file: `assets/${sha(narrow)}/pane.mmd` } });
  expect(bare.revision).toBe(sha(wide));
  expect(bare.narrow).toBeUndefined();
});

test.each([
  ["81 characters", "Đ".repeat(81)],
  ["a line break", "Ba seam kiểm thử\nđề xuất"],
])("a caption with %s is refused for every attachment type, and nothing commits", (_name, caption) => {
  const opened = openFlow("s-1");
  put("media/seams.mmd", "flowchart TD\n  A --> B\n");
  for (const item of [
    attachment("fig", "mermaid", { path: "media/seams.mmd", caption }),
    attachment("gone", "image", { unavailable: "No screenshot.", caption }),
    attachment("app", "artifact", { launch: "Run it.", revision: "abc1234", caption }),
  ]) {
    const r = submit("s-1", item, { kind: "result", shape: "table", title: "Proof", columns: ["Check"], rows: [{ cells: ["ok"] }], attachments: [item.ref] });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("caption");
    expect(r.stderr).toContain("80");
  }
  expect(show(opened.flow).revision).toBe(opened.revision);
});

test("an 80-character caption is accepted, and the description keeps the author's text", () => {
  const opened = openFlow("s-1");
  put("media/seams.mmd", "flowchart TD\n  A --> B\n");
  const caption = "Ba seam kiểm thử đề xuất ".padEnd(80, "ệ");
  const description = "Mỗi seam là một chỗ test chạm vào hệ thống thật:\n\n- RPC của `typst-gate`\n- [Playwright](https://playwright.dev/) trên `wrangler dev`";
  const r = submit("s-1",
    attachment("fig", "mermaid", { path: "media/seams.mmd", caption, description }),
    attachment("bare", "mermaid", { path: "media/seams.mmd" }),
    { kind: "result", shape: "table", title: "Proof", columns: ["Check"], rows: [{ cells: ["ok"] }], attachments: ["fig", "bare"] });
  expect(r.stderr).toBe("");
  const byId = new Map(flowContent(fixture.home, fixture.cwd, opened.flow).attachments.map(a => [a.id, a]));
  const fig: any = byId.get(r.json.refs.fig);
  expect([fig.caption, fig.description]).toEqual([caption, description]);
  expect((byId.get(r.json.refs.bare) as any).description).toBeUndefined();
});

test("a description with a link that leaves the page is refused", () => {
  const opened = openFlow("s-1");
  const r = submit("s-1",
    attachment("gone", "image", { unavailable: "No screenshot.", description: "See [the file](file:///etc/passwd)." }),
    { kind: "result", shape: "table", title: "Proof", columns: ["Check"], rows: [{ cells: ["ok"] }], attachments: ["gone"] });
  expect(r.code).toBe(1);
  expect(show(opened.flow).revision).toBe(opened.revision);
});

test.each([
  ["plain", ""],
  ["declaration", '<?xml version="1.0" encoding="UTF-8"?>\r\n'],
  ["comments", "<!-- Figure provenance: measured checkout, not a simulation. -->\n<!-- Rendered by fixture. -->\n"],
  ["declaration and comments", '\uFEFF<?xml version="1.0" encoding="UTF-8"?>\r\n<!-- Figure provenance: café, measured checkout. -->\r\n'],
])("a safe SVG with %s retains its original captured bytes and hash", (_, prolog) => {
  openFlow("s-1");
  const source = Buffer.from(`${prolog}${SVG}\r\n`);
  put("media/provenance.svg", source);
  const r = submit("s-1", attachment("figure", "svg", { path: "media/provenance.svg" }), {
    kind: "result", shape: "table", title: "Captured figure", columns: ["Check"],
    rows: [{ cells: ["Original source"] }], attachments: ["figure"],
  });
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  const snap = show(r.json.flow);
  const captured = snap.attachments.find((a: any) => a.id === r.json.refs.figure);
  expect(captured.revision).toBe(sha(source));
  expect(captured.availability).toBe("captured");
  expect(snap.stages[0].results[0].attachments).toEqual([captured.id]);
  expect(bytesOf(r.json.flow, captured.id)).toEqual(source);
});

test("a captured SVG retains local paint and shape references without external resources", () => {
  openFlow("s-1");
  const source = `<?xml version="1.0"?>\n<!-- Local definitions only. -->\n<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="paint"><stop offset="0" stop-color="#a6e3a1"/></linearGradient><rect id="shape" width="40" height="20"/></defs><style><![CDATA[use{fill:url("#paint")}]]></style><use href="#shape" fill="url(#paint)"/></svg>`;
  put("media/local.svg", source);
  const r = submit("s-1", attachment("local", "svg", { path: "media/local.svg" }), {
    kind: "result", shape: "table", title: "Local references", columns: ["Check"],
    rows: [{ cells: ["Local paint"] }], attachments: ["local"],
  });
  expect(r.code).toBe(0);
  expect(r.stderr).toBe("");
  expect(bytesOf(r.json.flow, r.json.refs.local)).toEqual(Buffer.from(source));
});

test.each([
  ["script inside the root", `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`, /script/i],
  ["script after the root", `${SVG}<script>alert(1)</script>`, /script/i],
  ["root event handler", `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>`, /onload/i],
  ["entity-encoded script URL", `<svg xmlns="http://www.w3.org/2000/svg"><a href="java&#x73;cript:alert(1)">Go</a></svg>`, /javascript/i],
  ["data URL", `<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/svg+xml,active"/></svg>`, /data/i],
  ["embedded HTML", `<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>HTML</div></foreignObject></svg>`, /foreignobject/i],
  ["external image", `<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.com/image.png"/></svg>`, /external|reference/i],
  ["external use", `<svg xmlns="http://www.w3.org/2000/svg"><use xlink:href="&#x2f;&#x2f;example.com/figure.svg#shape"/></svg>`, /external|reference/i],
  ["relative external reference", `<svg xmlns="http://www.w3.org/2000/svg"><use href="other.svg#shape"/></svg>`, /external|reference/i],
  ["external base", `<svg xmlns="http://www.w3.org/2000/svg" xml:base="https://example.com/"><use href="#shape"/></svg>`, /external|reference/i],
  ["CSS import", `<svg xmlns="http://www.w3.org/2000/svg"><style>@import "https://example.com/style.css";</style></svg>`, /style|import/i],
  ["CSS external URL", `<svg xmlns="http://www.w3.org/2000/svg"><style>rect{fill:url(https://example.com/paint.svg#paint)}</style></svg>`, /style|external|reference/i],
  ["CSS escaped external URL", String.raw`<svg xmlns="http://www.w3.org/2000/svg"><style>rect{fill:\75rl(//example.com/paint.svg#paint)}</style></svg>`, /style|external|reference/i],
  ["entity-encoded external paint", `<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u&#x72;l(https://example.com/paint.svg#paint)"/></svg>`, /style|external|reference/i],
  ["inline external style", `<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url('other.svg#paint')"/></svg>`, /style|external|reference/i],
  ["external presentation attribute", `<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(//example.com/paint.svg#paint)"/></svg>`, /style|external|reference/i],
  ["CSS expression", `<svg xmlns="http://www.w3.org/2000/svg"><style>rect{width:expression(alert(1))}</style></svg>`, /style|script/i],
  ["stylesheet instruction after the root", `${SVG}<?xml-stylesheet href="https://example.com/style.css"?>`, /instruction|declaration|style/i],
  ["external entity declaration", `<!DOCTYPE svg SYSTEM "https://example.com/svg.dtd">${SVG}`, /document|declaration|doctype/i],
  ["HTML document", "<html><body>Not an SVG</body></html>", /document/i],
])("an SVG prolog does not admit %s or commit its surrounding contribution", (_, body, category) => {
  const opened = openFlow("s-1");
  put("media/unsafe.svg", `<?xml version="1.0" encoding="UTF-8"?>\n<!-- Provenance: security fixture. -->\n${body}`);
  const before = observed();
  const beforeState = show(opened.flow);
  const r = submit("s-1",
    { kind: "result", shape: "table", title: "Must not be saved", columns: ["Check"], rows: [{ cells: ["Pending capture"] }] },
    round(question("pending")),
    attachment("unsafe", "svg", { path: "media/unsafe.svg" }),
    { kind: "result", shape: "table", title: "Unsafe capture", columns: ["Check"], rows: [{ cells: ["Pending capture"] }], attachments: ["unsafe"] },
  );
  expect(r.code).toBe(1);
  expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
  expect(r.stderr).toMatch(category);
  expect(observed()).toEqual(before);
  expect(show(opened.flow)).toEqual(beforeState);
});

const GIF = Buffer.from("R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==", "base64");

test("a Result keeps what it captured when its sources change, until a new revision is published from the same canonical file", () => {
  openFlow("s-1");
  put("docs/research.md", "first findings\n");
  put("shot.png", PNG);
  const first = submit("s-1", attachment("shot", "image", { path: "shot.png" }), doc("doc", { canonical: { file: "docs/research.md" } }));
  expect(first.stderr).toBe("");
  const { refs, flow } = first.json;
  const captured = show(flow).stages[0].results[0];
  expect(captured.canonical).toEqual({ file: "docs/research.md", root: "project", sha256: sha("first findings\n") });

  put("docs/research.md", "second findings\n");
  put("shot.png", GIF);
  const unchanged = show(flow);
  expect(unchanged.stages[0].results[0]).toEqual(captured);
  expect(bytesOf(flow, refs.shot)).toEqual(PNG);

  const sections = doc("doc").sections.map((sec: any, i: number) => (i === 1 ? { ...sec, blocks: [{ figure: "shot-2" }, ...sec.blocks.slice(1)] } : sec));
  const second = submit("s-1", attachment("shot-2", "image", { path: "shot.png" }), { ...doc("doc"), sections, revises: refs.doc, change: change() });
  expect(second.stderr).toBe("");
  expect(second.json.refs.doc).toBe(refs.doc);
  const snap = show(flow);
  const res = snap.stages[0].results[0];
  expect(snap.stages[0].results.length).toBe(1);
  expect(res.revision).toBe(2);
  expect(res.canonical).toEqual({ file: "docs/research.md", root: "project", sha256: sha("second findings\n") });
  expect(res.revisions.map((x: any) => [x.revision, x.canonical.sha256, x.attachments])).toEqual([
    [1, sha("first findings\n"), [refs.shot]],
    [2, sha("second findings\n"), [second.json.refs["shot-2"]]],
  ]);
  expect(res.history.map((x: any) => [x.anchor, x.attachments])).toEqual([[`${refs.doc}-r1`, [refs.shot]]]);
  expect(bytesOf(flow, second.json.refs["shot-2"])).toEqual(GIF);
  expect(bytesOf(flow, refs.shot)).toEqual(PNG);
});

const shown = (...items: object[]) => [...items, { kind: "result", shape: "table", title: "Proof", columns: ["Check"], rows: [{ cells: ["ok"] }], attachments: items.map((i: any) => i.ref) }];

const prose = (p: string, extra: object = {}) => ({ ...doc("doc", { sections: [{ heading: "Only", blocks: [{ prose: p }] }], ...extra }) });

const unsafeSvg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`;

test.each([
  ["a path that climbs out of the project", () => shown(attachment("a", "image", { path: "../outside.png" })), "outside"],
  ["an absolute path outside the project and Scratch", () => shown(attachment("a", "image", { path: join(dirname(fixture.cwd), "outside.png") })), "outside"],
  ["a symlink that leads out of the project", () => shown(attachment("a", "image", { path: "link.png" })), "symlink"],
  ["a directory", () => shown(attachment("a", "file", { path: "media" })), "regular file"],
  ["a missing file", () => shown(attachment("a", "file", { path: "nope.txt" })), "nope.txt"],
  ["HTML posing as an image", () => shown(attachment("a", "image", { path: "media/page.png" })), "media/page.png"],
  ["an SVG with a script", () => shown(attachment("a", "svg", { path: "media/script.svg" })), "<script>"],
  ["an SVG with an event handler", () => shown(attachment("a", "svg", { path: "media/onload.svg" })), "onload"],
  ["an SVG with an entity-encoded javascript: link", () => shown(attachment("a", "svg", { path: "media/href.svg" })), "javascript"],
  ["an SVG that embeds HTML", () => shown(attachment("a", "svg", { path: "media/foreign.svg" })), "foreignobject"],
  ["a javascript: link in Document prose", () => [prose("See [this](javascript:alert(1)).")], "javascript:"],
  ["a data: link in a citation", () => [prose("Fact [@x].", { citations: [{ ref: "x", source: "[x](data:text/html,hi)" }] })], "citation 1"],
  ["a file: URL on a runnable artifact", () => shown(attachment("a", "artifact", { launch: "Open it.", revision: "1", url: "file:///etc/passwd" })), "url"],
  ["a citation marker with no citation", () => [prose("Fact [@missing].")], "@missing"],
  ["a figure that names no attachment", () => [doc("doc", { sections: [{ heading: "Only", blocks: [{ figure: "attachment-9" }] }] })], "attachment-9"],
  ["an attachment no Result shows", () => [attachment("a", "file", { unavailable: "none" })], "attached to no Result"],
  ["an attachment with both a path and a reason", () => shown(attachment("a", "file", { path: "media/page.png", unavailable: "none" })), "unavailable"],
  ["an unknown attachment type", () => shown(attachment("a", "hologram", { unavailable: "none" })), "hologram"],
  ["a revision of a Result that does not exist", () => [prose("Fact.", { revises: "result-9", change: change() })], "result-9"],
])("%s is refused precisely with no partial write", (_, items, names) => {
  openFlow("s-1");
  writeFileSync(join(dirname(fixture.cwd), "outside.png"), PNG);
  Bun.spawnSync(["ln", "-s", "../outside.png", join(fixture.cwd, "link.png")]);
  put("media/page.png", "<!doctype html><script>alert(1)</script>");
  put("media/script.svg", unsafeSvg("<script>alert(1)</script>"));
  put("media/onload.svg", unsafeSvg(`<rect onload="alert(1)"/>`));
  put("media/href.svg", unsafeSvg(`<a href="java&#x73;cript:alert(1)"><rect/></a>`));
  put("media/foreign.svg", unsafeSvg(`<foreignObject><div>x</div></foreignObject>`));
  const before = observed();
  const r = run(["submit"], { session: "s-1", stdin: contribution(...items()) });
  expect(r.stderr).toContain(names);
  expect(r.code).toBe(1);
  expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, diagnostics: expect.any(Array) });
  expect(observed()).toEqual(before);
});

test("a symlink that stays inside the project is captured as the file it points to", () => {
  openFlow("s-1");
  put("media/shot.png", PNG);
  Bun.spawnSync(["ln", "-s", "media/shot.png", join(fixture.cwd, "inside.png")]);
  const r = submit("s-1", ...shown(attachment("a", "image", { path: "inside.png" })));
  expect(r.stderr).toBe("");
  expect(show(r.json.flow).attachments[0].revision).toBe(sha(PNG));
});

test("a Result captured from a tracker or commit revision must name its new revision when it is published again", () => {
  openFlow("s-1");
  const first = submit("s-1", prose("Fact.", { canonical: { tracker: "daandden/vstack#267", revision: "2026-10-28T08:00:00Z" } })).json;
  const before = observed();
  const r = submit("s-1", prose("Fact, revised.", { revises: first.refs.doc, change: change() }));
  expect(r.code).toBe(1);
  expect(r.stderr).toContain("daandden/vstack#267");
  expect(observed()).toEqual(before);
  const ok = submit("s-1", prose("Fact, revised.", { revises: first.refs.doc, change: change(), canonical: { tracker: "daandden/vstack#267", revision: "2026-10-29T08:00:00Z" } }));
  expect(ok.stderr).toBe("");
  expect(show(first.flow).stages[0].results[0].revisions.map((x: any) => x.canonical.revision)).toEqual(["2026-10-28T08:00:00Z", "2026-10-29T08:00:00Z"]);
});
