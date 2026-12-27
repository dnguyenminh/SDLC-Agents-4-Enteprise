/**
 * SA4E-445 fix #4 — SHA-256 cached LLM digest for agent personas — LLM prompt & call.
 */
import { debugLog } from '../../debug-logger.js';
import { PEERBUS_BLOCK_START, PEERBUS_BLOCK_END, HARD_CONSTRAINT_PATTERNS } from './agent-persona-digest-types.js';

/** Strip the PEERBUS-GUIDANCE block from agent file content. */
export function stripPeerbusGuidance(content: string): string {
  const start = content.indexOf('<!-- SA4E-385:PEERBUS-GUIDANCE:BEGIN -->');
  if (start === -1) return content;
  const end = content.indexOf('<!-- SA4E-385:PEERBUS-GUIDANCE:END -->', start);
  if (end === -1) return content;
  return content.slice(0, start) + content.slice(end + '<!-- SA4E-385:PEERBUS-GUIDANCE:END -->'.length);
}

/** Extract hard constraint lines (MUST, NEVER, ⛔, MANDATORY). */
export function extractHardConstraints(content: string): string[] {
  const lines = content.split('\n');
  const constraints: string[] = [];
  const HARD_CONSTRAINT_PATTERNS = [
    /\bMUST\b/i,
    /\bNEVER\b/i,
    /\bMANDATORY\b/i,
    /⛔/,
  ];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    for (const pattern of HARD_CONSTRAINT_PATTERNS) {
      if (pattern.test(trimmed)) {
        constraints.push(trimmed);
        break;
      }
    }
  }
  return constraints;
}

/** Build the LLM prompt for digesting an agent persona. */
export function buildDigestPrompt(role: string, content: string): string {
  return `Extract a concise digest of this agent definition for internal routing.

ROLE: ${role}

CONTENT:
${content}

OUTPUT FORMAT (markdown):
## Identity
<one sentence: what this agent IS>

## Scope & Responsibilities
<bullet list of what this agent OWNS>

## Outputs
<bullet list of documents/artifacts this agent PRODUCES>

## Mandatory KB-First / Tool Rules
<bullet list of required KB-first / tool-usage / dynamic-tool rules>

## Cannot Do
<bullet list of what this agent MUST NOT do (from the file)>`;
}

/** Call LLM to generate digest with real Promise.race timeout and cleanup. */
export async function callLlmForDigest(
  prompt: string,
  provider?: (prompt: string, signal?: AbortSignal) => Promise<string>,
  timeoutMs = 30_000,
): Promise<string | null> {
  if (!provider) return null;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(null);
      }, timeoutMs);
    });
    return await Promise.race([provider(prompt, controller.signal), timeoutPromise]);
  } catch (err) {
    debugLog(`[agent-persona-digest] LLM call failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}