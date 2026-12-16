/**
 * SA4E-445 — the budget gate's VIEW of the project context files.
 *
 * Root cause it closes: the gate measured the RAW `loadProjectContextFiles`
 * output while the host SENDS a reduced form of the same files
 * (`composeAgentsFiles` → compress → cap → preflight trim). A 7.2K-token
 * AGENTS.md was therefore measured as 7.2K although the host sends ~2K, so a
 * 16K coordinator was falsely throttled / rejected (UAT 23:00).
 *
 * Policy — one source of truth with the real prompt path:
 *  - BASE AGENTS FILES (AGENTS.md / AGENTS.override.md / CLAUDE.md family) are
 *    reducible bulk: the host compresses them (when compression is on) and
 *    caps them at EVERY tier (proportional, SA4E-454 dot 8.4) → the gate
 *    measures the SAME reduced form.
 *  - ANY OTHER context file is measured RAW: the host does not reduce it, so
 *    it must stay visible to the gate (SA4E-355 fail-safe BR-09 — the gate
 *    still escalates and REJECTs an oversized static context).
 */
import { compressPrompt } from '../../pi-agent/prompt-compressor.js';
import { capBaseAgentsFiles, isBaseAgentsFile } from './agents-files-cap.js';

export interface GateContextFile {
  path: string;
  content: string;
}

export interface GateContextInput {
  /** Raw project context files (worker slice already applied). */
  files: ReadonlyArray<GateContextFile>;
  /**
   * SA4E-454 dot 8.4: kept for call-site compatibility — the cap no longer
   * depends on the tier (the real path caps EVERY window, proportional).
   */
  tierSmall: boolean;
  /** Cap budget for the base agents files (computeMaxBaseAgentsTokens). */
  maxBaseAgentsTokens: number;
  /** Provisional compression flag from governance (the host compresses too). */
  shouldCompress: boolean;
}

/** Builds the gate's view of the context files (base agents files reduced). */
export function buildGateContextFiles(input: GateContextInput): GateContextFile[] {
  const baseIdx = input.files
    .map((f, i) => (isBaseAgentsFile(f.path) ? i : -1))
    .filter((i) => i >= 0);
  if (baseIdx.length === 0) return [...input.files];
  const reduced = reduceBaseAgents(baseIdx.map((i) => input.files[i]), input);
  const out = [...input.files];
  baseIdx.forEach((fileIdx, k) => { out[fileIdx] = reduced[k]; });
  return out;
}

/** Compresses (when on) and caps the base agents files — same order as the real path. */
function reduceBaseAgents(
  base: ReadonlyArray<GateContextFile>,
  input: GateContextInput,
): GateContextFile[] {
  const compressed = input.shouldCompress
    ? base.map((f) => ({ ...f, content: compressPrompt(f.content) }))
    : [...base];
  // SA4E-454 dot 8.4: the cap runs at EVERY tier (mirror applyBaseAgentsCap —
  // the old `!tierSmall` bypass let a 32K coordinator carry a 28K-char
  // AGENTS.md: L4 system = 68% of the window, dogfood 2026-12-16). At 128K+
  // the proportional cap ≥ the real file size ⇒ automatic no-op.
  return capBaseAgentsFiles(compressed, input.maxBaseAgentsTokens);
}
