/**
 * SA4E-460 / H6 — the writer of the runtime evidence artefacts.
 *
 * The evidence is written under `documents/SA4E-460/evidence/` with the
 * `dev-` prefix (the `ac*` artefacts belong to the QA session and are never
 * overwritten).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { InventoryInstance } from './sa4e-460-h6-instance.js';

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');

/** The evidence directory of the ticket. */
export const EVIDENCE_DIR = path.join(REPO_ROOT, 'documents', 'SA4E-460', 'evidence');

/** The expected H6 paths (FSD §3.6.6–§3.6.10). */
export const H6_PATHS = [
  '/api/v1/kb/chunk/stats',
  '/api/v1/kb/chunk/health',
  '/api/v1/kb/vector/stats',
  '/api/v1/kb/vector/health',
  '/api/v1/kb/quarantine',
  '/api/v1/kb/audit',
];

/** The vector/chunk read paths that must NOT exist (TDD §11.4). */
export const FORBIDDEN_PATHS = [
  '/api/v1/kb/vector/search',
  '/api/v1/kb/vector/query',
  '/api/v1/kb/chunk/search',
  '/api/v1/kb/chunk/query',
  '/api/v1/kb/chunk/retrieve',
  '/api/v1/kb/quarantine/search',
];

/** The evidence document. */
export interface H6Evidence {
  ticket: string;
  proof: string;
  generated_at: string;
  instance: { pid: number; port: number; isolated_data_dir: boolean };
  total_routes: number;
  h6_paths_expected: string[];
  h6_paths_mounted: string[];
  forbidden_paths: string[];
  forbidden_paths_found: string[];
  excluded_from_scope: string[];
  kb_routes: Array<{ method: string; path: string }>;
  routes: Array<{ method: string; path: string }>;
}

/** Build the evidence document from the live inventory. */
export function buildEvidence(instance: InventoryInstance): H6Evidence {
  const routes = instance.inventory.routes;
  const paths = routes.map((route) => route.path);
  return {
    ticket: 'SA4E-460',
    proof: 'H6 runtime route inventory',
    generated_at: instance.inventory.generated_at,
    instance: { pid: instance.inventory.pid, port: instance.inventory.port, isolated_data_dir: true },
    total_routes: instance.inventory.total_routes,
    h6_paths_expected: H6_PATHS,
    h6_paths_mounted: paths.filter((route) => H6_PATHS.includes(route)),
    forbidden_paths: FORBIDDEN_PATHS,
    forbidden_paths_found: paths.filter((route) => FORBIDDEN_PATHS.includes(route)),
    excluded_from_scope: ['POST /api/engine/search (pinned engine snapshot route — TDD §3.7)'],
    kb_routes: routes.filter((route) => route.path.startsWith('/api/v1/kb')),
    routes,
  };
}

/** The lines of a titled section of the transcript. */
function section(title: string, entries: string[]): string[] {
  if (entries.length === 0) return ['', title, '  (none)'];
  return ['', title, ...entries.map((entry) => `  ${entry}`)];
}

/** The human-readable evidence transcript. */
function renderEvidenceText(document: H6Evidence): string {
  const mounted = document.h6_paths_mounted.map((route) => `[MOUNTED] ${route}`);
  const forbidden = document.forbidden_paths_found.map((route) => `[FOUND] ${route}`);
  const excluded = document.excluded_from_scope.map((note) => `- ${note}`);
  const kbRoutes = document.kb_routes.map((route) => `${route.method} ${route.path}`);
  return [
    'SA4E-460 — H6 runtime route inventory (dev proof)',
    `generated_at: ${document.generated_at}`,
    `instance: pid=${document.instance.pid} port=${document.instance.port} (isolated data dir, free port)`,
    `total_routes: ${document.total_routes}`,
    ...section('H6 paths mounted:', mounted),
    ...section('Forbidden vector/chunk read paths found:', forbidden),
    ...section('Excluded from the H6 scope:', excluded),
    ...section('The registered /api/v1/kb routes of the live instance:', kbRoutes),
    '',
  ].join('\n');
}

/** Write the `dev-` prefixed evidence artefacts. */
export function writeH6Evidence(instance: InventoryInstance): H6Evidence {
  const document = buildEvidence(instance);
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  fs.writeFileSync(path.join(EVIDENCE_DIR, 'dev-h6-route-inventory.json'), JSON.stringify(document, null, 2), 'utf-8');
  fs.writeFileSync(path.join(EVIDENCE_DIR, 'dev-h6-route-inventory.txt'), renderEvidenceText(document), 'utf-8');
  return document;
}
