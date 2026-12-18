/**
 * Refusal plumbing for the controlled chunk migration CLI.
 *
 * SA4E-460 / C2: a guard refusal always emits one machine-readable code,
 * writes nothing, and exits with code 2.
 */

export class RefusalError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'RefusalError';
    this.code = code;
    this.details = details;
  }
}

export function refuse(error) {
  const code = error?.code ?? 'KB_CHUNK_REFUSED';
  const message = error?.message ?? 'The chunk migration was refused.';
  console.error(`[kb-chunk] ${code}: ${message}`);
  process.exit(2);
}
