/**
 * Fact verdicts (SA4E-445 B3).
 *
 * Port of the verdict half of TokenEconomizer
 * `tokeneconomizer/microskills/envfacts.py`: what ONE session says about a
 * fact that already exists.
 *
 *   confirm    — the waste the fact describes happened again.
 *   contradict — the fact no longer holds (the failing form now works, the
 *                host now answers, the tool now runs).
 *   null       — the session said nothing about the fact.
 *
 * Split from `env-facts.ts` because proposing a fact and judging a fact are
 * two different responsibilities.
 */
import { FORM_ERRORS, NETWORK_ERRORS, formFailed, formWorked } from './observe.js';
import type { FactVerdict } from './models.js';
import type { SessionEvidence } from './env-facts.js';

/**
 * The verdict of one session about one existing fact.
 * `null` means the session said nothing about the fact.
 */
export function verdictFor(
  family: string,
  params: Record<string, unknown>,
  evidence: SessionEvidence,
): FactVerdict {
  if (family === 'form_repair') return formRepairVerdict(params, evidence);
  if (family === 'boundary') return boundaryVerdict(params, evidence);
  if (family === 'empty_probe') return emptyProbeVerdict(params, evidence);
  if (family === 'env_value') return envValueVerdict(params, evidence);
  if (family === 'absent_tool') return absentToolVerdict(params, evidence);
  return null;
}

/** The failing form worked this time → the fact is contradicted. */
function formRepairVerdict(params: Record<string, unknown>, evidence: SessionEvidence): FactVerdict {
  const failing = params.a as string;
  const hits = evidence.observations.filter((o) => o.form === failing);
  if (!hits.length) return null;
  if (hits.some((o) => formWorked(o))) return 'contradict';
  if (hits.some((o) => formFailed(o))) return 'confirm';
  return null;
}

/** A fetch to a listed host succeeded → the fact is contradicted. */
function boundaryVerdict(params: Record<string, unknown>, evidence: SessionEvidence): FactVerdict {
  const hosts = Object.keys((params.hosts as Record<string, number>) ?? {});
  const hits = evidence.observations.filter((o) => o.hosts.some((h) => hosts.includes(h)));
  if (!hits.length) return null;
  if (hits.some((o) => o.outcome === 'ran')) return 'contradict';
  if (hits.some((o) => NETWORK_ERRORS.has(o.outcome as never))) return 'confirm';
  return null;
}

/** A probe of that kind returned something → the fact is contradicted (hard). */
function emptyProbeVerdict(params: Record<string, unknown>, evidence: SessionEvidence): FactVerdict {
  const kind = params.kind as string;
  const probes = evidence.observations.filter((o) => o.probe === kind);
  if (!probes.length) return null;
  if (probes.some((o) => o.loaded)) return 'contradict';
  return 'confirm';
}

/** The value failed again → the fact is contradicted. */
function envValueVerdict(params: Record<string, unknown>, evidence: SessionEvidence): FactVerdict {
  const name = params.var as string;
  const hits = evidence.observations.filter((o) => o.envSet[name]);
  if (!hits.length) return null;
  if (hits.some((o) => o.outcome === 'ran')) return 'confirm';
  if (hits.some((o) => FORM_ERRORS.has(o.outcome as never))) return 'contradict';
  return null;
}

/** The tool ran → the fact is contradicted. */
function absentToolVerdict(params: Record<string, unknown>, evidence: SessionEvidence): FactVerdict {
  const tool = params.tool as string;
  const hits = evidence.observations.filter((o) => o.head === tool || o.notFound === tool);
  if (!hits.length) return null;
  if (hits.some((o) => o.outcome === 'ran')) return 'contradict';
  if (hits.some((o) => o.outcome === 'command_missing')) return 'confirm';
  return null;
}
