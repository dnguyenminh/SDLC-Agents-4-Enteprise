/**
 * SA4E-335 — normalizeBashCommand + DESTRUCTIVE_BASH_PATTERNS unit tests
 * (chat/engine/bash-command-patterns). Shared samples:
 * bash-approval-branch.fixture.ts; guard branches: bash-approval-branch.test.ts.
 */
import { describe, it, expect } from 'vitest';
import {
  DESTRUCTIVE_BASH_PATTERNS,
  normalizeBashCommand,
  matchedDestructiveBashCategory,
} from '../../chat/engine/bash-command-patterns';
import { DESTRUCTIVE_SAMPLES, SAFE_SAMPLES } from './bash-approval-branch.fixture';

describe('normalizeBashCommand', () => {
  it('de-obfuscates backticks, backslashes, whitespace and case', () => {
    expect(normalizeBashCommand('Docker` Volume   RM vol').text).toBe('docker volume rm vol');
    expect(normalizeBashCommand('d\\ocker volume rm vol').text).toBe('docker volume rm vol');
    expect(normalizeBashCommand('\n\t docker   volume\n rm x \n').text).toBe('docker volume rm x');
  });

  it('never throws on null/undefined/non-string input', () => {
    expect(normalizeBashCommand(null).text).toBe('');
    expect(normalizeBashCommand(undefined).text).toBe('');
    expect(normalizeBashCommand(42).text).toBe('42');
  });
});

describe('DESTRUCTIVE_BASH_PATTERNS / matchedDestructiveBashCategory', () => {
  it.each(DESTRUCTIVE_SAMPLES)('flags destructive: %s', (command) => {
    const { text } = normalizeBashCommand(command);
    const category = matchedDestructiveBashCategory(text);
    expect(category, command).not.toBeNull();
    expect(category).toMatch(/^DESTRUCTIVE_BASH_/);
  });

  it.each(SAFE_SAMPLES)('allows non-destructive: %s', (command) => {
    const { text } = normalizeBashCommand(command);
    expect(matchedDestructiveBashCategory(text), command).toBeNull();
  });

  it('detects the SA4E-335 incident command after de-obfuscation', () => {
    const obfuscated = 'docker` compose -f docker-compose.yml down -v';
    const category = matchedDestructiveBashCategory(normalizeBashCommand(obfuscated).text);
    expect(category).not.toBeNull();
    expect(matchedDestructiveBashCategory(normalizeBashCommand('d\\ocker volume rm vol').text)).not.toBeNull();
  });

  it('matches the SA4E-335 incident command with the exact PS-parity pattern', () => {
    const incident = 'docker compose -f docker-compose.yml down -v';
    const psParity = /docker\s+compose\b.*\sdown\b.*\s(-v|--volumes)\b/i;
    expect(psParity.test(incident)).toBe(true);
    expect(DESTRUCTIVE_BASH_PATTERNS.some((p) => p.test(incident))).toBe(true);
  });

  it('returns null for empty input', () => {
    expect(matchedDestructiveBashCategory('')).toBeNull();
  });
});
