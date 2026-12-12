/**
 * SA4E-414 — Stage E per-language manifest & toolchain dependency probe.
 * Reads real workspace build manifests (package.json, pom.xml, go.mod, etc.)
 * and records rows into dependency_resolution_snapshot.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { PipelineStageContext, StageHandler } from './pipeline-types.js';
import type { SnapshotStageSharedState } from './snapshot-stages-core.js';

interface ProbedDep {
  name: string;
  version: string | null;
  resolvedRef: string;
}

const MANIFEST_FILES: Record<string, readonly string[]> = {
  typescript: ['package.json', 'tsconfig.json'],
  javascript: ['package.json', 'jsconfig.json'],
  java: ['pom.xml', 'build.gradle', 'build.gradle.kts'],
  kotlin: ['build.gradle.kts', 'build.gradle', 'pom.xml'],
  python: ['pyproject.toml', 'requirements.txt'],
  go: ['go.mod'],
  rust: ['Cargo.toml'],
};

function readPackageJsonDeps(pkgPath: string): ProbedDep[] {
  const raw = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const merged = { ...(raw.dependencies ?? {}), ...(raw.devDependencies ?? {}) };
  const entries = Object.entries(merged).slice(0, 200);
  if (entries.length === 0) return [{ name: '@manifest/package.json', version: null, resolvedRef: 'package.json' }];
  return entries.map(([name, version]) => ({ name, version: String(version), resolvedRef: 'package.json' }));
}

function probeManifestDeps(workspace: string, language: string): ProbedDep[] {
  const candidates = MANIFEST_FILES[language.toLowerCase()] ?? [];
  const deps: ProbedDep[] = [];
  for (const file of candidates) {
    const abs = path.join(workspace, file);
    if (!fs.existsSync(abs)) continue;
    if (file === 'package.json') deps.push(...readPackageJsonDeps(abs));
    else deps.push({ name: `@manifest/${file}`, version: null, resolvedRef: file });
  }
  return deps.length > 0 ? deps : [{ name: `@toolchain/${language}`, version: null, resolvedRef: 'ambient' }];
}

async function insertDepsForLang(
  db: QueryDatabaseAdapter, ctx: PipelineStageContext, moduleId: string, deps: ProbedDep[],
): Promise<number> {
  let inserted = 0;
  for (const dep of deps) {
    const exists = await db.getAsync<{ c: number }>(
      `SELECT 1 AS c FROM dependency_resolution_snapshot WHERE snapshot_id = ? AND module_id = ? AND dep_name = ?`,
      [ctx.snapshotId, moduleId, dep.name],
    );
    if (exists) continue;
    await db.runAsync(
      `INSERT INTO dependency_resolution_snapshot (id, project_id, snapshot_id, module_id, repository_id, dep_name, dep_version, resolved_ref)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [randomUUID(), ctx.projectId, ctx.snapshotId, moduleId, ctx.repositoryId, dep.name, dep.version, dep.resolvedRef],
    );
    inserted++;
  }
  return inserted;
}

/** Stage E — Per-language manifest & toolchain probe → dependency_resolution_snapshot. */
export function createStageEHandlers(
  db: QueryDatabaseAdapter, state: SnapshotStageSharedState,
): Record<string, StageHandler> {
  const handlers: Record<string, StageHandler> = {};
  for (const lang of state.languages) {
    handlers[lang] = async (ctx) => {
      const deps = probeManifestDeps(state.workspace, lang);
      const inserted = await insertDepsForLang(db, ctx, state.defaultModuleId, deps);
      return { status: 'OK', detail: `${inserted} deps` };
    };
  }
  return handlers;
}

