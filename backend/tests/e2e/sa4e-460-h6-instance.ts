/**
 * SA4E-460 / H6 — the manager of the SEPARATE inventory instance.
 *
 * The H6 runtime proof needs the LIVE route inventory of a real instance.
 * This module starts that instance on a FREE port with an ISOLATED temp data
 * directory — the production instance (:48721) is never touched, never
 * killed and never reconfigured.
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { RouteInventory } from './sa4e-460-h6-route-inventory.js';

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** The state of the SEPARATE instance started for the proof. */
export interface InventoryInstance {
  child: ChildProcess;
  inventory: RouteInventory;
  port: number;
  dataDir: string;
}

/** A free TCP port — the production instance (:48721) is never reused. */
export function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as net.AddressInfo).port;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

/** Wait for the inventory file of the spawned instance. */
async function waitForInventory(file: string, child: ChildProcess): Promise<RouteInventory> {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as RouteInventory;
      if (parsed.total_routes > 0) return parsed;
    }
    if (child.exitCode !== null) throw new Error(`the inventory instance exited with ${child.exitCode}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('the inventory instance did not publish its route inventory in time');
}

/** The environment of the spawned instance (isolated data dir + free port). */
function buildEnv(port: number, dataDir: string, outFile: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    CODE_INTEL_DATA_DIR: dataDir,
    CODE_INTEL_WORKSPACE: dataDir,
    CODE_INTEL_PORT: String(port),
    ADMIN_INITIAL_PASSWORD: process.env.ADMIN_INITIAL_PASSWORD || 'test-admin-pw-01',
    NODE_ENV: 'test',
    LOG_LEVEL: 'error',
    SA4E460_INVENTORY_OUT: outFile,
  };
}

/** Start the SEPARATE instance on a free port with an isolated data dir. */
export async function startInventoryInstance(): Promise<InventoryInstance> {
  const port = await findFreePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-460-h6-'));
  const outFile = path.join(dataDir, 'route-inventory.json');
  const script = path.join(BACKEND_ROOT, 'tests', 'e2e', 'sa4e-460-h6-route-inventory.ts');
  const child = spawn('npx', ['tsx', script], {
    cwd: BACKEND_ROOT,
    env: buildEnv(port, dataDir, outFile),
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: true,
  });
  const inventory = await waitForInventory(outFile, child);
  return { child, inventory, port, dataDir };
}

/** Stop the SEPARATE instance and remove its temp data dir. */
export function stopInventoryInstance(instance: InventoryInstance | undefined): void {
  if (!instance) return;
  instance.child.kill('SIGTERM');
  try { fs.rmSync(instance.dataDir, { recursive: true, force: true }); } catch { /* best effort */ }
}
