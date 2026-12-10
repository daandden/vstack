import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const relay = resolve(import.meta.dir, "../.omp/skills/verify-vstack/scripts/open-pencil-fixture-relay.ts");
const CLIENT_TOKEN = "client-token-must-stay-private";
const SERVER_TOKEN = "server-token-must-stay-private";
type Frame = { jsonrpc: "2.0"; id?: string | number; method?: string; params?: { name?: string } };
type Reply = Record<string, unknown>;

const initialize = { jsonrpc: "2.0", id: "init", method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } };
const initialized = { jsonrpc: "2.0", method: "notifications/initialized" };

// Stands in for the server the OpenPencil app starts: client-token auth, sessions, and canned tool replies.
function appServer(replies: Record<string, Reply>, options: { expireAfterInit?: boolean } = {}) {
  const seen: { authorization: string | null; session: string | null; body: Frame | null }[] = [];
  let sessions = 0;
  let expire = options.expireAfterInit ?? false;
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/health") return Response.json({ status: "ok" });
      if (url.pathname !== "/mcp") return new Response(null, { status: 404 });
      const authorization = request.headers.get("authorization");
      const session = request.headers.get("mcp-session-id");
      const body = request.method === "POST" ? await request.json() as Frame : null;
      seen.push({ authorization, session, body });
      if (authorization !== `Bearer ${CLIENT_TOKEN}`) return new Response(null, { status: 401 });
      if (request.method !== "POST") return new Response(null, { status: 405 });
      if (body?.method === "initialize") {
        sessions += 1;
        return Response.json({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "open-pencil", version: "0.18.0" } } },
          { headers: { "mcp-session-id": `session-${sessions}` } });
      }
      if (session !== `session-${sessions}`) return Response.json({ error: "MCP session not found" }, { status: 404 });
      if (body?.id === undefined) {
        if (expire && body?.method === "notifications/initialized") { expire = false; sessions += 1; }
        return new Response(null, { status: 202 });
      }
      const { delay, ...reply } = replies[String(body.id)] as Reply & { delay?: number };
      if (delay) await Bun.sleep(delay);
      return Response.json({ jsonrpc: "2.0", id: body.id, ...reply });
    },
  });
  return { server, seen };
}

async function runRelay(fixture: string, discovery: string, frames: unknown[]) {
  const child = Bun.spawn([process.execPath, "--no-env-file", relay, fixture], {
    stdin: "pipe", stdout: "pipe", stderr: "pipe",
    env: { ...process.env, OPENPENCIL_MCP_DISCOVERY_PATH: discovery },
  });
  child.stdin.write(frames.map(frame => JSON.stringify(frame)).join("\n") + "\n");
  await child.stdin.end();
  const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  const byId = new Map<unknown, Reply>();
  for (const line of stdout.trim().split("\n").filter(Boolean)) {
    const frame = JSON.parse(line) as Reply;
    byId.set(frame.id, frame);
  }
  return { stdout, stderr, exitCode, byId };
}

async function withApp<T>(replies: Record<string, Reply>, run: (work: string, fixture: string, discovery: string, seen: ReturnType<typeof appServer>["seen"]) => Promise<T>, options = {}) {
  const work = mkdtempSync(join(tmpdir(), "open-pencil-fixture-relay-"));
  const { server, seen } = appServer(replies, options);
  try {
    const fixture = join(work, "fixture");
    mkdirSync(fixture);
    const discovery = join(work, "mcp.json");
    writeFileSync(discovery, JSON.stringify({
      pid: process.pid, socketPath: null, httpPort: server.port, authRequired: true,
      authToken: SERVER_TOKEN, clientToken: CLIENT_TOKEN, version: "0.18.0", startedAt: new Date().toISOString(),
    }));
    return await run(work, fixture, discovery, seen);
  } finally {
    server.stop(true);
    rmSync(work, { recursive: true });
  }
}

const textResult = (data: unknown, extra = {}) => ({ result: { content: [{ type: "text", text: JSON.stringify(data) }], ...extra } });
const call = (id: string | number, name: string) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: {} } });

function listFixtures(malformedStructured: boolean) {
  const replies: Record<string, Reply> = {};
  return withApp(replies, async (work, fixture, discovery, seen) => {
    const target = { id: "target", path: join(fixture, "Target.fig"), active: false };
    const decoy = { id: "decoy", path: join(fixture, "Decoy.fig"), active: true };
    const unrelated = { id: "unrelated", path: join(work, "Unrelated.fig"), active: false, pages: [{ name: "Private page" }] };
    for (const doc of [target, decoy, unrelated]) writeFileSync(doc.path, "");
    const listing = { documents: [target, unrelated, decoy] };
    replies["7"] = textResult(listing, { structuredContent: malformedStructured ? { documents: [target, { path: 42 }] } : listing });
    replies.other = { result: { content: [{ type: "text", text: "unmodified" }] } };
    const run = await runRelay(fixture, discovery, [initialize, initialized, call(7, "list_documents"), { jsonrpc: "2.0", id: "other", method: "tools/list" }]);
    return { ...run, seen, other: { jsonrpc: "2.0", id: "other", ...replies.other }, visible: { documents: [target, decoy] } };
  });
}

test("fixture relay preserves fixture IDs and active flags without exposing unrelated rows", async () => {
  const { stdout, stderr, exitCode, byId, other, visible } = await listFixtures(false);
  expect(exitCode).toBe(0);
  expect(stdout).not.toContain("Private page");
  expect(stdout).not.toContain("Unrelated.fig");
  expect(byId.get("other")).toEqual(other);
  const filtered = byId.get(7) as { result: { content: [{ text: string }]; structuredContent: unknown } };
  expect(JSON.parse(filtered.result.content[0].text)).toEqual(visible);
  expect(filtered.result.structuredContent).toEqual(visible);
  expect(stderr.trim()).toBe('{"dropped_nonfixture_documents":1}');
});

