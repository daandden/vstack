import { createInterface } from 'node:readline';
import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';

type JsonObject = Record<string, unknown>;
type RpcId = string | number;

function fatal(message: string): never {
  process.stderr.write(`open-pencil-fixture-relay: ${message}\n`);
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length !== 1) fatal('usage: open-pencil-fixture-relay.ts <fixture-directory>');
const root = realpathSync(args[0]);
const pendingCalls = new Map<RpcId, string | undefined>();
const createdDocuments = new Set<string>();
const fixtureFiles = new Set(['Target.fig', 'Decoy.fig', 'Seed-Product.fig', 'Seed-Feature.fig', 'Feature-Design.fig']);

function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Unexpected MCP object');
  return value as JsonObject;
}

function parseObject(text: string): JsonObject {
  const value: unknown = JSON.parse(text);
  return object(value);
}

function isRpcId(value: unknown): value is RpcId {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

function discoveryPath() {
  const override = process.env.OPENPENCIL_MCP_DISCOVERY_PATH?.trim();
  if (override) return override;
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'OpenPencil', 'mcp.json');
  const runtime = process.env.XDG_RUNTIME_DIR?.trim();
  return runtime ? join(runtime, 'openpencil', 'mcp.json') : join(homedir(), '.openpencil', 'mcp.json');
}

function processAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

// The app-started server asks the person in OpenPencil's own window before a file tool reads or
// writes a path, but only for MCP sessions opened with the client token it publishes here.
function readDiscovery() {
  const path = discoveryPath();
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    fatal(`OpenPencil MCP discovery file not found at ${path}. Start the OpenPencil desktop app (0.18 or later) with its MCP server enabled.`);
  }
  let info: JsonObject;
  try {
    info = parseObject(raw);
  } catch {
    fatal(`OpenPencil MCP discovery file at ${path} is not valid JSON.`);
  }
  const { pid, socketPath, httpPort, authRequired, clientToken } = info;
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid < 1) fatal(`OpenPencil MCP discovery file at ${path} has no server process ID.`);
  if (!processAlive(pid)) fatal(`OpenPencil is not running: the discovery file at ${path} names server process ${pid}, which has exited. Start the OpenPencil desktop app.`);
  let token: string | null = null;
  if (authRequired !== false) {
    if (typeof clientToken !== 'string' || !clientToken) {
      fatal(`OpenPencil MCP discovery file at ${path} has no client token; the app's server must be version 0.18 or later.`);
    }
    token = clientToken;
  }
  if (typeof socketPath === 'string' && socketPath) {
    return { token, url: 'http://localhost', unix: socketPath, label: `socket ${socketPath}` };
  }
  if (typeof httpPort === 'number' && Number.isInteger(httpPort) && httpPort > 0 && httpPort <= 65535) {
    return { token, url: `http://127.0.0.1:${httpPort}`, unix: undefined, label: `http://127.0.0.1:${httpPort}` };
  }
  fatal(`OpenPencil MCP discovery file at ${path} names neither a socket nor a TCP port.`);
}

const server = readDiscovery();
let sessionId: string | undefined;
let protocolVersion: string | undefined;
let initializeLine: string | undefined;
let reinitializing: Promise<boolean> | undefined;
let notificationStream: AbortController | undefined;

function send(path: string, init: RequestInit & { unix?: string }) {
  // A file question waits for the person in OpenPencil's window, so requests carry no deadline.
  return fetch(server.url + path, { ...init, unix: server.unix, timeout: false } as RequestInit);
}

function mcpHeaders(accept: string) {
  const headers: Record<string, string> = { accept };
  if (server.token !== null) headers.authorization = `Bearer ${server.token}`;
  if (sessionId) headers['mcp-session-id'] = sessionId;
  if (protocolVersion) headers['mcp-protocol-version'] = protocolVersion;
  return headers;
}

async function checkHealth() {
  let health: JsonObject;
  try {
    const response = await send('/health', { method: 'GET' });
    health = object(await response.json());
  } catch (error) {
    fatal(`OpenPencil's MCP server is not answering on ${server.label} (${(error as Error).message}). Start the OpenPencil desktop app.`);
  }
  if (health.status === 'no_app') fatal(`OpenPencil's MCP server on ${server.label} has no editor attached. Open the OpenPencil desktop app window.`);
  if (health.status !== 'ok') fatal(`OpenPencil's MCP server on ${server.label} reported an unexpected health status.`);
}

