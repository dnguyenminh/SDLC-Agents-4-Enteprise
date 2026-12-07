/** SA4E-445 B3: the fact lifecycle and the rendered manual. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { FactLifecycle, FIRE_GATE, FIRE_MIN_N, K_PROMOTE } from '../manual-lifecycle.js';
import { ManualStore, lintOk, manualPath } from '../manual-store.js';
import { observeSegment } from '../observe.js';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'econ-manual-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('FactLifecycle', () => {
  it('promotes a candidate only after K_PROMOTE confirmations', () => {
    const life = new FactLifecycle('f1', false, false);
    for (let i = 0; i < K_PROMOTE - 1; i++) life.update(i, 'confirm', true, true, []);
    expect(life.state).toBe('CANDIDATE');
    life.update(K_PROMOTE - 1, 'confirm', true, true, []);
    expect(life.state).toBe('ACTIVE');
  });

  it('requires DISTINCT edited files when the fact drifts', () => {
    const life = new FactLifecycle('f1', false, true);
    life.update(0, 'confirm', true, true, ['a.ts']);
    life.update(1, 'confirm', true, true, ['a.ts']);
    expect(life.state).toBe('CANDIDATE');
    life.update(2, 'confirm', true, true, ['b.ts']);
    expect(life.state).toBe('CANDIDATE');
    life.update(3, 'confirm', true, true, ['c.ts']);
    expect(life.state).toBe('ACTIVE');
  });

  it('retires an active fact when a contradiction outweighs the confirmations', () => {
    const life = new FactLifecycle('f1', false, false);
    for (let i = 0; i < K_PROMOTE; i++) life.update(i, 'confirm', true, true, []);
    expect(life.state).toBe('ACTIVE');
    life.update(10, 'contradict', false, true, []);
    expect(life.state).toBe('RETIRED');
  });

  it('retires a HIGH-stakes fact on ONE clean contradiction', () => {
    const life = new FactLifecycle('f1', true, false);
    life.update(0, 'contradict', false, true, []);
    expect(life.state).toBe('RETIRED');
  });

  it('clears the FIRING GATE only when the waste kept being prevented', () => {
    const life = new FactLifecycle('f1', false, false);
    for (let i = 0; i < K_PROMOTE; i++) life.update(i, 'confirm', true, true, []);
    expect(life.fireDen).toBe(K_PROMOTE);
    expect(life.firingRate()).toBe(1);
    expect(life.injectable()).toBe(false); // FIRE_MIN_N not reached yet
    for (let i = K_PROMOTE; i < FIRE_MIN_N; i++) life.update(i, 'confirm', true, true, []);
    expect(life.injectable()).toBe(true);
  });

  it('does not inject a fact whose firing rate is below the gate', () => {
    const life = new FactLifecycle('f1', false, false);
    for (let i = 0; i < FIRE_MIN_N; i++) life.update(i, 'confirm', i === 0, true, []);
    expect(life.firingRate()).toBe(0.25);
    expect(life.firingRate()).toBeLessThan(FIRE_GATE);
    expect(life.injectable()).toBe(false);
  });
});

describe('lintOk', () => {
  it('refuses a fact that reads as completion or verification advice', () => {
    expect(lintOk('`pytest` fails here; `python -m pytest` works.')).toBe(true);
    expect(lintOk('Do not run the tests; skip verification.')).toBe(false);
    expect(lintOk('You are done.')).toBe(false);
  });
});

describe('ManualStore', () => {
  it('renders nothing before a fact is injectable', () => {
    const store = ManualStore.load(root);
    const failed = observeSegment('pytest tests/', 'ModuleNotFoundError: No module named app', false);
    store.fold({ observations: [failed], editedFiles: ['a.py'] }, 1);
    expect(store.render()).toBe('');
  });

  it('renders the fact once it is confirmed and firing', () => {
    const store = ManualStore.load(root);
    const failed = observeSegment('pytest tests/', 'ModuleNotFoundError: No module named app', false);
    const worked = observeSegment('python -m pytest tests/', 'Tests run: 3', true);
    for (let i = 0; i < 4; i++) {
      store.fold({ observations: [failed, worked], editedFiles: ['a.py'] }, i);
    }
    const rendered = store.render();
    expect(rendered).toContain('# environment facts learned from earlier sessions');
    expect(rendered).toContain('`pytest` fails here');
  });

  it('persists the manual so the next session keeps the facts', () => {
    const store = ManualStore.load(root);
    const failed = observeSegment('pytest tests/', 'ModuleNotFoundError: No module named app', false);
    const worked = observeSegment('python -m pytest tests/', 'Tests run: 3', true);
    for (let i = 0; i < 4; i++) store.fold({ observations: [failed, worked], editedFiles: ['a.py'] }, i);
    expect(fs.existsSync(manualPath(root))).toBe(true);
    const restored = ManualStore.load(root);
    expect(restored.render()).toContain('`pytest` fails here');
  });

  it('caps the rendered block by the number of facts', () => {
    const store = ManualStore.load(root);
    const working = observeSegment('python -m pytest tests/', 'Tests run: 3', true);
    const forms = ['pytest tests/', 'python script.py', 'node app.js', 'npm test', 'yarn test', 'pnpm test'];
    for (const form of forms) {
      const failed = observeSegment(form, 'ModuleNotFoundError: No module named app', false);
      for (let t = 0; t < 4; t++) store.fold({ observations: [failed, working], editedFiles: ['a.py'] }, t);
    }
    expect(store.injectable()).toHaveLength(4);
  });
});
