/**
 * SA4E-461 FIX-461-02 (SEC-461-02 / SEC-461-08 MAJOR) — deep strip of reserved
 * scope keys at EVERY nesting level (object + array), with cycle guard + depth cap.
 *
 * Vectors: TS-3 (nested __projectId), TS-4 (nested _projectContext), TS-7
 * (adversarial nesting robustness). B-16: the injected VALUE is never logged.
 */
import { describe, it, expect, vi } from 'vitest';
import { stripReservedKeys } from '../tools-scope.js';
import { SCOPE_SECURITY_EVENTS } from '../../../shared/scope-security-codes.js';

const RESERVED = ['__projectId', '__userId', '__workspaceRoot', '_projectContext'];

describe('stripReservedKeys — deep recursive strip (FIX-461-02)', () => {
  it('strips all reserved keys at the top level', () => {
    const args: Record<string, unknown> = {
      query: 'x', __projectId: 'A', __userId: 'u', __workspaceRoot: '/r', _projectContext: { projectId: 'A' },
    };
    stripReservedKeys(args);
    expect(args.query).toBe('x');
    for (const k of RESERVED) expect(k in args).toBe(false);
  });

  // TS-3: nested __projectId inside execute_dynamic_tool `arguments` is stripped.
  it('TS-3: strips a reserved key nested in an object', () => {
    const args: any = { toolName: 'mem_search', arguments: { query: 'q', __projectId: 'B' } };
    stripReservedKeys(args);
    expect(args.arguments.__projectId).toBeUndefined();
    expect(args.arguments.query).toBe('q');
  });

  // TS-4: nested _projectContext (the memory-decorator carrier) is stripped.
  it('TS-4: strips a nested _projectContext object', () => {
    const args: any = { arguments: { query: 'q', _projectContext: { projectId: 'B', userId: 'x' } } };
    stripReservedKeys(args);
    expect(args.arguments._projectContext).toBeUndefined();
  });

  it('strips reserved keys nested inside arrays', () => {
    const args: any = { arguments: { list: [{ ok: 1 }, { __projectId: 'B', _projectContext: { projectId: 'B' } }] } };
    stripReservedKeys(args);
    expect(args.arguments.list[0].ok).toBe(1);
    expect(args.arguments.list[1].__projectId).toBeUndefined();
    expect(args.arguments.list[1]._projectContext).toBeUndefined();
  });

  it('strips deeply nested (multi-level) reserved keys', () => {
    const args: any = { a: { b: { c: { d: { __userId: 'attacker', query: 'keep' } } } } };
    stripReservedKeys(args);
    expect(args.a.b.c.d.__userId).toBeUndefined();
    expect(args.a.b.c.d.query).toBe('keep');
  });

  // TS-7: adversarial nesting beyond the depth cap must NOT stack-overflow.
  it('TS-7: terminates on very deep nesting (depth > cap) without overflow', () => {
    const root: any = { __projectId: 'top' };
    let cur = root;
    for (let i = 0; i < 50; i++) { cur.child = {}; cur = cur.child; }
    cur.__projectId = 'deep';
    expect(() => stripReservedKeys(root)).not.toThrow();
    expect(root.__projectId).toBeUndefined(); // top-level always stripped
  });

  // TS-7: cyclic object graphs must NOT loop forever (WeakSet cycle guard).
  it('TS-7: terminates on a cyclic object graph', () => {
    const args: any = { query: 'q', __projectId: 'A' };
    args.self = args;                 // direct cycle
    args.nested = { back: args };     // indirect cycle
    expect(() => stripReservedKeys(args)).not.toThrow();
    expect(args.__projectId).toBeUndefined();
    expect(args.query).toBe('q');
  });

  it('logs SCOPE_INJECTION_STRIPPED with key/path/tool but NEVER the value (B-16)', () => {
    const warn = vi.fn();
    const logger = { warn } as any;
    const args: any = { arguments: { __projectId: 'secret-proj-B' } };
    stripReservedKeys(args, logger, 'mem_search');
    expect(warn).toHaveBeenCalledTimes(1);
    const [obj, msg] = warn.mock.calls[0];
    expect(msg).toBe(SCOPE_SECURITY_EVENTS.SCOPE_INJECTION_STRIPPED);
    expect(obj).toMatchObject({ key: '__projectId', tool_name: 'mem_search' });
    // The injected value must not appear anywhere in the logged attribution.
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-proj-B');
  });

  it('is a no-op (does not throw) when no logger is supplied', () => {
    const args: any = { __projectId: 'A', query: 'q' };
    expect(() => stripReservedKeys(args)).not.toThrow();
    expect(args.__projectId).toBeUndefined();
  });

  it('leaves non-reserved keys untouched at every level', () => {
    const args: any = { query: 'q', arguments: { foo: 'bar', n: 1 }, list: [1, 2, 3] };
    stripReservedKeys(args);
    expect(args).toEqual({ query: 'q', arguments: { foo: 'bar', n: 1 }, list: [1, 2, 3] });
  });
});
