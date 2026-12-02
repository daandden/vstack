import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const relay = resolve(import.meta.dir, "../.omp/skills/verify-vstack/scripts/open-pencil-fixture-relay.ts");

function listFixtures(malformedStructured = false) {
  const work = mkdtempSync(join(tmpdir(), "open-pencil-fixture-relay-"));
  try {
    const fixture = join(work, "fixture");
    mkdirSync(fixture);
    const target = { id: "target", path: join(fixture, "Target.fig"), active: false };
    const decoy = { id: "decoy", path: join(fixture, "Decoy.fig"), active: true };
    const unrelated = { id: "unrelated", path: join(work, "Unrelated.fig"), active: false, pages: [{ name: "Private page" }] };
    for (const doc of [target, decoy, unrelated]) writeFileSync(doc.path, "");
    const listing = { documents: [target, unrelated, decoy] };
    const answer = {
      jsonrpc: "2.0", id: 7, result: {
        content: [{ type: "text", text: JSON.stringify(listing) }],
        structuredContent: malformedStructured ? { documents: [target, { path: 42 }] } : listing,
      },
    };
    const other = { jsonrpc: "2.0", id: "other", result: { content: [{ type: "text", text: "unmodified" }] } };
    const bridge = join(work, "bridge");
    writeFileSync(join(work, "answers.jsonl"), [other, answer].map(frame => JSON.stringify(frame)).join("\n") + "\n");
    writeFileSync(bridge, '#!/bin/sh\nIFS= read -r first\nIFS= read -r second\n/bin/cat "${0%/*}/answers.jsonl"\n');
    chmodSync(bridge, 0o700);
    const input = [
      { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "list_documents" } },
      { jsonrpc: "2.0", id: "other", method: "tools/list" },
    ].map(frame => JSON.stringify(frame)).join("\n") + "\n";
    const result = Bun.spawnSync([process.execPath, "--no-env-file", relay, bridge, fixture], { stdin: Buffer.from(input), stderr: "pipe" });
    return { result, other, visible: { documents: [target, decoy] } };
  } finally {
    rmSync(work, { recursive: true });
  }
}

test("fixture relay preserves fixture IDs and active flags without exposing unrelated rows", () => {
  const { result, other, visible } = listFixtures();
  const stdout = result.stdout.toString();
  expect(result.exitCode).toBe(0);
  expect(stdout).not.toContain("Private page");
  expect(stdout).not.toContain("Unrelated.fig");
  const [passThrough, filtered] = stdout.trim().split("\n").map(line => JSON.parse(line));
  expect(passThrough).toEqual(other);
  expect(JSON.parse(filtered.result.content[0].text)).toEqual(visible);
  expect(filtered.result.structuredContent).toEqual(visible);
  expect(result.stderr.toString().trim()).toBe('{"dropped_nonfixture_documents":1}');
});

test("fixture relay refuses the whole listing when the structured response cannot be filtered", () => {
  const { result, other } = listFixtures(true);
  expect(result.exitCode).toBe(0);
  const [passThrough, refused] = result.stdout.toString().trim().split("\n").map(line => JSON.parse(line));
  expect(passThrough).toEqual(other);
  expect(refused).toEqual({ jsonrpc: "2.0", id: 7, error: { code: -32603, message: "Could not isolate the fixture document listing" } });
});

test.each(["Seed-Product.fig", "Feature-Design.fig"])("retains the created document before and after saving %s", filename => {
  const work = mkdtempSync(join(tmpdir(), "open-pencil-seed-relay-"));
  try {
    const fixture = join(work, "fixture");
    mkdirSync(fixture);
    const saved = { id: "new", path: join(fixture, filename), active: false };
    const decoy = { id: "decoy", path: join(fixture, "Decoy.fig"), active: true };
    const foreign = { id: "foreign-decoy", path: join(work, filename), active: false };
    for (const doc of [saved, decoy, foreign]) writeFileSync(doc.path, "");
    const pathless = { id: "new", path: null, active: false, pages: [{ id: "page", name: "Page 1" }] };
    const foreignUntitled = { id: "unowned", path: null, active: false };
    const other = { id: "not-created", path: null, active: false };
    const receipt = { created: true, target: { documentId: "new", pageId: "page", pageName: "Page 1" } };
    const envelope = (id: string, data: unknown, extra = {}) => ({
      jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(data) }], ...extra },
    });
    const list = (id: string, document: unknown) => {
      const data = { documents: [decoy, document, foreignUntitled, foreign, other] };
      return envelope(id, data, { structuredContent: data });
    };
    const replies = [
      envelope("create", receipt),
      envelope("other", { created: true, target: { documentId: other.id } }),
      list("before-save", pathless),
      list("after-save", saved),
      list("outside-root", { ...saved, path: foreign.path }),
    ];
    const calls = ["create_document", "get_node", "list_documents", "list_documents", "list_documents"];
    const lines = (values: unknown[]) => values.map(value => JSON.stringify(value)).join("\n") + "\n";
    const bridge = join(work, "bridge");
    writeFileSync(join(work, "answers.jsonl"), lines(replies));
    writeFileSync(bridge, '#!/bin/sh\nwhile IFS= read -r request; do :; done\n/bin/cat "${0%/*}/answers.jsonl"\n');
    chmodSync(bridge, 0o700);
    const input = lines(calls.map((name, index) => ({
      jsonrpc: "2.0", id: replies[index].id, method: "tools/call", params: { name, arguments: {} },
    })));
    const result = Bun.spawnSync([process.execPath, "--no-env-file", relay, bridge, fixture],
      { stdin: Buffer.from(input), stderr: "pipe" });
    expect(result.exitCode).toBe(0);
    const visible = result.stdout.toString().trim().split("\n").map(line => JSON.parse(line));
    expect(visible.slice(0, 2)).toEqual(replies.slice(0, 2));
    for (const [index, documents] of [[2, [decoy, pathless]], [3, [decoy, saved]], [4, [decoy]]] as const) {
      expect(JSON.parse(visible[index].result.content[0].text)).toEqual({ documents });
      expect(visible[index].result.structuredContent).toEqual({ documents });
    }
    expect(result.stdout.toString()).not.toContain("foreign-decoy");
    expect(result.stdout.toString()).not.toContain("unowned");
  } finally {
    rmSync(work, { recursive: true });
  }
});
