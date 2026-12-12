/**
 * SA4E-445 NEW-11 — the connect path must connect to the VALIDATED address.
 *
 * NEW-08 resolved the hostname and classified the RESOLVED addresses, but the
 * SDK then connected BY HOSTNAME: the resolver was asked a second time, so a
 * rebinding answer could differ from the validated one (the DNS TOCTOU).
 *
 * The fix pins the validated address into the transport: the socket dials the
 * address the policy validated, while the Host header and the TLS SNI stay the
 * hostname. The OS resolver is therefore never consulted for the MCP
 * connection.
 *
 * The DNS lookup is MOCKED and the upstream server is a REAL local HTTP
 * server — the test never touches the network.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

const { lookupMock } = vi.hoisted(() => ({ lookupMock: vi.fn() }));
const { transportSpy, stopConnect } = vi.hoisted(() => ({
  transportSpy: vi.fn(),
  stopConnect: { value: false },
}));

vi.mock('node:dns/promises', () => ({
  lookup: (...args: unknown[]) => lookupMock(...args),
}));

vi.mock('../McpClientManager-transport.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../McpClientManager-transport.js')>();
  return {
    ...actual,
    createMcpTransport: (name: string, config: any, target: any) => {
      transportSpy(name, config, target);
      if (stopConnect.value) throw new Error('SENTINEL_STOP');
      return actual.createMcpTransport(name, config, target);
    },
  };
});

import {
  createPinnedLookup,
  createPinnedMcpFetch,
  resolvePinnedMcpTarget,
} from '../McpUrlPolicy-pin.js';
import { createMcpTransport } from '../McpClientManager-transport.js';
import { openMcpClientConnection } from '../McpClientManager-connect.js';

const METADATA = '169.254.169.254';

beforeEach(() => {
  lookupMock.mockReset();
  lookupMock.mockResolvedValue([{ address: '8.8.8.8', family: 4 }]);
});

afterEach(() => {
  lookupMock.mockReset();
});

/** Answer the first lookup with `first` and every later one with `rebound`. */
function twoResolutionAnswers(first: string, rebound: string): void {
  lookupMock.mockResolvedValueOnce([{ address: first, family: 4 }]);
  lookupMock.mockResolvedValue([{ address: rebound, family: 4 }]);
}

/** Start a real local HTTP server and return it with its port. */
async function startLocalServer(): Promise<{ server: http.Server; port: number; seen: string[] }> {
  const seen: string[] = [];
  const server = http.createServer((req, res) => {
    seen.push(String(req.headers.host));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { server, port, seen };
}

describe('SA4E-445 NEW-11: the validated address is the connected address', () => {
  it('pins the validated address of the hostname', async () => {
    const result = await resolvePinnedMcpTarget('http://rebind.test/mcp');
    expect(result).toEqual({ ok: true, target: { addresses: ['8.8.8.8'], hostname: 'rebind.test' } });
  });

  it('resolves the hostname only ONCE (a rebinding answer is never used)', async () => {
    twoResolutionAnswers('127.0.0.1', METADATA);
    const result = await resolvePinnedMcpTarget('http://rebind.test/mcp');
    expect(result.ok).toBe(true);
    expect(lookupMock).toHaveBeenCalledTimes(1);
  });

  it('refuses a hostname whose validated address is the cloud metadata address', async () => {
    lookupMock.mockResolvedValue([{ address: METADATA, family: 4 }]);
    const result = await resolvePinnedMcpTarget('http://rebind.test/mcp');
    expect(result.ok).toBe(false);
  });

  it('does not pin an IP literal (it cannot be rebound)', async () => {
    const result = await resolvePinnedMcpTarget('http://127.0.0.1/mcp');
    expect(result).toEqual({ ok: true, target: null });
    expect(lookupMock).not.toHaveBeenCalled();
  });

  it('answers the socket lookup with the pinned address only', () => {
    const lookup = createPinnedLookup(['127.0.0.1']);
    const single: any[] = [];
    lookup('rebind.test', { all: false }, (_err: any, ...rest: any[]) => single.push(...rest));
    expect(single).toEqual(['127.0.0.1', 4]);
  });

  it('connects to the pinned address even when the resolver is rebound', async () => {
    const { server, port, seen } = await startLocalServer();
    try {
      twoResolutionAnswers('127.0.0.1', METADATA);
      const result = await resolvePinnedMcpTarget(`http://rebind.test:${port}/mcp`);
      const pinned = createPinnedMcpFetch((result as any).target.addresses);
      const response = await pinned(`http://rebind.test:${port}/mcp`);
      expect(response.status).toBe(200);
      expect(seen).toEqual([`rebind.test:${port}`]);
      expect(lookupMock).toHaveBeenCalledTimes(1);
      await (pinned as any).close?.();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('SA4E-445 NEW-11: the transport of the connect path', () => {
  it('builds the HTTP transport with the pinned fetch', () => {
    const transport = createMcpTransport(
      'srv', { type: 'httpStream', url: 'http://rebind.test/mcp' },
      { addresses: ['127.0.0.1'], hostname: 'rebind.test' },
    );
    expect(typeof (transport as any)._fetch).toBe('function');
  });

  it('keeps the stdio transport on the existing factory', () => {
    const transport = createMcpTransport('srv', { command: 'npx', args: ['-y', 'pkg'] }, null);
    expect((transport as any).constructor.name).toBe('StdioClientTransport');
  });

  it('refuses to connect a server whose hostname resolves to the metadata address', async () => {
    lookupMock.mockResolvedValue([{ address: METADATA, family: 4 }]);
    await expect(openMcpClientConnection('evil', { url: 'http://rebind.test/mcp' })).rejects.toThrowError(
      /Refusing to connect MCP server 'evil'/,
    );
  });

  it('hands the pinned address to the transport of the connect path', async () => {
    lookupMock.mockResolvedValue([{ address: '8.8.8.8', family: 4 }]);
    transportSpy.mockClear();
    stopConnect.value = true;
    try {
      await expect(openMcpClientConnection('srv', { url: 'http://rebind.test/mcp' })).rejects.toThrowError(
        'SENTINEL_STOP',
      );
    } finally {
      stopConnect.value = false;
    }
    expect(transportSpy).toHaveBeenCalledWith(
      'srv', expect.anything(), { addresses: ['8.8.8.8'], hostname: 'rebind.test' },
    );
  });
});
