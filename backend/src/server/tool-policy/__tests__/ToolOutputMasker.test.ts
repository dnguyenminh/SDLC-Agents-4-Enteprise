/**
 * Unit tests for ToolOutputMasker (SA4E-483).
 * Covers none / pii-secrets (incl. fenced code blocks per SEC-483-02) / strict /
 * nested MCP content[i].text JSON / cycles / depth >32 / size >2MB fail-closed (SEC-483-05).
 */
import { describe, it, expect } from 'vitest';
import { applyOutputMasking, MaskingGateError, MAX_MASK_BYTES } from '../ToolOutputMasker.js';

const FAKE_KEY = 'sk-1234567890abcdefghijklmnop';
const FAKE_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMTIzNDU2In0.signature1234567890';
const FAKE_CONN = 'postgres://admin:supersecret@db.internal:5432/prod';
const FAKE_EMAIL = 'alice.smith@example.com';

describe('ToolOutputMasker', () => {
  it('passes through unchanged when level is none', () => {
    const payload = { text: `contact ${FAKE_EMAIL} with ${FAKE_KEY}` };
    expect(applyOutputMasking(payload, 'none')).toBe(payload);
  });

  it('masks credentials INSIDE fenced code blocks under pii-secrets (SEC-483-02)', () => {
    const payload = {
      content: [
        {
          type: 'text',
          text: `Email: ${FAKE_EMAIL}\n\`\`\`env\nOPENAI_KEY=${FAKE_KEY}\nJWT=${FAKE_JWT}\nDB=${FAKE_CONN}\n\`\`\``,
        },
      ],
    };
    const masked = applyOutputMasking(payload, 'pii-secrets') as { content: Array<{ text: string }> };
    const out = masked.content[0].text;
    expect(out).not.toContain(FAKE_EMAIL);
    expect(out).not.toContain(FAKE_KEY);
    expect(out).not.toContain(FAKE_JWT);
    expect(out).not.toContain('supersecret');
    expect(out).toContain('[REDACTED]');
  });

  it('masks ALL PII and credentials including inside code blocks with [REDACTED] under strict (OI-01)', () => {
    const payload = {
      content: [
        {
          type: 'text',
          text: `\`\`\`ts\nconst email = "${FAKE_EMAIL}";\nconst key = "${FAKE_KEY}";\n\`\`\``,
        },
      ],
    };
    const masked = applyOutputMasking(payload, 'strict') as { content: Array<{ text: string }> };
    const out = masked.content[0].text;
    expect(out).not.toContain(FAKE_EMAIL);
    expect(out).not.toContain(FAKE_KEY);
    expect(out).not.toContain('sk-');
    expect(out).toContain('[REDACTED]');
  });

  it('masks JSON-encoded strings inside content[i].text leaves', () => {
    const payload = {
      content: [{ type: 'text', text: JSON.stringify({ email: FAKE_EMAIL, token: FAKE_KEY }) }],
    };
    const masked = applyOutputMasking(payload, 'strict') as { content: Array<{ text: string }> };
    const inner = JSON.parse(masked.content[0].text);
    expect(inner.email).toBe('[REDACTED]');
    expect(inner.token).toBe('[REDACTED]');
  });

  it('fails closed with MaskingGateError on circular objects (SEC-483-05)', () => {
    const cyclic: Record<string, unknown> = { a: 'hello' };
    cyclic.self = cyclic;
    expect(() => applyOutputMasking(cyclic, 'pii-secrets')).toThrow(MaskingGateError);
  });

  it('fails closed with MaskingGateError on BigInt values (SEC-483-05)', () => {
    expect(() => applyOutputMasking({ n: BigInt(123) }, 'strict')).toThrow(MaskingGateError);
  });

  it('fails closed with MaskingGateError when nesting depth exceeds 32', () => {
    let deep: Record<string, unknown> = { leaf: 'ok' };
    for (let i = 0; i < 35; i++) deep = { nested: deep };
    expect(() => applyOutputMasking(deep, 'strict')).toThrow(MaskingGateError);
  });

  it('fails closed with MaskingGateError when payload exceeds MAX_MASK_BYTES (2 MB)', () => {
    const huge = { data: 'x'.repeat(MAX_MASK_BYTES + 1024) };
    expect(() => applyOutputMasking(huge, 'pii-secrets')).toThrow(MaskingGateError);
  });
});