test("fixture relay refuses the whole listing when the structured response cannot be filtered", async () => {
  const { exitCode, byId, other } = await listFixtures(true);
  expect(exitCode).toBe(0);
  expect(byId.get("other")).toEqual(other);
  expect(byId.get(7)).toEqual({ jsonrpc: "2.0", id: 7, error: { code: -32603, message: "Could not isolate the fixture document listing" } });
});

test("fixture relay authenticates with the client token, keeps it private, and reopens an expired session", async () => {
  const replies = { first: { result: { tools: [] } }, second: { result: { tools: [{ name: "save_document" }] } } };
  await withApp(replies, async (_work, fixture, discovery, seen) => {
    const { stdout, stderr, exitCode, byId } = await runRelay(fixture, discovery, [
      initialize, initialized, { jsonrpc: "2.0", id: "first", method: "tools/list" },
    ]);
    expect(exitCode).toBe(0);
    expect(byId.get("first")).toEqual({ jsonrpc: "2.0", id: "first", ...replies.first });
    expect(byId.get("init")).toMatchObject({ result: { serverInfo: { name: "open-pencil" } } });
    expect(seen.filter(request => request.body).every(request => request.authorization === `Bearer ${CLIENT_TOKEN}`)).toBe(true);
    // The session expired after notifications/initialized; the relay replayed initialize under its own ID.
    expect(seen.filter(request => request.body?.method === "initialize").map(request => request.body?.id)).toEqual(["init", "open-pencil-fixture-relay:reinitialize"]);
    expect(seen.find(request => request.body?.id === "first" && request.session === "session-3")).toBeDefined();
    for (const output of [stdout, stderr]) {
      expect(output).not.toContain(CLIENT_TOKEN);
      expect(output).not.toContain(SERVER_TOKEN);
    }
  }, { expireAfterInit: true });
});

test("fixture relay names a missing discovery file and an exited app", async () => {
  const work = mkdtempSync(join(tmpdir(), "open-pencil-fixture-relay-"));
  try {
    const missing = await runRelay(work, join(work, "absent.json"), [initialize]);
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr).toContain("OpenPencil MCP discovery file not found");
    const stale = join(work, "mcp.json");
    const exited = Bun.spawnSync(["/usr/bin/true"]).pid;
    writeFileSync(stale, JSON.stringify({ pid: exited, socketPath: null, httpPort: 9, authRequired: true, clientToken: CLIENT_TOKEN }));
    const gone = await runRelay(work, stale, [initialize]);
    expect(gone.exitCode).toBe(1);
    expect(gone.stderr).toContain("OpenPencil is not running");
    expect(gone.stderr).not.toContain(CLIENT_TOKEN);
  } finally {
    rmSync(work, { recursive: true });
  }
});

test.each(["Seed-Product.fig", "Feature-Design.fig"])("retains the created document before and after saving %s", filename => {
  const replies: Record<string, Reply> = {};
  return withApp(replies, async (work, fixture, discovery) => {
    const saved = { id: "new", path: join(fixture, filename), active: false };
    const decoy = { id: "decoy", path: join(fixture, "Decoy.fig"), active: true };
    const foreign = { id: "foreign-decoy", path: join(work, filename), active: false };
    for (const doc of [saved, decoy, foreign]) writeFileSync(doc.path, "");
    const pathless = { id: "new", path: null, active: false, pages: [{ id: "page", name: "Page 1" }] };
    const foreignUntitled = { id: "unowned", path: null, active: false };
    const other = { id: "not-created", path: null, active: false };
    const list = (document: unknown) => {
      const data = { documents: [decoy, document, foreignUntitled, foreign, other] };
      return textResult(data, { structuredContent: data });
    };
    Object.assign(replies, {
      create: textResult({ created: true, target: { documentId: "new", pageId: "page", pageName: "Page 1" } }),
      other: textResult({ created: true, target: { documentId: other.id } }),
      "before-save": list(pathless),
      "after-save": list(saved),
      "outside-root": list({ ...saved, path: foreign.path }),
    });
    // The relay forwards requests concurrently, so the listings answer after the create receipt.
    for (const id of ["before-save", "after-save", "outside-root"]) replies[id].delay = 300;
    const run = await runRelay(fixture, discovery, [
      initialize, initialized, call("create", "create_document"), call("other", "get_node"),
      call("before-save", "list_documents"), call("after-save", "list_documents"), call("outside-root", "list_documents"),
    ]);
    expect(run.exitCode).toBe(0);
    expect(run.byId.get("create")).toEqual({ jsonrpc: "2.0", id: "create", ...replies.create });
    expect(run.byId.get("other")).toEqual({ jsonrpc: "2.0", id: "other", ...replies.other });
    const visible = run.byId;
    for (const [id, documents] of [["before-save", [decoy, pathless]], ["after-save", [decoy, saved]], ["outside-root", [decoy]]] as const) {
      const frame = visible.get(id) as { result: { content: [{ text: string }]; structuredContent: unknown } };
      expect(JSON.parse(frame.result.content[0].text)).toEqual({ documents });
      expect(frame.result.structuredContent).toEqual({ documents });
    }
    expect(run.stdout).not.toContain("foreign-decoy");
    expect(run.stdout).not.toContain("unowned");
  });
});
