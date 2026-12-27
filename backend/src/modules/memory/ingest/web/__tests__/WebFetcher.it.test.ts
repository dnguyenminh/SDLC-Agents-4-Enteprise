/**
 * SA4E-478 AC1.8.4 / AC1.8.5 — WebFetcher against a local http.createServer: SSRF refusals (before any request and after
 * DNS), redirect handling (bounded, re-validated per hop), timeout, max size, content-type, charset, retry/backoff.
 * T-AC1.8-DEDICATED-04 / -05.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { WebFetcher } from '../WebFetcher.js';
import { SETTINGS, html, startServer, testPolicy, type TestServer } from './web.fixtures.js';

let srv: TestServer | undefined;
afterEach(async () => { await srv?.close(); srv = undefined; });
const fetcher = (port: number, sleeps: number[] = []) => new WebFetcher(testPolicy(port, sleeps));
const url = (path = '/', host = 'fixture.test') => `http://${host}:${srv!.port}${path}`;

describe('success path', () => {
  it('fetches an allowlisted page through the pinned address (host header kept)', async () => {
    srv = await startServer((req, res) => html(res, `<html><body>host=${req.headers.host}</body></html>`));
    const page = await fetcher(srv.port).fetch(url('/a'), SETTINGS);
    expect(page.text).toContain(`host=fixture.test:${srv.port}`);
    expect(page).toMatchObject({ contentType: 'text/html', finalUrl: url('/a') });
  });
  it('decodes the declared charset', async () => {
    srv = await startServer((_q, res) => { res.writeHead(200, { 'content-type': 'text/plain; charset=iso-8859-1' }); res.end(Buffer.from([0x63, 0x61, 0x66, 0xe9])); });
    expect((await fetcher(srv.port).fetch(url(), SETTINGS)).text).toBe('café');
  });
  it('an unknown charset is an explicit failure', async () => {
    srv = await startServer((_q, res) => html(res, 'x', 'text/plain; charset=bogus-9'));
    await expect(fetcher(srv.port).fetch(url(), SETTINGS)).rejects.toMatchObject({ status: 'FETCH_FAILED' });
  });
});

describe('refusals before any request', () => {
  it('non-allowlisted host: DOMAIN_NOT_ALLOWED and the server is never hit', async () => {
    srv = await startServer((_q, res) => html(res, 'x'));
    await expect(fetcher(srv.port).fetch(url('/', 'evil.test'), SETTINGS)).rejects.toMatchObject({ status: 'DOMAIN_NOT_ALLOWED' });
    expect(srv.hits).toHaveLength(0);
  });
  it.each([['internal.test'], ['meta.test'], ['rebind.test']])('%s resolves to a private/metadata address: SSRF_BLOCKED, no request', async (host) => {
    srv = await startServer((_q, res) => html(res, 'x'));
    await expect(fetcher(srv.port).fetch(url('/', host), SETTINGS)).rejects.toMatchObject({ status: 'SSRF_BLOCKED' });
    expect(srv.hits).toHaveLength(0);
  });
  it('bad scheme and bad port are refused', async () => {
    srv = await startServer((_q, res) => html(res, 'x'));
    await expect(fetcher(srv.port).fetch('file:///etc/passwd', SETTINGS)).rejects.toMatchObject({ status: 'INVALID_URL' });
    await expect(fetcher(srv.port).fetch('http://fixture.test:22/', SETTINGS)).rejects.toMatchObject({ status: 'SSRF_BLOCKED' });
  });
});

describe('redirects', () => {
  it('follows an allowlisted redirect and reports the final URL', async () => {
    srv = await startServer((req, res) => req.url === '/a' ? (res.writeHead(302, { location: '/b' }), res.end()) : html(res, 'final'));
    const page = await fetcher(srv.port).fetch(url('/a'), SETTINGS);
    expect(page).toMatchObject({ text: 'final', finalUrl: url('/b') });
  });
  it.each([['http://internal.test'], ['http://meta.test']])('a redirect to a private host (%s) is blocked on the hop', async (target) => {
    srv = await startServer((_q, res) => { res.writeHead(302, { location: `${target}:${srv!.port}/secret` }); res.end(); });
    await expect(fetcher(srv.port).fetch(url('/a'), SETTINGS)).rejects.toMatchObject({ status: 'SSRF_BLOCKED' });
  });
  it('a redirect to a non-allowlisted host is blocked on the hop (allowlist re-validated)', async () => {
    srv = await startServer((_q, res) => { res.writeHead(302, { location: `http://evil.test:${srv!.port}/` }); res.end(); });
    await expect(fetcher(srv.port).fetch(url('/a'), SETTINGS)).rejects.toMatchObject({ status: 'DOMAIN_NOT_ALLOWED' });
  });
  it('a redirect loop is bounded (REDIRECT_LIMIT) after maxRedirects+1 requests', async () => {
    srv = await startServer((_q, res) => { res.writeHead(302, { location: '/loop' }); res.end(); });
    await expect(fetcher(srv.port).fetch(url('/loop'), SETTINGS)).rejects.toMatchObject({ status: 'REDIRECT_LIMIT' });
    expect(srv.hits).toHaveLength(SETTINGS.maxRedirects + 1);
  });
  it('a redirect to a non-http scheme is refused', async () => {
    srv = await startServer((_q, res) => { res.writeHead(302, { location: 'file:///etc/passwd' }); res.end(); });
    await expect(fetcher(srv.port).fetch(url('/a'), SETTINGS)).rejects.toMatchObject({ status: 'INVALID_URL' });
  });
});

describe('lifecycle limits — explicit failure, no partial page', () => {
  it('declared oversize (content-length) is TOO_LARGE', async () => {
    srv = await startServer((_q, res) => html(res, 'x'.repeat(5000)));
    await expect(fetcher(srv.port).fetch(url(), { ...SETTINGS, maxBytes: 1024 })).rejects.toMatchObject({ status: 'TOO_LARGE' });
  });
  it('undeclared (chunked) oversize is cut at the cap: TOO_LARGE', async () => {
    srv = await startServer((_q, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); for (let i = 0; i < 50; i++) res.write('y'.repeat(100)); res.end(); });
    await expect(fetcher(srv.port).fetch(url(), { ...SETTINGS, maxBytes: 1024 })).rejects.toMatchObject({ status: 'TOO_LARGE' });
  });
  it.each(['application/pdf', 'image/png', 'application/octet-stream', 'application/javascript'])('content-type %s is refused', async (type) => {
    srv = await startServer((_q, res) => html(res, 'data', type));
    await expect(fetcher(srv.port).fetch(url(), SETTINGS)).rejects.toMatchObject({ status: 'CONTENT_TYPE_NOT_ALLOWED' });
  });
  it('a server that never answers is a TIMEOUT (after the retries)', async () => {
    srv = await startServer(() => undefined);
    const sleeps: number[] = [];
    await expect(fetcher(srv.port, sleeps).fetch(url(), { ...SETTINGS, timeoutMs: 500, retries: 1 })).rejects.toMatchObject({ status: 'TIMEOUT' });
    expect(srv.hits).toHaveLength(2);
    expect(sleeps).toEqual([200]);
  }, 15_000);
  it('HTTP 404 is an explicit failure and is NOT retried', async () => {
    srv = await startServer((_q, res) => html(res, 'nope', 'text/html', 404));
    await expect(fetcher(srv.port).fetch(url(), SETTINGS)).rejects.toMatchObject({ status: 'FETCH_FAILED', message: 'HTTP 404' });
    expect(srv.hits).toHaveLength(1);
  });
});

describe('retry with exponential backoff', () => {
  it('503 twice then 200: 3 requests, backoff 200 then 400 ms', async () => {
    let n = 0;
    srv = await startServer((_q, res) => (++n < 3 ? html(res, 'busy', 'text/html', 503) : html(res, 'finally')));
    const sleeps: number[] = [];
    expect((await fetcher(srv.port, sleeps).fetch(url(), SETTINGS)).text).toBe('finally');
    expect(srv.hits).toHaveLength(3);
    expect(sleeps).toEqual([200, 400]);
  });
  it('persistent 503 gives up after retries+1 attempts with FETCH_FAILED', async () => {
    srv = await startServer((_q, res) => html(res, 'busy', 'text/html', 503));
    await expect(fetcher(srv.port).fetch(url(), SETTINGS)).rejects.toMatchObject({ status: 'FETCH_FAILED' });
    expect(srv.hits).toHaveLength(SETTINGS.retries + 1);
  });
  it('a connection reset is retried like a transient failure', async () => {
    let n = 0;
    srv = await startServer((req, res) => (++n === 1 ? req.socket.destroy() : html(res, 'recovered')));
    expect((await fetcher(srv.port).fetch(url(), SETTINGS)).text).toBe('recovered');
  });
});
