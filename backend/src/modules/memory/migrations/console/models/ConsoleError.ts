/**
 * SA4E-479 — ConsoleError: one error type with a code -> HTTP status table (TDD 6.3).
 * CLI guard codes (for example KB_CHUNK_PROD_NOT_ALLOWED) pass through unchanged.
 */

/** Console-owned error codes and their HTTP status. */
export const CONSOLE_ERROR_STATUS = {
  UNKNOWN_MIGRATION: 400,
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  CSRF_CHECK_FAILED: 403,
  PROD_UI_DISABLED: 403,
  IMPERSONATION_NOT_ALLOWED: 403,
  NOT_FOUND: 404,
  ROLLBACK_NOT_SUPPORTED: 405,
  PREREQUISITE_NOT_MET: 409,
  ENGINE_NOT_SUPPORTED: 409,
  JOB_RUNNING: 409,
  PLAN_EXPIRED: 409,
  PLAN_MISMATCH: 409,
  NOT_CANCELLABLE: 409,
  TRIGGER_UNAVAILABLE: 409,
  BACKUP_REQUIRED: 412,
  CONFIRMATION_MISMATCH: 412,
  CHECKSUM_MISMATCH: 422,
  RATE_LIMITED: 429,
  AUDIT_FAILED: 500,
  PLAN_FAILED: 500,
  INTERNAL: 500,
  TARGET_UNKNOWN: 503,
  LEDGER_UNREADABLE: 503,
  SETTING_UNREADABLE: 503,
} as const;

/** A console-owned error code. */
export type ConsoleErrorCode = keyof typeof CONSOLE_ERROR_STATUS;

/** HTTP status of CLI guard codes (the operator is refused, nothing is wrong server side). */
const CLI_CODE_STATUS = 403;

/** Typed refusal or failure raised by the console services. */
export class ConsoleError extends Error {
  /** @param code console code or a CLI guard code. */
  constructor(
    readonly code: ConsoleErrorCode | string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ConsoleError';
  }

  /** HTTP status for this error. */
  get status(): number {
    return (CONSOLE_ERROR_STATUS as Record<string, number>)[this.code] ?? CLI_CODE_STATUS;
  }

  /** The `{error, message, details}` body of FSD section 6. */
  toBody(): { error: string; message: string; details: Record<string, unknown> } {
    return { error: this.code, message: this.message, details: this.details };
  }
}
