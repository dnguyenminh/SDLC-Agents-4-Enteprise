/**
 * B2 — model for role-specialised worker guidance.
 * Each role states what to find, what to read first, and what makes a finding valid.
 */
import { z } from 'zod';

/** Guidance for one agent role. */
export interface RoleGuidance {
  role: string;
  /** The kinds of problems this role looks for. */
  find: string;
  /** File types / locations to read first. */
  readFirst: string;
  /** Criteria a finding must meet to be reported. */
  validFinding: string;
}

/** Runtime validation for guidance entries (top-level, reusable). */
export const RoleGuidanceSchema = z.object({
  role: z.string().min(1),
  find: z.string().min(1),
  readFirst: z.string().min(1),
  validFinding: z.string().min(1),
});
