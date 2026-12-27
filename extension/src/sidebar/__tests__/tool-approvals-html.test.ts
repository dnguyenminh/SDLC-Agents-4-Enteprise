/**
 * Unit tests for tool-approvals-html (SA4E-483).
 * Covers CSPRNG nonce CSP, `escHtml` escaping single quotes (SEC-483-06),
 * filter pills, disabled Clear All when empty, and policy/override badges.
 */
import { describe, it, expect } from 'vitest';
import { buildToolApprovalsHtml, escHtml, generateCspNonce } from '../tool-approvals-html';

describe('tool-approvals-html', () => {
  it('generates distinct base64 CSPRNG nonces (SEC-483-06)', () => {
    const a = generateCspNonce();
    const b = generateCspNonce();
    expect(a.length).toBeGreaterThanOrEqual(20);
    expect(a).not.toBe(b);
  });

  it('escapes &, <, >, ", and single quotes (SEC-483-06)', () => {
    expect(escHtml(`<img src="x" onerror='alert(1)'> &`)).toBe(
      '&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt; &amp;',
    );
  });

  it('embeds strict nonce CSP, all 5 filter pills, disabled Clear All, and override badge', () => {
    const nonce = generateCspNonce();
    const html = buildToolApprovalsHtml(nonce);
    expect(html).toContain(`script-src 'nonce-${nonce}';`);
    expect(html).toContain(`default-src 'none';`);
    expect(html).toContain('data-pill="all"');
    expect(html).toContain('data-pill="saved"');
    expect(html).toContain('data-pill="workspace"');
    expect(html).toContain('data-pill="global"');
    expect(html).toContain('data-pill="hidden"');
    expect(html).toContain('id="clearAll" class="danger" disabled');
    expect(html).toContain('Prompted (server override)');
    expect(html).toContain('Hidden by server');
  });
});
