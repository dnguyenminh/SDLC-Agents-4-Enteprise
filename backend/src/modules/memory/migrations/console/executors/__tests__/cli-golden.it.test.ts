/**
 * SA4E-459 FEAT-002 — golden-output test of the migration CLI scripts.
 * Compares exit code, stderr, header lines and the payload shape against
 * fixtures/cli-golden.json (recorded BEFORE the executor extraction).
 * Record with GOLDEN_UPDATE=1. DB cases skip with an explicit reason when UAT is unreachable.
 */
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { REFUSAL_CASES, SUCCESS_CASES } from './cli-golden.cases.js';
import { BACKEND_ROOT, runCase, type GoldenCase, type GoldenResult } from './golden-harness.js';

const FIXTURE = path.join(__dirname, 'fixtures', 'cli-golden.json');
const UPDATE = process.env.GOLDEN_UPDATE === '1';

/** Probe the UAT database with the stored credentials; returns a skip reason or null. */
async function probeUat(): Promise<string | null> {
  try {
    const lib = await import(path.join(BACKEND_ROOT, 'scripts/db/uat-db-lib.mjs').replace(/\\/g, '/'));
    const c = lib.readUatConnection();
    const client = new pg.Client({ host: c.host, port: c.port, user: c.username, password: c.password, database: 'sa4e_db_uat', connectionTimeoutMillis: 3000 });
    await client.connect();
    await client.end();
    return null;
  } catch (err) {
    return `UAT PostgreSQL unreachable: ${(err as Error).message}`;
  }
}

const recorded: Record<string, GoldenResult> = fs.existsSync(FIXTURE) ? JSON.parse(fs.readFileSync(FIXTURE, 'utf8')) : {};
const fresh: Record<string, GoldenResult> = {};
const hasDbConfig = fs.existsSync(path.join(BACKEND_ROOT, '.code-intel', 'database.json'));
const skipReason = await probeUat();

/** Register one case: record in update mode, compare otherwise. */
function register(c: GoldenCase): void {
  const skip = !hasDbConfig || (c.needsDb && skipReason !== null);
  it.skipIf(skip)(`golden: ${c.name}`, () => {
    const result = runCase(c);
    if (UPDATE) { fresh[c.name] = result; return; }
    expect(recorded[c.name], `no golden recorded for ${c.name}`).toBeDefined();
    expect(result).toEqual(recorded[c.name]);
  }, 115_000);
}

describe('migration CLI golden output', () => {
  if (skipReason) it('reports why DB cases are skipped', () => { console.warn(`[golden] ${skipReason}`); });
  [...REFUSAL_CASES, ...SUCCESS_CASES].forEach(register);
  it.runIf(UPDATE)('writes the fixture', () => {
    fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
    fs.writeFileSync(FIXTURE, `${JSON.stringify({ ...recorded, ...fresh }, null, 2)}\n`);
  });
});
