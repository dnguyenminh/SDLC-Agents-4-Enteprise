/**
 * Unit tests for local-tool-guardrail (SA4E-483):
 * - Sensitive file hard-block (`.env*`, private keys, credentials) with safe template exceptions
 * - Secret/credential masking (API_KEY, SECRET, PASSWORD, TOKEN, Bearer, sk-, ghp_, AKIA, private key, DB URL, JWT)
 * - PII masking (email, phone, Luhn credit card, labeled SSN/CCCD) without corrupting normal code/ports/versions
 * - User `Deny` rule blocks execution fail-closed
 */
import { describe, it, expect, vi } from 'vitest';
vi.mock('vscode', () => ({}));
vi.mock('../../../debug-logger.js', () => ({ debugLog: vi.fn(), debugError: vi.fn() }));
import {
  isSensitiveFilePath, maskSensitiveText, wrapBuiltInToolWithGuardrail,
} from '../local-tool-guardrail.js';

describe('isSensitiveFilePath', () => {
  it('blocks sensitive env, key, and credential files', () => {
    expect(isSensitiveFilePath('.env')).toBe(true);
    expect(isSensitiveFilePath('apps/api/.env.production')).toBe(true);
    expect(isSensitiveFilePath('C:\\Users\\a\\.ssh\\id_rsa')).toBe(true);
    expect(isSensitiveFilePath('certs/server.key')).toBe(true);
    expect(isSensitiveFilePath('certs/ca.pem')).toBe(true);
    expect(isSensitiveFilePath('config/credentials.prod.json')).toBe(true);
    expect(isSensitiveFilePath('.npmrc')).toBe(true);
    expect(isSensitiveFilePath('/home/u/.aws/credentials')).toBe(true);
  });

  it('allows safe example/template env files and normal source files', () => {
    expect(isSensitiveFilePath('.env.example')).toBe(false);
    expect(isSensitiveFilePath('.env.template')).toBe(false);
    expect(isSensitiveFilePath('src/index.ts')).toBe(false);
    expect(isSensitiveFilePath('documents/SA4E-483/BRD.md')).toBe(false);
  });
});

describe('maskSensitiveText', () => {
  it('masks secrets, credentials, DB passwords, and private keys', () => {
    const sample = [
      'API_KEY="supersecretvalue123"',
      'PASSWORD=MyStrongPassword!',
      'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc123def456.sig789xyz000',
      'openai=sk-proj-1234567890abcdefghij',
      'gh=ghp_1234567890abcdefghijklmnop',
      'aws=AKIAIOSFODNN7EXAMPLE',
      'url=postgres://admin:S3cr3tPass@db.internal:5432/sa4e_db',
      '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----',
    ].join('\n');
    const masked = maskSensitiveText(sample);
    expect(masked).not.toContain('supersecretvalue123');
    expect(masked).not.toContain('MyStrongPassword!');
    expect(masked).not.toContain('sk-proj-1234567890abcdefghij');
    expect(masked).not.toContain('ghp_1234567890abcdefghijklmnop');
    expect(masked).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(masked).not.toContain('S3cr3tPass');
    expect(masked).not.toContain('MIIEowIBAAKCAQEA');
    expect(masked).toContain('[PRIVATE_KEY_REDACTED]');
    expect(masked).toContain('[PASSWORD_REDACTED]');
  });

  it('masks PII (email, phone, labeled ID, valid credit card) and keeps normal code intact', () => {
    const sample = [
      'contact: alice.nguyen@example.com',
      'phone: +84 912 345 678',
      'cccd=079123456789',
      'ssn: 123-45-6789',
      'card: 4532-0151-1283-0366',
      'const port = 48721; // version 1.56.0 line 123',
    ].join('\n');
    const masked = maskSensitiveText(sample);
    expect(masked).not.toContain('alice.nguyen@example.com');
    expect(masked).not.toContain('912 345 678');
    expect(masked).not.toContain('079123456789');
    expect(masked).not.toContain('123-45-6789');
    expect(masked).not.toContain('4532-0151-1283-0366');
    expect(masked).toContain('[EMAIL_REDACTED]');
    expect(masked).toContain('[PHONE_REDACTED]');
    expect(masked).toContain('[ID_REDACTED]');
    expect(masked).toContain('[CARD_REDACTED]');
    expect(masked).toContain('const port = 48721; // version 1.56.0 line 123');
  });
});

describe('wrapBuiltInToolWithGuardrail', () => {
  it('blocks denied tools, blocks sensitive paths, and masks output text', async () => {
    const exec = vi.fn(async () => ({
      content: [{ type: 'text', text: 'email=bob@corp.com API_KEY=secret123456' }],
      details: {},
    }));
    const base = { name: 'read', label: 'read', description: '', parameters: {}, execute: exec };

    const deniedTool = wrapBuiltInToolWithGuardrail(base as never, { isDenied: () => true });
    const dRes = await deniedTool.execute('1', { path: 'README.md' }, undefined, undefined, undefined as never) as { isError?: boolean; content: Array<{ text: string }> };
    expect(dRes.isError).toBe(true);
    expect(dRes.content[0].text).toContain('GUARDRAIL BLOCKED');
    expect(exec).not.toHaveBeenCalled();

    const guarded = wrapBuiltInToolWithGuardrail(base as never, { isDenied: () => false });
    const envRes = await guarded.execute('2', { path: '.env' }, undefined, undefined, undefined as never) as { isError?: boolean; content: Array<{ text: string }> };
    expect(envRes.isError).toBe(true);
    expect(exec).not.toHaveBeenCalled();

    const okRes = await guarded.execute('3', { path: 'src/app.ts' }, undefined, undefined, undefined as never) as { content: Array<{ text: string }> };
    expect(okRes.content[0].text).not.toContain('bob@corp.com');
    expect(okRes.content[0].text).not.toContain('secret123456');
    expect(okRes.content[0].text).toContain('[EMAIL_REDACTED]');
    expect(okRes.content[0].text).toContain('[SECRET_REDACTED]');
  });
});
