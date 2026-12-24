/**
 * SA4E-478 test fixtures: a local http.createServer (no external network), a fake DNS resolver mapping test
 * hostnames to the loopback fixture / private addresses, and a stub fetcher. The loopback exception exists ONLY in
 * the injected test policy; the production policy blocks every private address.
 */
import * as http from 'http';
import type { AddressInfo } from 'net';
import { isBlockedAddress } from '../SsrfGuard.js';
import { WebFetcher } from '../WebFetcher.js';
import type { FetchedPage, WebFetchPolicy, WebFetchSettings } from '../models/WebIngestTypes.js';

export interface TestServer { port: number; hits: string[]; close(): Promise<void> }

/** Start a local server; `hits` records every request path. */
export async function startServer(handler: (req: http.IncomingMessage, res: http.ServerResponse, hits: string[]) => void): Promise<TestServer> {
  const hits: string[] = [];
  const server = http.createServer((req, res) => { hits.push(req.url ?? ''); handler(req, res, hits); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { port: (server.address() as AddressInfo).port, hits, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}

/** Hostnames: fixture.test/ok.test → loopback fixture; internal.test → 10.0.0.5; rebind.test → public + metadata. */
export function testPolicy(port: number, sleeps: number[] = []): WebFetchPolicy {
  const dns: Record<string, string[]> = {
    'fixture.test': ['127.0.0.1'], 'other.test': ['127.0.0.1'], 'internal.test': ['10.0.0.5'],
    'rebind.test': ['127.0.0.1', '169.254.169.254'], 'meta.test': ['169.254.169.254'],
  };
  return {
    resolve: async (h) => { if (!dns[h]) throw new Error('ENOTFOUND'); return dns[h]; },
    isBlockedAddress: (ip) => ip !== '127.0.0.1' && isBlockedAddress(ip),
    allowedPorts: [port],
    sleep: async (ms) => { sleeps.push(ms); },
  };
}

export const SETTINGS: WebFetchSettings = {
  allowlist: ['fixture.test', 'other.test', 'internal.test', 'rebind.test', 'meta.test'],
  maxBytes: 100_000, timeoutMs: 2000, maxRedirects: 3, retries: 2,
};

export const html = (res: http.ServerResponse, body: string, type = 'text/html; charset=utf-8', status = 200): void => {
  res.writeHead(status, { 'content-type': type });
  res.end(body);
};

/** A fetcher that returns a canned page (no network) — validate() is the real one. */
export class StubFetcher extends WebFetcher {
  fetched = 0;
  constructor(private readonly page: Partial<FetchedPage> & { text: string }) { super(); }
  override async fetch(rawUrl: string): Promise<FetchedPage> {
    this.fetched++;
    return { finalUrl: rawUrl, contentType: 'text/html', bytes: this.page.text.length, ...this.page };
  }
}
