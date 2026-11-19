/**
 * SA4E-411 Wave 5 (Gap #5) — Durable SSE client for GET /api/engine/runs/:runId/events.
 * Tracks Last-Event-ID, reconnects with backoff, resyncs via resumeEngineRun on 409/410.
 */

import {
  buildEngineAuthHeaders,
  resumeEngineRun,
  type EngineResumePayload,
  type EngineSessionClientConfig,
} from './engine-session-client.js';

export interface EngineSseEvent { id: number; event: string; data: unknown; rawData: string; }

export interface EngineSseClientOptions {
  config: EngineSessionClientConfig;
  runId: string;
  initialLastEventId?: number;
  onEvent: (event: EngineSseEvent) => void;
  onResync?: (payload: EngineResumePayload) => void;
  onError?: (err: unknown) => void;
  reconnectBaseMs?: number;
  reconnectMaxMs?: number;
  maxReconnects?: number;
}
const DEFAULT_BASE_MS = 250;
const DEFAULT_MAX_MS = 10_000;
const parseSseData = (raw: string): unknown => { if (!raw) return null; try { return JSON.parse(raw); } catch { return raw; } };

/** Parse one complete SSE frame block (id, event, data lines). */
export function parseSseFrame(block: string): EngineSseEvent | null {
  let id: number | null = null;
  let event = 'message';
  const dataParts: string[] = [];
  for (const rawLine of block.split(/\r?\n/)) {
    if (!rawLine || rawLine.startsWith(':')) continue;
    const colon = rawLine.indexOf(':');
    const field = colon === -1 ? rawLine : rawLine.slice(0, colon);
    const val = colon === -1 ? '' : rawLine.slice(colon + 1).replace(/^ /, '');
    if (field === 'id') { const n = Number.parseInt(val, 10); if (Number.isFinite(n) && n > 0) id = n; }
    else if (field === 'event') event = val || 'message';
    else if (field === 'data') dataParts.push(val);
  }
  if (id === null && dataParts.length === 0) return null;
  const rawData = dataParts.join('\n');
  return { id: id ?? 0, event, data: parseSseData(rawData), rawData };
}

function extractMaxSeqFromResume(payload: EngineResumePayload): number {
  const events = (payload.state as { events?: Array<{ run_seq?: number }> })?.events;
  return Array.isArray(events)
    ? events.reduce((max, e) => (typeof e?.run_seq === 'number' && e.run_seq > max ? e.run_seq : max), 0)
    : 0;
}

export class EngineSseClient {
  private lastEventId: number;
  private disposed = false;
  private started = false;
  private attempt = 0;
  private controller: AbortController | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private wakeSleep: (() => void) | null = null;
  constructor(private readonly opts: EngineSseClientOptions) {
    this.lastEventId = opts.initialLastEventId && opts.initialLastEventId > 0 ? opts.initialLastEventId : 0;
  }
  getLastEventId(): number { return this.lastEventId; }
  isDisposed(): boolean { return this.disposed; }
  start(): void { if (!this.disposed && !this.started) { this.started = true; void this.loop(); } }

  dispose(): void {
    this.disposed = true;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.wakeSleep) { const wake = this.wakeSleep; this.wakeSleep = null; wake(); }
    if (this.controller) { this.controller.abort(); this.controller = null; }
  }

  private async loop(): Promise<void> {
    while (!this.disposed) {
      const received = await this.connectOnce();
      if (this.disposed) return;
      if (received > 0) this.attempt = 0;
      if (this.opts.maxReconnects !== undefined && this.attempt >= this.opts.maxReconnects) return;
      const delay = Math.min((this.opts.reconnectBaseMs ?? DEFAULT_BASE_MS) * (2 ** this.attempt), this.opts.reconnectMaxMs ?? DEFAULT_MAX_MS);
      this.attempt += 1;
      await this.sleep(delay);
    }
  }

  private async buildHeaders(): Promise<Record<string, string>> {
    const authHeaders = await buildEngineAuthHeaders(this.opts.config, false);
    const headers: Record<string, string> = { Accept: 'text/event-stream', 'X-SSE-Follow': '1', ...authHeaders };
    if (this.lastEventId > 0) headers['Last-Event-ID'] = String(this.lastEventId);
    return headers;
  }

  private async connectOnce(): Promise<number> {
    const baseUrl = this.opts.config.baseUrl.trim().replace(/\/+$/, '');
    const fetchImpl = this.opts.config.fetchFn ?? globalThis.fetch;
    if (!baseUrl || typeof fetchImpl !== 'function') { this.disposed = true; return 0; }
    this.controller = new AbortController();
    try {
      const url = `${baseUrl}/api/engine/runs/${encodeURIComponent(this.opts.runId)}/events?follow=1`;
      const res = await fetchImpl(url, { method: 'GET', headers: await this.buildHeaders(), signal: this.controller.signal });
      if (res.status === 409 || res.status === 410) { await this.handleGapResync(); return 0; }
      if (!res.ok) { this.opts.onError?.(new Error(`SSE_HTTP_${res.status}`)); return 0; }
      return await this.consumeResponse(res);
    } catch (err) {
      if (!this.disposed) this.opts.onError?.(err);
      return 0;
    } finally { this.controller = null; }
  }

  private async handleGapResync(): Promise<void> {
    const resumed = await resumeEngineRun(this.opts.config, this.opts.runId);
    if (!resumed || this.disposed) return;
    this.lastEventId = extractMaxSeqFromResume(resumed);
    this.opts.onResync?.(resumed);
  }

  private async consumeResponse(res: Response): Promise<number> {
    if (!res.body) return this.flushBuffer(await res.text(), { text: '' });
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    const state = { text: '' };
    let delivered = 0;
    try {
      while (!this.disposed) {
        const { done, value } = await reader.read();
        if (done) break;
        delivered += this.flushBuffer(decoder.decode(value, { stream: true }), state);
      }
      delivered += this.flushBuffer(decoder.decode(), state);
    } finally { try { reader.releaseLock(); } catch { /* ignore */ } }
    return delivered;
  }

  private flushBuffer(chunk: string, state: { text: string }): number {
    state.text += chunk;
    const parts = state.text.split(/\r?\n\r?\n/);
    state.text = parts.pop() ?? '';
    let delivered = 0;
    for (const block of parts) {
      if (!block.trim()) continue;
      const evt = parseSseFrame(block);
      if (!evt || (evt.id > 0 && evt.id <= this.lastEventId)) continue;
      if (evt.id > 0) this.lastEventId = evt.id;
      this.opts.onEvent(evt);
      delivered += 1;
    }
    return delivered;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (this.disposed) return resolve();
      this.wakeSleep = resolve;
      this.timer = setTimeout(() => { this.timer = null; this.wakeSleep = null; resolve(); }, ms);
    });
  }
}
