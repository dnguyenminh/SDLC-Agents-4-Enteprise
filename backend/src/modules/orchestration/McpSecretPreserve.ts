/**
 * McpSecretPreserve — preserves persisted credentials when a PUT payload
 * echoes back the `***` redaction mask returned by GET read paths.
 *
 * Companion to McpEnvRedaction / McpSecretRedaction (SA4E-445 NEW-01 / NEW-09).
 */

import {
  REDACTED_SECRET_VALUE,
  redactMcpArgs,
  redactMcpUrl,
} from './McpSecretRedaction.js';

/** Secret-bearing fields that an MCP server config patch may carry. */
export interface McpSecretCarrierPatch {
  url?: string | null;
  args?: string[];
  env?: Record<string, string>;
  headers?: Record<string, string>;
}

const NAME_VALUE_ARG = /^([^=:]{1,64})([=:])(.*)$/s;

/** Restore `***` entries in a key/value map (env or headers) from the stored map. */
export function preserveRedactedMap(
  incoming?: Record<string, string> | null,
  existing?: Record<string, string> | null,
): Record<string, string> | undefined {
  if (incoming === undefined || incoming === null) return incoming ?? undefined;
  if (typeof incoming !== 'object' || Array.isArray(incoming)) return incoming;
  const prev = existing && typeof existing === 'object' ? existing : {};
  const merged: Record<string, string> = {};
  for (const [key, value] of Object.entries(incoming)) {
    const keepStored = value === REDACTED_SECRET_VALUE && Object.prototype.hasOwnProperty.call(prev, key);
    merged[key] = keepStored ? prev[key] : value;
  }
  return merged;
}

/** Restore the stored URL password only when host/user/path/query are identical. */
export function preserveRedactedUrl(
  incoming?: string | null,
  existing?: string | null,
): string | null | undefined {
  if (typeof incoming !== 'string' || typeof existing !== 'string') return incoming;
  if (incoming === redactMcpUrl(existing)) return existing;
  return incoming;
}

/** Build a lookup of inline `flag=value` / `flag:value` args from the stored list. */
function collectInlineArgValues(args: string[]): Map<string, string> {
  const map = new Map<string, string>();
  const redacted = redactMcpArgs(args);
  for (let i = 0; i < args.length; i++) {
    if (redacted[i] === args[i]) continue;
    const pair = NAME_VALUE_ARG.exec(args[i]);
    if (pair) map.set(`${pair[1].toLowerCase()}${pair[2]}`, args[i]);
  }
  return map;
}

/** Restore masked bare-flag values (`--token`, `***`) using the stored list. */
function collectBareFlagValues(args: string[]): Map<string, string> {
  const map = new Map<string, string>();
  const redacted = redactMcpArgs(args);
  for (let i = 1; i < args.length; i++) {
    if (redacted[i] === REDACTED_SECRET_VALUE && args[i] !== REDACTED_SECRET_VALUE) {
      map.set(args[i - 1].toLowerCase(), args[i]);
    }
  }
  return map;
}

/** Restore one masked arg element when the arg array length changed. */
function restoreArgElement(
  arg: string,
  prevArg: string | undefined,
  inlineMap: Map<string, string>,
  bareMap: Map<string, string>,
): string {
  if (arg === REDACTED_SECRET_VALUE && prevArg) {
    const stored = bareMap.get(prevArg.toLowerCase());
    if (stored !== undefined) return stored;
  }
  const pair = NAME_VALUE_ARG.exec(arg);
  if (pair && pair[3].includes(REDACTED_SECRET_VALUE)) {
    const stored = inlineMap.get(`${pair[1].toLowerCase()}${pair[2]}`);
    if (stored !== undefined) return stored;
  }
  return arg;
}

/** Restore masked credential values in CLI args from the stored list. */
export function preserveRedactedArgs(
  incoming?: string[] | null,
  existing?: string[] | null,
): string[] | undefined {
  if (!Array.isArray(incoming)) return incoming ?? undefined;
  if (!Array.isArray(existing) || existing.length === 0) return incoming;
  const redactedExisting = redactMcpArgs(existing);
  if (incoming.length === existing.length) {
    return incoming.map((arg, i) =>
      arg === redactedExisting[i] && redactedExisting[i] !== existing[i] ? existing[i] : arg,
    );
  }
  const inlineMap = collectInlineArgValues(existing);
  const bareMap = collectBareFlagValues(existing);
  return incoming.map((arg, i) => restoreArgElement(arg, i > 0 ? incoming[i - 1] : undefined, inlineMap, bareMap));
}

/** Return a copy of an update patch with `***` redaction masks restored from `existing`. */
export function preserveRedactedMcpSecrets<T extends McpSecretCarrierPatch>(
  incoming: T,
  existing: McpSecretCarrierPatch,
): T {
  const out: Record<string, unknown> = { ...(incoming as Record<string, unknown>) };
  if ('url' in incoming) out.url = preserveRedactedUrl(incoming.url, existing.url);
  if ('args' in incoming) out.args = preserveRedactedArgs(incoming.args, existing.args);
  if ('env' in incoming) out.env = preserveRedactedMap(incoming.env, existing.env);
  if ('headers' in incoming) out.headers = preserveRedactedMap(incoming.headers, existing.headers);
  return out as T;
}
