/**
 * SA4E-446 — HttpServer must bind to the CONFIGURED host (options.host),
 * never a hardcoded 127.0.0.1. A loopback-only bind inside a Docker container
 * makes the service unreachable through port mapping (AC1/AC2) while the
 * container healthcheck still passes, so the regression is hard to detect.
 *
 * Unit test strategy: mock @hono/node-server's serve() and the app-assembly
 * collaborators, then assert the exact options passed to serve() and the
 * host values emitted in startup logs.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Hono } from 'hono';
import type { Logger } from 'pino';
import { HttpServer } from '../HttpServer.js';
import type { HttpServerOptions } from '../HttpRouteRegistrar.js';
import type { ModuleRegistry } from '../../modules/ModuleRegistry.js';

const { serveMock } = vi.hoisted(() => ({ serveMock: vi.fn() }));

vi.mock('@hono/node-server', () => ({ serve: serveMock }));
vi.mock('../HttpRouteRegistrar.js', () => ({ createConfiguredApp: vi.fn(() => new Hono()) }));
vi.mock('../middleware/rate-limiter.js', () => ({
  loadPersistedRateLimitCap: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../routes/api-index.js', () => ({
  loadPersistedIndexLimit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../HttpServerDbBootstrap.js', () => ({
  runDbBootstrap: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../engine/indexer/startup-interrupt-detector.js', () => ({
  stopInterruptDetectionScheduler: vi.fn(),
}));
vi.mock('../engine/indexer/cleanup-scheduler.js', () => ({ CleanupScheduler: class {} }));

const PORT = 48721;

function makeFakeServer() {
  return {
    address: () => ({ address: '0.0.0.0', port: PORT }),
    listening: true,
    on: vi.fn(),
    close: vi.fn(),
  };
}

function makeOptions(host: string): { options: HttpServerOptions; logger: Logger } {
  const logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  } as unknown as Logger;
  return {
    options: {
      port: PORT,
      host,
      logger,
      registry: {} as unknown as ModuleRegistry,
      version: 'test',
    },
    logger,
  };
}

beforeEach(() => {
  serveMock.mockReset();
  serveMock.mockImplementation((_opts: unknown, cb?: (info: { port: number }) => void) => {
    if (cb) queueMicrotask(() => cb({ port: PORT }));
    return makeFakeServer();
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('SA4E-446 — HttpServer bind host', () => {
  // AC1/AC2: default config host 0.0.0.0 must reach serve() verbatim so the
  // service is reachable via Docker port mapping.
  it('passes the configured host (0.0.0.0) to serve(), not hardcoded 127.0.0.1', async () => {
    const { options } = makeOptions('0.0.0.0');
    const server = new HttpServer(options);
    await server.start();

    expect(serveMock).toHaveBeenCalledTimes(1);
    const serveOptions = serveMock.mock.calls[0][0] as { hostname?: string; port: number };
    expect(serveOptions.hostname).toBe('0.0.0.0');
    expect(serveOptions.port).toBe(PORT);
  });

  // The bind host must always follow configuration (no silent loopback override).
  it('passes an explicitly configured custom host (192.168.1.50) to serve()', async () => {
    const { options } = makeOptions('192.168.1.50');
    const server = new HttpServer(options);
    await server.start();

    const serveOptions = serveMock.mock.calls[0][0] as { hostname?: string };
    expect(serveOptions.hostname).toBe('192.168.1.50');
  });

  it('passes 127.0.0.1 through when an admin explicitly configures it (loopback deployment)', async () => {
    const { options } = makeOptions('127.0.0.1');
    const server = new HttpServer(options);
    await server.start();

    const serveOptions = serveMock.mock.calls[0][0] as { hostname?: string };
    expect(serveOptions.hostname).toBe('127.0.0.1');
  });

  // Bug #3: startup logs used to hardcode host: '127.0.0.1', masking the bug.
  it('logs the ACTUAL bound host in startup messages', async () => {
    const { options, logger } = makeOptions('0.0.0.0');
    const server = new HttpServer(options);
    await server.start();

    const infoCalls = (logger.info as ReturnType<typeof vi.fn>).mock.calls;
    const summary = infoCalls.find((c) => c[1] === 'Backend server started');
    expect(summary).toBeDefined();
    expect(summary?.[0]).toMatchObject({ port: PORT, host: '0.0.0.0' });
    const debugLine = infoCalls.find((c) => c[1] === 'Backend server started - debug: server listening');
    expect(debugLine).toBeDefined();
    expect(debugLine?.[0]).toMatchObject({ host: '0.0.0.0' });
  });

  it('stops the server cleanly with the same lifecycle as before', async () => {
    const { options } = makeOptions('0.0.0.0');
    const server = new HttpServer(options);
    await server.start();
    await server.stop();
    expect(server.isRunning).toBe(false);
  });
});
