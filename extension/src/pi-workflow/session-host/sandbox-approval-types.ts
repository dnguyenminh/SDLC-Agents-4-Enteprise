/**
 * The answer scopes of the in-chat `sandbox_exec` approval card and the
 * persistent store of the "workspace" / "all workspaces" allowances.
 */

/** One answer of the approval card. */
export type SandboxApprovalScope = 'once' | 'session' | 'workspace' | 'global' | 'deny';

/** Every valid scope (webview input is validated against it). */
export const SANDBOX_APPROVAL_SCOPES: readonly SandboxApprovalScope[] = ['once', 'session', 'workspace', 'global', 'deny'];

/** The scopes that survive the session (persisted by the store). */
export type PersistentApprovalScope = 'workspace' | 'global';

/**
 * Persistent allowances, keyed by `executable + flag` (e.g. "node -e") — an
 * allowance of `node -e` never allows `python -c`.
 */
export interface SandboxApprovalStore {
  /** The persistent scope that already allows `key`, if any. */
  allowedScope(key: string): PersistentApprovalScope | undefined;
  /** Persist `key` for `scope`. */
  remember(key: string, scope: PersistentApprovalScope): Promise<void>;
  /** The persistent scope that explicitly denies `key`, if any. */
  deniedScope?(key: string): PersistentApprovalScope | undefined;
  /** Persist an explicit deny rule for `key` in `scope`. */
  rememberDeny?(key: string, scope: PersistentApprovalScope): Promise<void>;
}

/** Narrow raw webview input to a scope (anything unknown ⇒ "deny", fail-closed). */
export function toApprovalScope(raw: unknown, decision?: string): SandboxApprovalScope {
  if (typeof raw === 'string' && (SANDBOX_APPROVAL_SCOPES as readonly string[]).includes(raw)) return raw as SandboxApprovalScope;
  // An old webview without scopes: "approve" = once, anything else = deny.
  return decision === 'approve' ? 'once' : 'deny';
}
