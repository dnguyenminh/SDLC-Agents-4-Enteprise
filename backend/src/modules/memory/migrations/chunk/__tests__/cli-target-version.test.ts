/**
 * SA4E-461 Wave 2 UT — the target-version selector of the chunk CLI
 * (TDD §4.1, DPG §4.1). PURE logic: default 10, explicit 20, refusal else.
 */
import { describe, it, expect } from 'vitest';
import {
  resolveTargetVersion, VERSION_10, VERSION_20,
  VERSION_10_NAME, VERSION_20_NAME, TARGET_VERSION_ENV_VAR,
} from '../cli-target-version.js';

describe('SA4E-461 UT — cli-target-version (KB_CHUNK_TARGET_VERSION)', () => {
  it('defaults to version 10 when the env var is unset or empty', () => {
    expect(resolveTargetVersion({})).toMatchObject({ ok: true, version: VERSION_10, name: VERSION_10_NAME });
    expect(resolveTargetVersion({ [TARGET_VERSION_ENV_VAR]: '' })).toMatchObject({ ok: true, version: VERSION_10 });
    expect(resolveTargetVersion({ [TARGET_VERSION_ENV_VAR]: '  ' })).toMatchObject({ ok: true, version: VERSION_10 });
  });

  it('selects version 20 (add_knowledge_chunk_project_id)', () => {
    expect(resolveTargetVersion({ [TARGET_VERSION_ENV_VAR]: '20' })).toMatchObject({
      ok: true, version: VERSION_20, name: VERSION_20_NAME,
    });
  });

  it('selects version 10 explicitly', () => {
    expect(resolveTargetVersion({ [TARGET_VERSION_ENV_VAR]: '10' })).toMatchObject({
      ok: true, version: VERSION_10, name: VERSION_10_NAME,
    });
  });

  it('trims the value before resolving', () => {
    expect(resolveTargetVersion({ [TARGET_VERSION_ENV_VAR]: ' 20 ' })).toMatchObject({ ok: true, version: VERSION_20 });
  });

  it('refuses an unknown version with KB_CHUNK_TARGET_VERSION_INVALID', () => {
    const result = resolveTargetVersion({ [TARGET_VERSION_ENV_VAR]: '11' });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('KB_CHUNK_TARGET_VERSION_INVALID');
    expect(result.version).toBeNull();
  });
});
