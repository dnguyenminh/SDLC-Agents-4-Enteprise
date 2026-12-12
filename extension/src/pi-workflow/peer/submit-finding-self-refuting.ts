/**
 * SA4E-445 PHẦN 18 (`JJ13` part pulled up by `JJ32`) — the SELF-REFUTING
 * finding rejection.
 *
 * WHY
 * In the UAT session `b3132f4f` the worker submitted FOUR findings whose own
 * `root_cause` said *"correct Screenplay design, not a defect"* (`F-03..F-06`).
 * The host checked the QUOTE against the disk, found it, and ACCEPTED the
 * finding — the coordinator then published 4 self-refuted "verified bugs".
 *
 * A finding that denies itself is not a finding: it must be rejected at the
 * source (`submit_finding`), never stored and never reported.
 *
 * The phrases are the ones the task brief itself uses (`"unverified"`,
 * `"out of scope / design"`), so they are matched in a NARROW way: the
 * sentence must deny the DEFECT, not mention the word "design".
 */
import type { StructuredFindingInput } from './models/structured-finding.js';

/** The phrases that deny the defect itself. */
const SELF_REFUTING_RE =
  /\b(?:not\s+a\s+(?:defect|bug)|not\s+an?\s+(?:defect|bug)|by\s+design|intentional\s+by\s+design|correct\s+(?:[\w-]+\s+){0,3}design|intended\s+design|working\s+as\s+intended|as\s+designed)\b/i;

/** The fields that carry the claim (a denial in any of them refutes it). */
const CLAIM_FIELDS: ReadonlyArray<keyof StructuredFindingInput> = ['symptom', 'root_cause'];

/** The self-refuting phrase of a finding (undefined when it is a real claim). */
export function selfRefutingPhrase(input: StructuredFindingInput): string | undefined {
  for (const field of CLAIM_FIELDS) {
    const value = input[field];
    if (typeof value !== 'string') continue;
    const match = SELF_REFUTING_RE.exec(value);
    if (match) return match[0];
  }
  return undefined;
}

/**
 * Check that the finding does not refute ITSELF.
 * @returns the rejection reason, or undefined when the finding is a claim.
 */
export function checkNotSelfRefuting(input: StructuredFindingInput): string | undefined {
  const phrase = selfRefutingPhrase(input);
  if (!phrase) return undefined;
  return `REJECTED: the finding refutes itself ("${phrase}") — a finding that says the behaviour is NOT a defect is not a finding. Report only real defects, or state FINDINGS: 0.`;
}
