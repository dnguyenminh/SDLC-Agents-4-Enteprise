/**
 * Group C — task normaliser and the strict `needsExecution` rule (design-c §6.2).
 */
import { describe, expect, it } from 'vitest';
import { fold, keywordTokens, needsExecution, normalizeTokens, splitSegments, stem } from '../task-normalizer.js';

describe('normalizeTokens', () => {
  it('lower-cases, de-accents, folds Vietnamese synonyms and stems', () => {
    expect(normalizeTokens('Chạy bộ Tests')).toEqual(['run', 'bo', 'test']);
    expect(normalizeTokens('kiểm thử và thiết kế')).toEqual(['test', 'and', 'design']);
    expect(stem('tests')).toBe('test');
    expect(stem('business')).toBe('business');
  });

  it('is deterministic', () => {
    expect(normalizeTokens('Write the TDD')).toEqual(normalizeTokens('Write the TDD'));
    expect(fold('Đ')).toBe('d');
  });

  it('keywordTokens drops stopwords and duplicates', () => {
    expect(keywordTokens('use-cases')).toEqual(['use', 'case']);
    expect(keywordTokens('business analysis of the of')).toEqual(['business', 'analysi']);
  });
});

describe('splitSegments', () => {
  it('splits on sentences, newlines and connectors but keeps file names whole', () => {
    expect(splitSegments('Review. Then run vitest')).toEqual([['review'], [], ['run', 'vitest']]);
    const segs = splitSegments('vitest run src/a.test.ts');
    expect(segs).toEqual([['vitest', 'run', 'src/a.test.ts']]);
  });

  it('does not split "build and test" after a lone exec verb', () => {
    expect(splitSegments('Build and test the app')).toEqual([['build', 'and', 'test', 'the', 'app']]);
    expect(splitSegments('install deps and run tests').length).toBe(2);
  });
});

describe('needsExecution', () => {
  it.each([
    'run the full test suite', 'please run npm test', 'then build the extension', 'chạy bộ test', 'install deps',
    'Build and test the app', 'then build', '1. run vitest run src/a.test.ts', '- install', '2) run npm test',
    'Context: auth review.\nTask: run npm test', 'write the TDD then run the tests',
    'Review the auth flow. Then run vitest for it', 'Task: please run the full suite',
  ])('positive: %s', (task) => {
    expect(needsExecution(task)).toBe(true);
  });

  it.each([
    'review how the pipeline runs', 'review the build config', 'explain the build configuration',
    'the build is slow', 'tests are running', 'Task: explain the build configuration', 'vitest run src/a.test.ts',
    'please look at this', '',
  ])('negative: %s', (task) => {
    expect(needsExecution(task)).toBe(false);
  });
});
