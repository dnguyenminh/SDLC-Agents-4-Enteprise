/** SA4E-445 Part 18C - JJ24 Read Code Block test helpers. */

/** Type alias for ReadCodeBlockEnvelope. */
export type TestEnvelope = {
  status: 'ok' | 'error';
  filePath: string;
  startLine: number;
  endLine: number;
  content: string;
  indexFresh: boolean;
  reindexed: boolean;
  totalLines: number;
  hasMore: boolean;
  indexed: boolean;
};

/** Helper: create a test envelope with default values. */
export function createTestEnvelope(overrides: Partial<TestEnvelope> = {}): TestEnvelope {
  return {
    status: 'ok',
    filePath: '/test/file.ts',
    startLine: 1,
    endLine: 5,
    content: 'line1\nline2\nline3\nline4\nline5',
    indexFresh: true,
    reindexed: false,
    totalLines: 5,
    hasMore: false,
    indexed: true,
    ...overrides,
  };
}

/** Helper: strip trailing \n (backslash-n literal) from content. */
export function stripTrailingBackslashN(contentWithTrailing: string): string {
  return contentWithTrailing.replace(/\\n$/, '');
}

/** Helper: clamp end line to total lines. */
export function clampEndLine(endLine: number, totalLines: number): number {
  return Math.min(endLine, totalLines);
}

/** Helper: create JJ24-mandated envelope for structure validation. */
export function createJj24Envelope(): any {
  return {
    status: 'ok' as const,
    filePath: 'string',
    startLine: 1,
    endLine: 10,
    content: 'content',
    indexFresh: true,
    reindexed: false,
    totalLines: 10,
    hasMore: false,
    indexed: true,
  };
}