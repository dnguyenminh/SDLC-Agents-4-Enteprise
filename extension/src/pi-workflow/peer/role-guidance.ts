/**
 * B2 — renders the role-specialised "ROLE LENS" block that replaces the single
 * guidance every worker used to receive (so a security worker and a QA worker
 * no longer get the same generic instructions).
 */
import { GENERIC_ROLE_GUIDANCE, ROLE_GUIDANCE } from './role-guidance-data.js';
import type { RoleGuidance } from './models/role-guidance.js';

/**
 * Shared footer: ONE visible one-line reason per tool call.
 *
 * SA4E-445 Vòng 2.5 — the "verified-only findings" rule was DE-DUPLICATED out
 * of this footer: `WORKER_REPORT_FORMAT` (appended to EVERY worker brief, in
 * the SAME prompt) already states it — "Every finding MUST cite a file you
 * ACTUALLY read with a tool this session; mark anything you could not read as
 * 'unverified'". Saying it twice cost 101 chars of the PINNED 16K leaf
 * budget (blueprint PHẦN 6 / Z1 — `systemPrompt + tools + user#1` ≤ 8.400
 * chars) and the repetition itself buys the 16K model nothing.
 */
export const ROLE_GUIDANCE_FOOTER =
  'Before each tool call write ONE short sentence: what you look for and why.';

/** Guidance for a role; unknown roles fall back to the generic (bug review) lens. */
export function getRoleGuidance(role: string): RoleGuidance {
  return ROLE_GUIDANCE[role] ?? GENERIC_ROLE_GUIDANCE;
}

/**
 * Build the guidance block for one role.
 *
 * SA4E-445 FIX: `toolPolicyFollows` drops the "Read first: …" sentence when
 * the brief carries the MANDATORY TOOL ORDER right after this block — the two
 * said the same thing twice (~380 chars per worker prompt).
 *
 * @param role - Agent role id, e.g. `security-agent`
 * @param opts - `toolPolicyFollows`: the tool order is rendered separately
 * @returns Text with: problems to find, files to read first, validity criteria
 */
export function buildRoleGuidanceBlock(role: string, opts?: { toolPolicyFollows?: boolean }): string {
  const g = getRoleGuidance(role);
  const readFirst = opts?.toolPolicyFollows ? '' : `Read first: ${g.readFirst}. `;
  return (
    `ROLE LENS (${role}) — Find: ${g.find}. ` +
    readFirst +
    `A finding is valid only if ${g.validFinding}. ` +
    ROLE_GUIDANCE_FOOTER
  );
}
