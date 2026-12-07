/** SA4E-445 B3: command observation and the environment facts learned from it. */
import { describe, it, expect } from 'vitest';
import {
  errorClass, formFailed, formWorked, observeSegment, segments, testsRan, unwrap,
} from '../observe.js';
import { claimOf, proposeFacts, verdictFor } from '../env-facts.js';

describe('unwrap / segments', () => {
  it('strips the shell wrapper', () => {
    expect(unwrap('/bin/bash -lc "npm test"')).toBe('npm test');
    expect(unwrap('npm test')).toBe('npm test');
  });

  it('splits a compound command outside quotes', () => {
    expect(segments('cd repo && npm test | tail -5')).toEqual(['cd repo', 'npm test', 'tail -5']);
  });

  it('keeps a quoted segment intact', () => {
    expect(segments('echo "a && b"')).toEqual(['echo "a && b"']);
  });
});

describe('errorClass', () => {
  it('reads the environmental error class off the output', () => {
    expect(errorClass('ModuleNotFoundError: No module named x')).toBe('module_missing');
    expect(errorClass("'ruff' is not recognized as an internal command")).toBe('command_missing');
    expect(errorClass('connect ECONNREFUSED 127.0.0.1:443')).toBe('connection_refused');
    expect(errorClass('all good')).toBeUndefined();
  });
});

describe('testsRan', () => {
  it('detects a real test run', () => {
    expect(testsRan('Tests run: 12, Failures: 0')).toBe(true);
    expect(testsRan('nothing here')).toBe(false);
  });
});

describe('observeSegment', () => {
  it('classifies the intent of a test run', () => {
    const obs = observeSegment('npx vitest run src', 'Tests run: 3', true);
    expect(obs.intent).toBe('run_tests');
    expect(obs.outcome).toBe('ran');
    expect(obs.testsRan).toBe(true);
    expect(formWorked(obs)).toBe(true);
  });

  it('marks a missing module as a failing FORM', () => {
    const obs = observeSegment('pytest tests/', 'ModuleNotFoundError: No module named app', false);
    expect(obs.outcome).toBe('module_missing');
    expect(formFailed(obs)).toBe(true);
    expect(formWorked(obs)).toBe(false);
  });

  it('collects the host of a fetch', () => {
    const obs = observeSegment('curl https://registry.npmjs.org/x', 'Connection refused', false);
    expect(obs.intent).toBe('fetch');
    expect(obs.hosts).toEqual(['registry.npmjs.org']);
  });
});

describe('proposeFacts', () => {
  it('proposes a FormRepair when one form fails and another works', () => {
    const failed = observeSegment('pytest tests/', 'ModuleNotFoundError: No module named app', false);
    const worked = observeSegment('python -m pytest tests/', 'Tests run: 3', true);
    const proposals = proposeFacts({ observations: [failed, worked], editedFiles: ['a.py'] });
    const repair = proposals.find((p) => p.family === 'form_repair');
    expect(repair).toBeDefined();
    expect(repair?.params.a).toBe('pytest');
    expect(repair?.params.b).toBe('python -m pytest');
  });

  it('proposes a Boundary when every fetch to a host is refused', () => {
    const refused = observeSegment('curl https://example.com/x', 'Connection refused', false);
    const proposals = proposeFacts({ observations: [refused], editedFiles: [] });
    const boundary = proposals.find((p) => p.family === 'boundary');
    expect(boundary).toBeDefined();
    expect(boundary?.params.hosts).toEqual({ 'example.com': 1 });
  });

  it('proposes an EnvValue when the code asks for a variable and a run that sets it works', () => {
    const needed = observeSegment('npm test', 'environment variable API_KEY is required', false);
    const good = observeSegment('API_KEY=abc npm test', 'Tests run: 1', true);
    const proposals = proposeFacts({ observations: [needed, good], editedFiles: [] });
    const env = proposals.find((p) => p.family === 'env_value');
    expect(env).toBeDefined();
    expect(env?.params.var).toBe('API_KEY');
  });

  it('proposes an AbsentTool when a command is not installed and nothing works', () => {
    const missing = observeSegment('ruff check .', "'ruff' is not recognized as an internal command", false);
    const proposals = proposeFacts({ observations: [missing], editedFiles: [] });
    const absent = proposals.find((p) => p.family === 'absent_tool');
    expect(absent).toBeDefined();
    expect(absent?.params.tool).toBe('ruff');
  });
});

describe('verdictFor', () => {
  it('contradicts a FormRepair when the failing form works', () => {
    const now = observeSegment('pytest tests/', 'Tests run: 3', true);
    const verdict = verdictFor('form_repair', { a: 'pytest', b: 'python -m pytest' }, { observations: [now], editedFiles: [] });
    expect(verdict).toBe('contradict');
  });

  it('confirms a FormRepair when the failing form fails again', () => {
    const again = observeSegment('pytest tests/', 'ModuleNotFoundError: No module named app', false);
    const verdict = verdictFor('form_repair', { a: 'pytest', b: 'python -m pytest' }, { observations: [again], editedFiles: [] });
    expect(verdict).toBe('confirm');
  });

  it('says nothing when the session did not exercise the fact', () => {
    const verdict = verdictFor('form_repair', { a: 'pytest' }, { observations: [], editedFiles: [] });
    expect(verdict).toBeNull();
  });
});

describe('claimOf', () => {
  it('states the FormRepair as a fact about the environment', () => {
    const claim = claimOf('form_repair', { a: 'pytest', b: 'python -m pytest', error: 'module_missing' });
    expect(claim).toContain('`pytest` fails here');
    expect(claim).toContain('`python -m pytest` works');
  });

  it('states the Boundary as a fact', () => {
    const claim = claimOf('boundary', { hosts: { 'example.com': 2 } });
    expect(claim).toContain('example.com');
    expect(claim).toContain('refused');
  });
});