async function* serverEvents(body: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let pending = '';
  let data: string[] = [];
  for await (const bytes of body) {
    pending += decoder.decode(bytes, { stream: true });
    let split: number;
    while ((split = pending.indexOf('\n')) >= 0) {
      const line = pending.slice(0, split).replace(/\r$/, '');
      pending = pending.slice(split + 1);
      if (line === '') {
        if (data.length) yield data.join('\n');
        data = [];
      } else if (line.startsWith('data:')) {
        data.push(line.slice(5).replace(/^ /, ''));
      }
    }
  }
}

async function* messages(response: Response) {
  if (response.headers.get('content-type')?.startsWith('text/event-stream')) {
    if (!response.body) return;
    for await (const data of serverEvents(response.body)) yield parseObject(data);
    return;
  }
  const value: unknown = await response.json();
  for (const message of Array.isArray(value) ? value : [value]) yield object(message);
}

function emit(message: unknown) {
  process.stdout.write(JSON.stringify(message) + '\n');
}

function rpcError(id: RpcId, message: string) {
  emit({ jsonrpc: '2.0', id, error: { code: -32603, message } });
}

function localDocument(path: string) {
  try {
    return fixtureFiles.has(relative(root, realpathSync(path)));
  } catch { return false; }
}

function filter(value: unknown) {
  const input = object(value).documents;
  if (!Array.isArray(input)) throw new Error('Unexpected list_documents response');
  const documents: JsonObject[] = [];
  for (const row of input as unknown[]) {
    const doc = object(row);
    const path = doc.path;
    if (path == null) {
      if (typeof doc.id === 'string' && createdDocuments.has(doc.id)) documents.push(doc);
      continue;
    }
    if (typeof path !== 'string') throw new Error('Unexpected list_documents path');
    if (localDocument(path)) documents.push(doc);
  }
  return { documents, dropped: input.length - documents.length };
}

type ListResult = {
  content: [{ type: 'text'; text: string }];
  structuredContent?: { documents: JsonObject[] };
};

function resultText(value: unknown) {
  const result = object(value);
  if (result.isError === true || !Array.isArray(result.content) || result.content.length !== 1) {
    throw new Error('Unexpected tool result content');
  }
  const content = object(result.content[0]);
  if (content.type !== 'text' || typeof content.text !== 'string') throw new Error('Unexpected tool result text');
  return { result, data: parseObject(content.text) };
}

function retainCreatedDocument(value: unknown) {
  const { data } = resultText(value);
  const id = data.created === true ? object(data.target).documentId : undefined;
  if (typeof id !== 'string' || !id) throw new Error('Missing created document ID');
  createdDocuments.add(id);
}

function filterResult(value: unknown) {
  const { result, data } = resultText(value);
  const { documents, dropped } = filter(data);
  const safe: ListResult = { content: [{ type: 'text', text: JSON.stringify({ documents }) }] };
  if (result.structuredContent !== undefined) {
    safe.structuredContent = { documents: filter(result.structuredContent).documents };
  }
  return { safe, dropped };
}

function deliver(message: JsonObject) {
  if (typeof message.method === 'string') {
    emit(message);
    return;
  }
  if (!isRpcId(message.id) || !pendingCalls.has(message.id)) fatal('Unmatched MCP response');
  const name = pendingCalls.get(message.id);
  pendingCalls.delete(message.id);
  if (name !== 'list_documents') {
    if (name === 'create_document' && message.error === undefined) {
      try {
        if (object(message.result).isError !== true) retainCreatedDocument(message.result);
      } catch {
        rpcError(message.id, 'Could not retain the created fixture document ID');
        return;
      }
    }
    emit(message);
    return;
  }
  try {
    const { safe, dropped } = filterResult(message.result);
    process.stderr.write(JSON.stringify({ dropped_nonfixture_documents: dropped }) + '\n');
    emit({ jsonrpc: '2.0', id: message.id, result: safe });
  } catch {
    rpcError(message.id, 'Could not isolate the fixture document listing');
  }
}

