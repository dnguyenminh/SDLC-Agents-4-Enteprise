/**
 * SuspiciousContentDetector — the content side of SA4E-463 §4.2 (data poisoning):
 * "suspicious content (embedded credentials, scripts, tracking redirects) is
 * blocked + audited".
 *
 * PURE: it returns ingress SIGNAL codes, never content. The caller feeds them
 * to `TrustTierClassifier`, which turns any signal into `suspicious`/`block`;
 * `QuarantineService.hold` then writes the blocked row + its QUARANTINE audit.
 *
 * Scope: only NON-project sources (inline, upload, web, unknown) are scanned.
 * A project file inside the allowed root is trusted repository content: a doc
 * with an HTML `<script>` example must stay searchable, and its secrets are
 * still masked by the pre-embed gate (GovernedMasker).
 */
import { CredentialDetector } from '../masking/detectors/CredentialDetector.js';
import type { PatternType } from '../masking/models/MaskingTypes.js';
import type { TrustSourceKind } from './TrustTierClassifier.js';

/**
 * The credential types that are high-confidence secrets. The generic
 * `password=` pattern is excluded on purpose: prose such as "password: see
 * the vault" is not a leaked secret and must not block a document.
 */
const BLOCKING_CREDENTIALS: ReadonlySet<PatternType> = new Set<PatternType>(['api_key', 'jwt', 'private_key']);
/** A connection string is a secret only when it embeds `user:password@`. */
const CONNECTION_WITH_PASSWORD = /^[a-z]+:\/\/[^\s:/@]+:[^\s@]+@/i;
/** Executable script: a script tag, a `javascript:` URI or an inline event handler in a tag. */
const SCRIPT_PATTERNS: readonly RegExp[] = [
  /<script\b/i,
  /(?:href|src|action)\s*=\s*["']?\s*javascript:/i,
  /\]\(\s*javascript:/i,
  /<[a-z][^>]*\son(?:load|error|click|mouseover|focus)\s*=/i,
];
/** A redirect parameter whose value is another absolute URL (plain or percent-encoded). */
const TRACKING_REDIRECT = /[?&](?:url|u|redirect|redirect_uri|redirect_url|next|target|dest|destination|goto|continue)=(?:https?(?::|%3A)(?:\/\/|%2F%2F))/i;

/** One shared detector (the shipped detector is stateless). */
const credentials = new CredentialDetector();

/**
 * Detect suspicious content in an untrusted source.
 * @param text - the raw ingested text (never stored or returned)
 * @param sourceKind - where the text came from; project files are not scanned
 * @returns the signal codes (empty = nothing suspicious)
 */
export function detectSuspiciousContent(text: string, sourceKind: TrustSourceKind): string[] {
  if (sourceKind === 'project_file' || !text) return [];
  const signals = credentialSignals(text);
  if (SCRIPT_PATTERNS.some((pattern) => pattern.test(text))) signals.push('script-embedded');
  if (TRACKING_REDIRECT.test(text)) signals.push('tracking-redirect');
  return signals;
}

/** The distinct `credential-embedded:<type>` signals of the high-confidence findings. */
function credentialSignals(text: string): string[] {
  const types = new Set<string>();
  for (const finding of credentials.detect(text)) {
    const blocking = BLOCKING_CREDENTIALS.has(finding.type)
      || (finding.type === 'connection_string' && CONNECTION_WITH_PASSWORD.test(finding.match));
    if (blocking) types.add(`credential-embedded:${finding.type}`);
  }
  return [...types];
}
