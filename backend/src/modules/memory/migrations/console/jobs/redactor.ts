/**
 * SA4E-479 — log redactor of the job log (TDD 5, BR-10): connection-string credentials,
 * `password=…` pairs, JSON password fields and PGPASSWORD values never reach the log tail.
 */

/** `scheme://user:pass@` -> `scheme://***:***@` (postgres://, postgresql://, any URL). */
const URL_CREDENTIALS = /([a-z][a-z0-9+.-]*:\/\/)([^:/\s@]+):([^@\s]*)@/gi;
/** `password=secret` / `password: secret` (key=value styles, libpq conninfo). */
const PASSWORD_PAIR = /\b(password|passwd|pwd)\s*[=:]\s*("[^"]*"|'[^']*'|[^\s,;&]+)/gi;
/** `"password":"secret"` (JSON). */
const JSON_PASSWORD = /("(?:password|passwd|pwd)"\s*:\s*)"(?:[^"\\]|\\.)*"/gi;
/** `PGPASSWORD=secret` / `PGPASSWORD secret`. */
const PGPASSWORD = /\bPGPASSWORD\b(\s*[=:]?\s*)("[^"]*"|'[^']*'|[^\s,;&]+)/g;

/** Remove secrets from one log line. */
export function redactSecrets(line: string): string {
  return line
    .replace(URL_CREDENTIALS, '$1***:***@')
    .replace(JSON_PASSWORD, '$1"***"')
    .replace(PGPASSWORD, 'PGPASSWORD$1***')
    .replace(PASSWORD_PAIR, '$1=***');
}