async function listen() {
  notificationStream?.abort();
  const controller = new AbortController();
  notificationStream = controller;
  try {
    const response = await send('/mcp', { method: 'GET', headers: mcpHeaders('text/event-stream'), signal: controller.signal });
    if (!response.ok || !response.body) return;
    for await (const data of serverEvents(response.body)) emit(parseObject(data));
  } catch {
    // The server may offer no notification stream, or the session ended.
  }
}

function startSession(response: Response, result: unknown) {
  const id = response.headers.get('mcp-session-id');
  if (id) sessionId = id;
  try {
    const version = object(result).protocolVersion;
    if (typeof version === 'string') protocolVersion = version;
  } catch { /* the client sees the server's own error */ }
  if (sessionId) void listen();
}

// The server closes a session after it idles; open a fresh one with the client's own initialize.
async function reinitialize() {
  if (!initializeLine) return false;
  const request = parseObject(initializeLine);
  sessionId = undefined;
  protocolVersion = undefined;
  const response = await send('/mcp', {
    method: 'POST',
    headers: { ...mcpHeaders('application/json, text/event-stream'), 'content-type': 'application/json' },
    body: JSON.stringify({ ...request, id: 'open-pencil-fixture-relay:reinitialize' }),
  });
  if (!response.ok) return false;
  for await (const message of messages(response)) {
    if (message.id === 'open-pencil-fixture-relay:reinitialize' && message.result !== undefined) startSession(response, message.result);
  }
  if (!sessionId) return false;
  const initialized = await send('/mcp', {
    method: 'POST',
    headers: { ...mcpHeaders('application/json, text/event-stream'), 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  });
  return initialized.ok;
}

async function forward(line: string, message: JsonObject, retry = true): Promise<void> {
  const id = typeof message.method === 'string' && isRpcId(message.id) ? message.id : undefined;
  let response: Response;
  try {
    response = await send('/mcp', {
      method: 'POST',
      headers: { ...mcpHeaders('application/json, text/event-stream'), 'content-type': 'application/json' },
      body: line,
    });
  } catch (error) {
    const text = `OpenPencil's MCP server is not answering on ${server.label} (${(error as Error).message})`;
    if (id === undefined) process.stderr.write(text + '\n');
    else { pendingCalls.delete(id); rpcError(id, text); }
    return;
  }
  if (response.status === 404 && sessionId && retry && message.method !== 'initialize') {
    reinitializing ??= reinitialize().finally(() => { reinitializing = undefined; });
    if (await reinitializing) return forward(line, message, false);
  }
  if (!response.ok) {
    const text = response.status === 401 || response.status === 403
      ? `OpenPencil's MCP server refused the client token from its discovery file (HTTP ${response.status})`
      : `OpenPencil's MCP server answered HTTP ${response.status}`;
    if (id === undefined) process.stderr.write(text + '\n');
    else { pendingCalls.delete(id); rpcError(id, text); }
    return;
  }
  if (response.status === 202) return;
  try {
    for await (const reply of messages(response)) {
      if (message.method === 'initialize' && reply.id === id && reply.result !== undefined) startSession(response, reply.result);
      deliver(reply);
    }
  } catch {
    if (id !== undefined && pendingCalls.delete(id)) rpcError(id, "Could not read OpenPencil's MCP response");
  }
}

async function closeSession() {
  notificationStream?.abort();
  if (!sessionId) return;
  await send('/mcp', { method: 'DELETE', headers: mcpHeaders('application/json, text/event-stream') }).catch(() => undefined);
}

process.on('SIGTERM', () => void closeSession().finally(() => process.exit(0)));
process.on('SIGINT', () => void closeSession().finally(() => process.exit(0)));

await checkHealth();
const inFlight = new Set<Promise<void>>();
for await (const line of createInterface({ input: process.stdin })) {
  if (!line) continue;
  const message = parseObject(line);
  if (typeof message.method === 'string' && message.id !== undefined) {
    if (!isRpcId(message.id) || pendingCalls.has(message.id)) fatal('Unexpected MCP request ID');
    const name = message.method === 'tools/call' ? object(message.params).name : undefined;
    pendingCalls.set(message.id, typeof name === 'string' ? name : undefined);
  }
  if (message.method === 'initialize') {
    initializeLine = line;
    await Promise.all(inFlight);
    await forward(line, message);
    continue;
  }
  const call = forward(line, message).finally(() => inFlight.delete(call));
  inFlight.add(call);
}
await Promise.all(inFlight);
await closeSession();
process.exit(0);
