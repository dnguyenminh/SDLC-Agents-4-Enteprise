/**
 * SA4E-479 FEAT-003 — error mapping of the Migrations routes (TDD 6.3, 12).
 * Every client-visible failure is `{ error: "<CODE>", message, details }`; ConsoleError maps
 * through its ONE status table; unknown errors are logged and sanitised (no stack, no secrets).
 */
import type { Logger } from 'pino';
import { z } from 'zod';
import { ConsoleError } from '../../../modules/memory/migrations/console/models/ConsoleError.js';

/** Headers of every console response (TDD 11: `Cache-Control: no-store`). */
export const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

/** The `{error, message, details}` body of FSD section 6 as a Response. */
export function errorResponse(code: string, message: string, status: number, details: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ error: code, message, details }), {
    status, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS },
  });
}

/** A 404 with the standard body (no ConsoleError code exists for a missing job). */
export function notFoundResponse(what: string): Response {
  return errorResponse('NOT_FOUND', `${what} not found`, 404);
}

/** A JSON success response with the no-store header. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', ...NO_STORE_HEADERS },
  });
}

/** Zod issues reduced to `{path, message}` (the message is authored, never a raw dump). */
function zodDetails(err: z.ZodError): Record<string, unknown> {
  return { issues: err.issues.slice(0, 10).map((i) => ({ path: i.path.join('.'), message: i.message })) };
}

/**
 * Map any thrown value to the client error response.
 * ConsoleError -> its table; ZodError -> VALIDATION_FAILED 400; anything else -> INTERNAL 500
 * (the original is logged server-side only — stack traces never reach the client, TDD 11).
 */
export function toErrorResponse(err: unknown, logger: Logger): Response {
  if (err instanceof ConsoleError) return errorResponse(err.code, err.message, err.status, err.details);
  if (err instanceof z.ZodError) return errorResponse('VALIDATION_FAILED', 'request body failed validation', 400, zodDetails(err));
  logger.error({ err }, 'migrations console: unhandled error');
  return errorResponse('INTERNAL', 'internal server error', 500);
}

/** Parse a zod schema or throw a VALIDATION_FAILED ConsoleError carrying the issues. */
export function parseOrThrow<T>(schema: { safeParse(value: unknown): { success: boolean; data?: T; error?: z.ZodError } }, value: unknown): T {
  const res = schema.safeParse(value);
  if (!res.success || res.data === undefined) {
    throw new ConsoleError('VALIDATION_FAILED', 'request failed validation', res.error ? zodDetails(res.error) : {});
  }
  return res.data;
}

/**
 * Validate a response body before sending it (TDD 6.2: a sanitiser bug cannot leak fields).
 * A failure is a server-side defect: INTERNAL 500, nothing is sent.
 */
export function validatedBody<T>(schema: { safeParse(value: unknown): { success: boolean; data?: T } }, body: unknown): T {
  const res = schema.safeParse(body);
  if (!res.success || res.data === undefined) {
    throw new ConsoleError('INTERNAL', 'response failed validation');
  }
  return res.data;
}

/** Parse a JSON body, or throw VALIDATION_FAILED when it is absent or malformed. */
export async function jsonBodyOrThrow(c: { req: { json(): Promise<unknown> } }): Promise<unknown> {
  const body = await c.req.json().catch(() => null);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ConsoleError('VALIDATION_FAILED', 'a JSON object body is required');
  }
  return body;
}