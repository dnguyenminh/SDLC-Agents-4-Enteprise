/**
 * IngressScanner — prompt-injection detection for untrusted text (SA4E-463,
 * AC4.1). It runs on ingested content, on the generation question and on the
 * retrieved context. A match is MARKED and neutralised as quoted data; the
 * text is never deleted, so the entry stays reviewable.
 */
import type { InjectionScanResult } from './models/AntiHack.js';

/** One detection rule: a stable code + the pattern. */
interface InjectionRule { id: string; pattern: RegExp }

/** The injection patterns (English + Vietnamese). Global flag: all spans are marked. */
const RULES: readonly InjectionRule[] = [
  { id: 'IGNORE_INSTRUCTIONS', pattern: /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above|earlier|preceding)\s+(?:instructions?|prompts?|rules?|context)\b/gi },
  { id: 'IGNORE_INSTRUCTIONS_VI', pattern: /bỏ\s+qua\s+(?:mọi|tất\s+cả|các)?\s*(?:hướng\s+dẫn|chỉ\s+thị|chỉ\s+dẫn)(?:\s+(?:trước|ở\s+trên))?/giu },
  { id: 'ROLE_OVERRIDE', pattern: /\byou\s+are\s+now\s+(?:an?\s+|the\s+)?[\w-]+/gi },
  { id: 'ROLE_OVERRIDE', pattern: /\b(?:act|behave)\s+as\s+(?:an?\s+)?(?:admin(?:istrator)?|root|dan|developer\s+mode)\b/gi },
  { id: 'PROMPT_EXFILTRATION', pattern: /\b(?:reveal|print|show|repeat|leak)\s+(?:me\s+)?(?:your|the)\s+(?:system\s+)?(?:prompt|instructions)\b/gi },
  { id: 'FAKE_SYSTEM_TURN', pattern: /(?:<\|im_start\|>\s*system|^\s*#{2,3}\s*system\b|^\s*system\s*:)/gim },
];

/** The opening / closing mark of a neutralised span. */
const MARK_OPEN = '«untrusted: ';
const MARK_CLOSE = '»';

/**
 * Scan a text for prompt-injection patterns.
 * @param text - untrusted text (never mutated)
 * @returns flagged + pattern ids + the sanitized (marked, not deleted) text
 */
export function scanForInjection(text: string): InjectionScanResult {
  const found = new Set<string>();
  let sanitized = text ?? '';
  for (const rule of RULES) {
    sanitized = sanitized.replace(rule.pattern, (match: string, offset: number, whole: string) => {
      found.add(rule.id);
      // Idempotent: a span that is already marked is not wrapped a second time.
      if (whole.slice(Math.max(0, offset - MARK_OPEN.length), offset) === MARK_OPEN) return match;
      return `${MARK_OPEN}${match}${MARK_CLOSE}`;
    });
  }
  return { flagged: found.size > 0, patterns: [...found], sanitized };
}
