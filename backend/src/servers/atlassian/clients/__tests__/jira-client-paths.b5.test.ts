/**
 * SA4E-445 / B5 — every dynamic Jira path segment / query value is
 * URI-encoded, and the static parts of the URL are NOT.
 *
 * BEFORE the fix: the issue key, the project key, the comment id and the JQL
 * were concatenated into the URL raw — a key with a slash or a JQL with `&`
 * broke out of the URL structure.
 */
import { describe, it, expect } from 'vitest';
import {
  boardEpicIssuesPath, commentPath, createMetaPath, issuePath, projectPath,
  searchJqlPath, userSearchPath, worklogPath,
} from '../jira-client-paths.js';

describe('SA4E-445 / B5 — the Jira paths encode every dynamic part', () => {
  it('encodes an issue key with a slash (it must not create a new path)', () => {
    const path = issuePath('ABC/../../admin', 'summary');
    expect(path).toBe('/rest/api/2/issue/ABC%2F..%2F..%2Fadmin?fields=summary');
  });

  it('encodes a project key and a comment id', () => {
    expect(projectPath('A B')).toBe('/rest/api/2/project/A%20B');
    expect(commentPath('ABC-1', '10/20')).toContain('/comment/10%2F20');
  });

  it('encodes the JQL query value and keeps the separators', () => {
    const path = searchJqlPath('project = ABC AND text ~ "a&b"');
    expect(path).toContain('jql=');
    expect(path).not.toContain('a&b');
    expect(path.startsWith('/rest/api/3/search/jql?')).toBe(true);
  });

  it('encodes the user search query', () => {
    expect(userSearchPath('a b&c')).toContain('query=a+b%26c');
  });

  it('encodes the worklog id and the epic id', () => {
    expect(worklogPath('ABC-1', '1/2')).toContain('/worklog/1%2F2');
    expect(boardEpicIssuesPath(1, '2/3')).toContain('/epic/2%2F3/issue');
  });

  it('encodes the createMeta project key', () => {
    expect(createMetaPath('A B')).toContain('projectKeys=A+B');
  });
});
