/**
 * SA4E-454 — the fail-open reader of the Harness v2 settings + the manifest.
 *
 * The settings must be readable OUTSIDE the VS Code host (tests, headless,
 * the non-VSCode runtime) ⇒ the reader NEVER imports `vscode` at the top
 * level and degrades to the documented DEFAULT on ANY problem.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DEFAULT_AUTO_DELEGATE_MODE,
  DEFAULT_THINKING_CAP_CHARS,
  DEFAULT_VERIFICATION_MODE,
  getAutoDelegateMode,
  getThinkingCapChars,
  getVerificationMode,
  normalizeAutoDelegateMode,
  normalizeThinkingCapChars,
  normalizeVerificationMode,
  readHarnessSettings,
} from '../harness-settings.js';

/** The `contributes.configuration.properties` of the extension manifest. */
function manifestProperties(): Record<string, Record<string, unknown>> {
  const manifestPath = path.resolve(__dirname, '../../../package.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  return manifest.contributes.configuration.properties;
}

describe('SA4E-454 harness-settings — the normalisation (fail-open)', () => {
  it('the auto-delegation mode accepts the three documented values', () => {
    expect(normalizeAutoDelegateMode('auto')).toBe('auto');
    expect(normalizeAutoDelegateMode('always')).toBe('always');
    expect(normalizeAutoDelegateMode('off')).toBe('off');
  });

  it('an unknown / missing auto-delegation mode ⇒ the default `auto`', () => {
    expect(normalizeAutoDelegateMode('bogus')).toBe(DEFAULT_AUTO_DELEGATE_MODE);
    expect(normalizeAutoDelegateMode(undefined)).toBe(DEFAULT_AUTO_DELEGATE_MODE);
    expect(normalizeAutoDelegateMode(42)).toBe(DEFAULT_AUTO_DELEGATE_MODE);
  });

  it('the verification mode accepts the three documented values', () => {
    expect(normalizeVerificationMode('fast')).toBe('fast');
    expect(normalizeVerificationMode('balanced')).toBe('balanced');
    expect(normalizeVerificationMode('strict')).toBe('strict');
  });

  it('an unknown / missing verification mode ⇒ the default `balanced`', () => {
    expect(normalizeVerificationMode('bogus')).toBe(DEFAULT_VERIFICATION_MODE);
    expect(normalizeVerificationMode(null)).toBe(DEFAULT_VERIFICATION_MODE);
  });

  it('the thinking cap accepts a positive number only', () => {
    expect(normalizeThinkingCapChars(5000)).toBe(5000);
    expect(normalizeThinkingCapChars(0)).toBe(DEFAULT_THINKING_CAP_CHARS);
    expect(normalizeThinkingCapChars(-1)).toBe(DEFAULT_THINKING_CAP_CHARS);
    expect(normalizeThinkingCapChars('5000')).toBe(DEFAULT_THINKING_CAP_CHARS);
    expect(normalizeThinkingCapChars(Number.NaN)).toBe(DEFAULT_THINKING_CAP_CHARS);
  });
});

describe('SA4E-454 harness-settings — the read outside the VS Code host', () => {
  it('the getters degrade to the defaults (no VS Code API available)', () => {
    expect(getAutoDelegateMode()).toBe(DEFAULT_AUTO_DELEGATE_MODE);
    expect(getVerificationMode()).toBe(DEFAULT_VERIFICATION_MODE);
    expect(getThinkingCapChars()).toBe(DEFAULT_THINKING_CAP_CHARS);
  });

  it('readHarnessSettings returns the five defaults, never throws', () => {
    expect(readHarnessSettings()).toEqual({
      autoDelegate: 'auto',
      verificationMode: 'balanced',
      thinkingCapChars: 0,
      leanMediumMode: true,
      cloudMaxConcurrency: 3,
    });
  });
});

describe('SA4E-454 harness-settings — the manifest declarations', () => {
  it('declares sdlcAgents.harness.autoDelegate (auto | always | off, default auto)', () => {
    const prop = manifestProperties()['sdlcAgents.harness.autoDelegate'];
    expect(prop).toBeDefined();
    expect(prop.type).toBe('string');
    expect(prop.enum).toEqual(['auto', 'always', 'off']);
    expect(prop.default).toBe('auto');
    expect(String(prop.markdownDescription)).toContain('always');
  });

  it('declares sdlcAgents.harness.verificationMode (fast | balanced | strict)', () => {
    const prop = manifestProperties()['sdlcAgents.harness.verificationMode'];
    expect(prop).toBeDefined();
    expect(prop.type).toBe('string');
    expect(prop.enum).toEqual(['fast', 'balanced', 'strict']);
    expect(prop.default).toBe('balanced');
  });

  it('declares sdlcAgents.harness.thinkingCapChars (number, default 0 = auto)', () => {
    const prop = manifestProperties()['sdlcAgents.harness.thinkingCapChars'];
    expect(prop).toBeDefined();
    expect(prop.type).toBe('number');
    expect(prop.default).toBe(0);
    expect(String(prop.markdownDescription)).toContain('16K');
  });
});
