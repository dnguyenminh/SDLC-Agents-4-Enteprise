/**
 * Group C (design-c §3, §6.1): cached per-role responsibility summary extracted from the agent file
 * (`.code-intel/agents/{role}.md`). A missing or invalid file yields a generic fallback built from
 * ROLE_KEYWORDS alone (logged once per role+reason). Never throws.
 */
import * as fs from 'node:fs';
import { debugLog } from '../../debug-logger.js';
import { agentFileCandidates, findAgentFile, parsePersonaFromContent, type AgentPersonaInfo } from './agent-persona.js';
import { AgentFileFrontmatterSchema, type LoadedProfile } from './models/responsibility-profile.js';
import { ROLE_KEYWORDS } from './models/role-keywords.js';
import { keywordTokens } from './task-normalizer.js';

const CACHE_MAX = 64;
const SUMMARY_MAX = 240;
const ADVERTISE_PHRASE_MAX_TOKENS = 3;
interface CacheItem { file: string | undefined; mtimeMs: number; profile: LoadedProfile }
const cache = new Map<string, CacheItem>();
const logged = new Set<string>();

/** Lower-cases and gives a bare name the `-agent` suffix when a matching agent exists. */
export function normalizeRole(raw: string, workspaceRoot?: string): string {
  const r = raw.trim().toLowerCase();
  if (!r || r.endsWith('-agent')) return r;
  const suffixed = `${r}-agent`;
  return ROLE_KEYWORDS[suffixed] || (workspaceRoot && findAgentFile(workspaceRoot, suffixed)) ? suffixed : r;
}

/** Profile key of a registry identity: `activeAgentId` first, then `role`. */
export function profileKey(identity: { activeAgentId?: string; role?: string; workspaceRoot?: string }): string {
  return normalizeRole(identity.activeAgentId || identity.role || '', identity.workspaceRoot);
}

function logOnce(role: string, reason: string): void {
  const k = `${role}|${reason}`;
  if (logged.has(k)) return;
  logged.add(k);
  debugLog(`[role-profiles] ${role || '(empty)'}: ${reason}; using fallback profile`);
}

/** Phrases after "Ask me for:" split on commas and trimmed. */
function advertisePhrases(advertise: string | undefined): string[] {
  const m = advertise?.split(/ask me for:/i)[1];
  return m ? m.split(/[,.]/).map((s) => s.trim()).filter(Boolean) : [];
}

/** The `outputDoc` stem only for `BRD.md`-style names; snake_case names add noise and are ignored. */
function outputDocStem(doc: string | undefined): string[] {
  return doc && /^[A-Z]{2,5}\.md$/.test(doc) ? [doc.replace(/\.md$/, '').toLowerCase()] : [];
}

function collectDoes(p: AgentPersonaInfo | undefined, role: string): string[] {
  const adv = advertisePhrases(p?.advertise).filter((s) => keywordTokens(s).length <= ADVERTISE_PHRASE_MAX_TOKENS);
  const raw = [...(p?.capabilities ?? []), ...adv, ...(p?.label ? [p.label] : []), ...outputDocStem(p?.outputDoc), ...(ROLE_KEYWORDS[role]?.does ?? [])];
  return raw.filter((s, i) => raw.indexOf(s) === i).slice(0, 60);
}

function summaryOf(does: string[], doesNot: string[], cannotExecute: boolean): string {
  const not = [...doesNot, ...(cannotExecute ? ['run commands'] : [])];
  const text = `Does: ${does.slice(0, 6).join(', ')}.${not.length ? ` Does NOT: ${not.join(', ')}.` : ''}`;
  return text.slice(0, SUMMARY_MAX);
}

/** Builds a profile from an (optional) parsed agent file plus ROLE_KEYWORDS. */
export function buildProfile(role: string, persona: AgentPersonaInfo | undefined): LoadedProfile {
  const kw = ROLE_KEYWORDS[role];
  const does = collectDoes(persona, role);
  const doesNot = [...(kw?.doesNot ?? [])];
  const cannotExecute = kw?.cannotExecute === true;
  return {
    role: role || 'unknown', source: persona ? 'file' : 'fallback', does, doesNot, cannotExecute,
    summary: summaryOf(does, doesNot, cannotExecute),
    doesTokens: does.map(keywordTokens).filter((t) => t.length > 0),
    doesNotTokens: doesNot.map(keywordTokens).filter((t) => t.length > 0),
  };
}

/** Parses an agent file's content; undefined (with a one-time log) when it fails validation. */
export function parseResponsibilityProfile(role: string, content: string): LoadedProfile | undefined {
  const persona = parsePersonaFromContent(role, content);
  const ok = AgentFileFrontmatterSchema.safeParse(persona);
  if (!ok.success) { logOnce(role, 'agent file failed validation'); return undefined; }
  return buildProfile(role, persona);
}

function readFresh(workspaceRoot: string, role: string, file: string | undefined, mtimeMs: number): LoadedProfile {
  let profile: LoadedProfile | undefined;
  try {
    profile = file ? parseResponsibilityProfile(role, fs.readFileSync(file, 'utf8')) : undefined;
  } catch (err) {
    logOnce(role, `agent file unreadable (${(err as { code?: string }).code ?? 'error'})`);
  }
  if (!file) logOnce(role, 'no agent file');
  const result = profile ?? buildProfile(role, undefined);
  cache.set(`${workspaceRoot}|${role}`, { file, mtimeMs, profile: result });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
  return result;
}

/** Synchronous, mtime-cached profile loader. */
export function loadResponsibilityProfile(workspaceRoot: string, role: string): LoadedProfile {
  const file = role && workspaceRoot ? findAgentFile(workspaceRoot, role) : undefined;
  let mtimeMs = -1;
  try { if (file) mtimeMs = fs.statSync(file).mtimeMs; } catch (err) { logOnce(role, `stat failed (${(err as { code?: string }).code ?? 'error'})`); }
  const hit = cache.get(`${workspaceRoot}|${role}`);
  if (hit && hit.file === file && hit.mtimeMs === mtimeMs) return hit.profile;
  return readFresh(workspaceRoot, role, file, mtimeMs);
}

/** Candidate paths (exported for tests). */
export const profileCandidates = agentFileCandidates;

export function clearProfileCache(): void {
  cache.clear();
  logged.clear();
}
