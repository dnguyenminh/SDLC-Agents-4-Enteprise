/**
 * SA4E-479 FEAT-003 — wiring contract of the Migrations admin UI (no browser needed): the SPA
 * shell (index.html) must mount the two new script files, register the PAGES entry and the
 * renderPage case, and the page files must honour the TDD 10 output rules (no
 * dangerouslySetInnerHTML, the 200-line gate, the existing `admin_token` storage only).
 * The behavioural UI tests live in tests/e2e/admin-ui.migrations.ui.test.ts (Playwright).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ADMIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../viewer/admin');
const html = readFileSync(path.join(ADMIN_DIR, 'index.html'), 'utf8');
const page = readFileSync(path.join(ADMIN_DIR, 'migrations-page.js'), 'utf8');
const dialogs = readFileSync(path.join(ADMIN_DIR, 'migrations-dialogs.js'), 'utf8');

describe('index.html wiring (TDD checklist item 9)', () => {
  it('loads both migrations scripts next to the other /admin assets', () => {
    expect(html).toContain('<script src="/admin/migrations-dialogs.js?v=1"></script>');
    expect(html).toContain('<script src="/admin/migrations-page.js?v=1"></script>');
    // dialogs must load before the page (the page reads window.MigrationsDialogs at render time)
    expect(html.indexOf('migrations-dialogs.js')).toBeLessThan(html.indexOf('migrations-page.js'));
  });

  it('registers the Migrations page (RBAC_MANAGE) and renders it', () => {
    expect(html).toContain("{id:'migrations',label:'Migrations',perm:'RBAC_MANAGE',icon:'🧭'}");
    expect(html).toContain("case'migrations':return<MigrationsPage/>;");
  });
});

describe('UI output rules (TDD 10, 11)', () => {
  it('never uses dangerouslySetInnerHTML (comment mentions are fine)', () => {
    expect(page).not.toMatch(/dangerouslySetInnerHTML\s*[:=]/);
    expect(dialogs).not.toMatch(/dangerouslySetInnerHTML\s*[:=]/);
  });

  it('renders SQL and logs as <pre> text nodes', () => {
    expect(page).toContain("'pre'");
    expect(dialogs).toContain("'pre'");
  });

  it('keeps the Confirm button disabled until the typed name matches the target', () => {
    expect(dialogs).toContain('selected === target.database');
    expect(dialogs).toContain('disabled: !matched || busy');
  });

  it('reuses the existing admin_token storage and adds no new one', () => {
    // The page delegates to the SPA api() helper; it must not touch localStorage itself.
    expect(page).not.toMatch(/localStorage\.(get|set|remove)Item/);
    expect(dialogs).not.toMatch(/localStorage\.(get|set|remove)Item/);
    expect(page).toContain("api('/migrations')");
  });

  it('sends the mutating action header on every POST', () => {
    expect(page).toContain("'X-SA4E-Admin-Action': 'migrations'");
  });

  it('honours the 200-line file gate', () => {
    expect(page.split('\n').length).toBeLessThanOrEqual(200);
    expect(dialogs.split('\n').length).toBeLessThanOrEqual(200);
  });
});