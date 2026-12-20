/**
 * SA4E-358 Origin Gate — integration matrix T10..T12 (STC IT-10..12, mức 2).
 * Malformed origins, zero-CORS sweep across routes, raw-socket duplicates.
 * (Split from wrapper-server.test.ts — origin-gate concern, T10..T12.)
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startOriginGateSuite, OriginGateSuite } from './wrapper-server.origin-gate.helpers';
import {
  requestWithHeaders, assertNoAccessControlHeaders, sendRawRequest,
} from './wrapper-server.http.helpers';

describe('SA4E-358 Origin Gate (T1..T14)', () => {
  let suite: OriginGateSuite;
  let deps: OriginGateSuite['deps'];
  let port: number;
  let deniedLogs: OriginGateSuite['deniedLogs'];
  let expectDeniedLog: OriginGateSuite['expectDeniedLog'];
  let rpc: OriginGateSuite['rpc'];

  beforeAll(async () => {
    suite = await startOriginGateSuite();
    ({ deps, port, deniedLogs, expectDeniedLog, rpc } = suite);
  });

  afterAll(async () => {
    await suite.teardown();
  });

  beforeEach(() => {
    deps.restCallToolMock.calls = [];
    deps.restCallToolMock.result = { content: [{ type: 'text', text: '{}' }] };
  });

  // ── T10 / IT-10: malformed matrix — fail-closed, server never crashes ──

  /** POST /mcp with an optional Origin header (Host always correct). */
  function t10Post(origin?: string) {
    return requestWithHeaders(port, {
      method: 'POST', path: '/mcp',
      headers: {
        Host: `127.0.0.1:${port}`, 'Content-Type': 'application/json',
        ...(origin === undefined ? {} : { Origin: origin }),
      },
      body: rpc(60, 'ping'),
    });
  }

  /** T10 step 1 — malformed Origin matrix, fail-closed. */
  async function t10MalformedMatrix() {
    const cases: Array<[string, boolean]> = [
      ['%%', true], ['http://a.com,http://b.com', true], ['localhost:3000', true],
    ];
    for (const [origin, deny] of cases) {
      const before = deniedLogs().length;
      const res = await t10Post(origin);
      expect(res.status, `origin=${origin}`).toBe(deny ? 403 : 200);
      if (deny) {
        expect(res.body).toBe('{"error":"Forbidden"}');
        assertNoAccessControlHeaders(res.headers);
        expectDeniedLog(1, 'malformed-origin', before);
      }
    }
  }

  it('T10 (IT-10): malformed origins → 403 malformed-origin; whitespace passes; server alive', async () => {
    await t10MalformedMatrix();
    // Whitespace-only Origin = absent after trim → no-Origin branch (NOT 403)
    const ws = await t10Post('   ');
    expect(ws.status).toBe(200);
    assertNoAccessControlHeaders(ws.headers);

    // Duplicate Origin via raw socket — deny even though 1 value is valid
    const raw = await sendRawRequest(port,
      `POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: vscode-webview://abc\r\nOrigin: https://evil.com\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}`);
    expect(raw.status).toBe(403);
    expect(raw.raw).toContain('Forbidden');

    // Server alive — next request processed (FR-12 / reliability)
    const health = await requestWithHeaders(port, { method: 'GET', path: '/health', headers: { Host: `127.0.0.1:${port}` } });
    expect(health.status).toBe(200);
    expect(JSON.parse(health.body)).toEqual({ status: 'ok', mode: 'wrapper' });
  });

  // ── T11 / IT-11: zero-CORS sweep — 5 routes × 3 branches = 15 responses ──
  const T11_ROUTES = [
    { method: 'GET', path: '/health', sse: false },
    { method: 'GET', path: '/mcp', sse: true },
    { method: 'POST', path: '/mcp', sse: false },
    { method: 'OPTIONS', path: '/mcp', sse: false },
    { method: 'GET', path: '/nonexistent', sse: false },
  ];
  const acKeys = (h: Record<string, unknown>) => Object.keys(h).filter((k) => k.startsWith('access-control-'));

  /** Send one route probe with an optional Origin (closeOnFirstData for SSE). */
  function t11Send(r: typeof T11_ROUTES[number], origin?: string) {
    return requestWithHeaders(port, {
      method: r.method, path: r.path, closeOnFirstData: r.sse,
      headers: {
        Host: `127.0.0.1:${port}`,
        ...(r.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        ...(origin === undefined ? {} : { Origin: origin }),
      },
      body: r.method === 'POST' ? rpc(70, 'ping') : undefined,
    });
  }

  it('T11 (IT-11): G-5 sweep — 15/15 responses match the no-CORS/echo matrix', async () => {
    for (const r of T11_ROUTES) {
      // evil → 403 + zero CORS on EVERY route (uniform — AD-3, AC-8)
      const evil = await t11Send(r, 'https://evil.com');
      expect(evil.status, `evil ${r.method} ${r.path}`).toBe(403);
      expect(acKeys(evil.headers)).toHaveLength(0);
      // webview → ACAO echo on EVERY status (200/204/404 — G-5 uniform)
      const web = await t11Send(r, 'vscode-webview://abc123');
      expect(web.headers['access-control-allow-origin']).toBe('vscode-webview://abc123');
      expect(acKeys(web.headers).length).toBeGreaterThanOrEqual(1);
      // no-Origin → zero CORS + current behavior (no ACAO assert — native)
      const native = await t11Send(r);
      expect(acKeys(native.headers)).toHaveLength(0);
      const expected = r.path === '/nonexistent' ? 404 : r.method === 'OPTIONS' ? 204 : 200;
      expect(native.status, `native ${r.method} ${r.path}`).toBe(expected);
    }
  });

  // ── T12 / IT-12: raw-socket duplicates + no-Origin Host-evil (SEC-358-01) ──

  /** Raw POST /mcp with caller-controlled header lines + body. */
  function t12RawPost(headers: string, body = '{}') {
    return sendRawRequest(port,
      `POST /mcp HTTP/1.1\r\n${headers}Content-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
  }

  /** T12 steps 1+2 — duplicate Origin (malformed-origin, NO first-wins C-3/I-4)
   *  and duplicate Host (host-mismatch — smuggling fail-closed). */
  async function t12DuplicateHeaders() {
    const before = deniedLogs().length;
    const raw = await t12RawPost(`Host: 127.0.0.1:${port}\r\nOrigin: vscode-webview://abc\r\nOrigin: https://evil.com\r\n`);
    expect(raw.status).toBe(403);
    expect(raw.raw).not.toMatch(/access-control-/i);
    expectDeniedLog(1, 'malformed-origin', before);
    const before2 = deniedLogs().length;
    const raw2 = await t12RawPost(`Host: 127.0.0.1:${port}\r\nHost: evil.com:${port}\r\nOrigin: vscode-webview://abc\r\n`);
    expect(raw2.status).toBe(403);
    expectDeniedLog(1, 'host-mismatch', before2);
  }

  /** T12 steps 3+4 — lowercase `origin:` key still detected (case-insensitive);
   *  SEC-358-01 / I-8: raw request WITHOUT Origin + Host attacker.com. */
  async function t12LowercaseAndNoOrigin() {
    const before = deniedLogs().length;
    const raw = await t12RawPost(`Host: 127.0.0.1:${port}\r\norigin: https://evil.com\r\n`);
    expect(raw.status).toBe(403);
    expectDeniedLog(1, 'origin-not-allowed', before);
    const before2 = deniedLogs().length;
    const raw2 = await t12RawPost(`Host: attacker.com:${port}\r\n`);
    expect(raw2.status).toBe(403);
    expect(raw2.raw).toContain('Forbidden');
    expectDeniedLog(1, 'host-mismatch', before2);
  }

  it('T12 (IT-12): raw socket — duplicate Origin/Host, lowercase key, no-Origin Host-evil', async () => {
    await t12DuplicateHeaders();
    await t12LowercaseAndNoOrigin();
    expect(deps.restCallToolMock.calls).toHaveLength(0);
  });
});
