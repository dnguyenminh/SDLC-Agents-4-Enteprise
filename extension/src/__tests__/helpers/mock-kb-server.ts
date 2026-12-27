/**
 * Mock Backend Knowledge Service HTTP server for integration tests.
 * Implements the real `/api/v1/threads*` REST contract from
 * backend/src/knowledge/routes.ts so tests exercise the actual HTTP path
 * of KnowledgeClient / RemoteCheckpointer (IT-HYD-03).
 * (Route handlers split out so each function stays ≤20 SLOC.)
 */
import * as http from "http";
import * as crypto from "crypto";

export interface MockKbRequest {
  method: string;
  url: string;
  body: unknown;
}

export interface MockKbServer {
  url: string;
  port: number;
  threads: Array<Record<string, unknown>>;
  checkpoints: Map<string, Record<string, unknown>>;
  messagesByThread: Map<string, Array<Record<string, unknown>>>;
  requests: MockKbRequest[];
  close(): Promise<void>;
}

/** In-memory store shared by the HTTP handler + the public API. */
export interface MockKbStore {
  threads: Array<Record<string, unknown>>;
  checkpoints: Map<string, Record<string, unknown>>;
  messagesByThread: Map<string, Array<Record<string, unknown>>>;
  requests: MockKbRequest[];
}

export function makeMockKbStore(): MockKbStore {
  return {
    threads: [] as Array<Record<string, unknown>>,
    checkpoints: new Map<string, Record<string, unknown>>(),
    messagesByThread: new Map<string, Array<Record<string, unknown>>>(),
    requests: [] as MockKbRequest[],
  };
}

export function mockKbJson(res: http.ServerResponse) {
  return (code: number, data: unknown, error: unknown = null) => {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ data, error }));
  };
}

/** GET /api/v1/threads */
function handleGetThreads(store: MockKbStore, json: ReturnType<typeof mockKbJson>): void {
  json(200, store.threads);
}

/** POST /api/v1/threads */
function handlePostThread(store: MockKbStore, parsed: unknown, json: ReturnType<typeof mockKbJson>): void {
  const p = (parsed ?? {}) as { title?: string; agent_id?: string | null };
  const thread = {
    thread_id: crypto.randomUUID(), workspace_id: "test-ws", title: p.title ?? "",
    agent_id: p.agent_id ?? null, status: "active",
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  };
  store.threads.push(thread);
  json(201, thread);
}

/** Upserts a minimal thread row so listThreads() sees the checkpoint thread. */
function upsertThreadRow(store: MockKbStore, id: string): void {
  if (store.threads.findIndex((t) => t.thread_id === id) !== -1) return;
  store.threads.push({ thread_id: id, workspace_id: "test-ws", title: "", agent_id: null,
    status: "active", created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
}

/** GET/PUT /api/v1/threads/:id/checkpoint */
function handleCheckpoint(store: MockKbStore, id: string, method: string, parsed: unknown,
  json: ReturnType<typeof mockKbJson>): void {
  if (method === "GET") {
    const cp = store.checkpoints.get(id);
    if (!cp) { return json(404, null, { code: "THREAD_NOT_FOUND", message: "Thread not found" }); }
    return json(200, cp);
  }
  if (method === "PUT") {
    const prev = store.checkpoints.get(id) ?? {};
    const version = (prev.version as number) ?? 0;
    const cp: Record<string, unknown> = {
      thread_id: id, workspace_id: "test-ws",
      checkpoint: (parsed as any)?.checkpoint ?? null, metadata: (parsed as any)?.metadata ?? {},
      channel_versions: (parsed as any)?.newVersions ?? {},
      pending_writes: (parsed as any)?.pendingWrites ?? [],
      version: version + 1, updated_at: new Date().toISOString(),
    };
    store.checkpoints.set(id, cp);
    upsertThreadRow(store, id);
    if ((parsed as any)?.messages) store.messagesByThread.set(id, (parsed as any).messages);
    return json(200, cp);
  }
}

/** GET /api/v1/threads/:id/messages */
function handleGetMessages(store: MockKbStore, id: string, json: ReturnType<typeof mockKbJson>): void {
  if (!store.checkpoints.has(id) && store.threads.findIndex(t => t.thread_id === id) === -1) {
    return json(404, null, { code: "THREAD_NOT_FOUND", message: "Thread not found" });
  }
  return json(200, store.messagesByThread.get(id) ?? []);
}

/** DELETE /api/v1/threads/:id */
function handleDeleteThread(store: MockKbStore, id: string, json: ReturnType<typeof mockKbJson>): void {
  const before = store.threads.length;
  store.threads = store.threads.filter(t => t.thread_id !== id);
  store.checkpoints.delete(id);
  store.messagesByThread.delete(id);
  if (store.threads.length === before && !store.checkpoints.has(id)) {
    return json(404, null, { code: "THREAD_NOT_FOUND", message: "Thread not found" });
  }
  return json(200, { deleted: true, thread_id: id });
}

/** Handles one KB request (dispatcher only; route handlers are separate). */
export function handleKbRequest(store: MockKbStore, req: http.IncomingMessage, res: http.ServerResponse): void {
  let body = "";
  req.on("data", (c) => { body += c; });
  req.on("end", () => {
    let parsed: unknown = null;
    try { parsed = body ? JSON.parse(body) : null; } catch { /* keep null */ }
    store.requests.push({ method: req.method || "", url: req.url || "", body: parsed });
    const u = new URL(req.url || "/", "http://127.0.0.1");
    const json = mockKbJson(res);
    const method = req.method || "";
    if (method === "GET" && u.pathname === "/api/v1/threads") { return handleGetThreads(store, json); }
    if (method === "POST" && u.pathname === "/api/v1/threads") { return handlePostThread(store, parsed, json); }
    const cpMatch = u.pathname.match(/^\/api\/v1\/threads\/([^/]+)\/checkpoint$/);
    const msgMatch = u.pathname.match(/^\/api\/v1\/threads\/([^/]+)\/messages$/);
    const threadMatch = u.pathname.match(/^\/api\/v1\/threads\/([^/]+)$/);
    if (cpMatch) { return handleCheckpoint(store, decodeURIComponent(cpMatch[1]), method, parsed, json); }
    if (msgMatch && method === "GET") { return handleGetMessages(store, decodeURIComponent(msgMatch[1]), json); }
    if (threadMatch && method === "DELETE") { return handleDeleteThread(store, decodeURIComponent(threadMatch[1]), json); }
    return json(404, null, { code: "NOT_FOUND", message: `No route for ${method} ${u.pathname}` });
  });
}

/** Start an embedded mock KB server on an ephemeral port. */
export async function startMockKbServer(): Promise<MockKbServer> {
  const store = makeMockKbStore();
  const server = http.createServer((req, res) => handleKbRequest(store, req, res));
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      resolve({
        url: `http://127.0.0.1:${addr.port}`, port: addr.port,
        threads: store.threads, checkpoints: store.checkpoints,
        messagesByThread: store.messagesByThread, requests: store.requests,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}