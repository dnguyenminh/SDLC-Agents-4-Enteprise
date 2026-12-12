/**
 * McpConfigService-error — the HTTP-mapped validation error of the MCP config
 * service. Extracted from ./McpConfigService.ts (line limit) and re-exported
 * there, so the existing import path stays backward-compatible.
 */

import type { ValidationError } from './McpConfigService-types.js';

/** An MCP configuration error that maps directly to an HTTP status code. */
export class ConfigError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly validationErrors?: ValidationError[]
  ) {
    super(message);
    this.name = 'ConfigError';
  }
}
