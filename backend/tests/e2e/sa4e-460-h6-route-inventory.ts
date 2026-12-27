/**
 * SA4E-460 / H6 — the RUNTIME route inventory of a SEPARATE instance.
 *
 * TDD §3.7 / §11.4 demand a runtime proof of the exposed read surface. The
 * inventory is read from the LIVE Hono app of a real instance (the same
 * bootstrap as `src/index.ts`), never parsed from the source.
 *
 * The instance binds the port given by `CODE_INTEL_PORT` — the caller MUST
 * pass a FREE port (the production instance on :48721 is never touched).
 *
 * The inventory is written to `SA4E460_INVENTORY_OUT` (JSON) and a single
 * marker line is printed on stdout.
 */
import pino from 'pino/pino.js';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../../src/config/index.js';
import { initAdapters } from '../../src/admin/db/core.js';
import { Container } from '../../src/di/Container.js';
import { ModuleRegistry } from '../../src/modules/ModuleRegistry.js';
import { ModuleFactory } from '../../src/modules/ModuleFactory.js';
import { bus } from '../../src/shared/EventBus.js';

const VERSION = 'sa4e-460-route-inventory';

/** One registered route of the live app. */
export interface InventoryRoute {
  method: string;
  path: string;
}

/** The inventory document written to disk. */
export interface RouteInventory {
  generated_at: string;
  pid: number;
  port: number;
  total_routes: number;
  routes: InventoryRoute[];
}

/** Build the factory + the registry of the instance (same as src/index.ts). */
function buildFactory(logger: ReturnType<typeof pino>): ModuleFactory {
  const config = loadConfig();
  const registry = new ModuleRegistry(logger, bus);
  const container = new Container();
  const factory = new ModuleFactory(registry, logger, {
    port: config.port,
    host: config.host,
    workspace: config.workspace,
    dataDir: config.dataDir || '.code-intel',
    version: VERSION,
  }, container);
  factory.createAndRegisterAll();
  return factory;
}

/** Write the inventory document. */
function writeInventory(inventory: RouteInventory): void {
  const target = process.env.SA4E460_INVENTORY_OUT;
  if (!target) throw new Error('SA4E460_INVENTORY_OUT is required');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(inventory, null, 2), 'utf-8');
}

/** Boot the instance, read the inventory, write it, shut the instance down. */
async function main(): Promise<void> {
  const logger = pino({ name: 'sa4e-460-route-inventory', level: 'error' });
  const config = loadConfig();
  await initAdapters();
  const factory = buildFactory(logger);
  const server = factory.createHttpServer(factory.createToolRouter(), factory.createMcpConfigService());
  await server.start();
  const routes = server.honoApp.routes.map((route) => ({ method: route.method, path: route.path }));
  writeInventory({
    generated_at: new Date().toISOString(),
    pid: process.pid,
    port: config.port,
    total_routes: routes.length,
    routes,
  });
  console.log(`SA4E460_ROUTE_INVENTORY_READY ${process.env.SA4E460_INVENTORY_OUT}`);
  await server.stop();
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[sa4e-460-route-inventory] failed', err);
    process.exit(1);
  });
