/**
 * Jira REST path + query builders (SA4E-445 / B5).
 *
 * Every dynamic path segment (issue key, comment id, project key, ...) and
 * every dynamic query value is URI-encoded, so a value can never break out of
 * the URL structure. Static path parts (`/rest/api/2/issue`) are never
 * encoded, and the `?`, `&` and `=` separators are produced by URLSearchParams.
 */

/** Encode one dynamic path segment. */
function seg(value: string): string {
  return encodeURIComponent(value);
}

/** Build a query string from the defined entries ('' when there are none). */
export function query(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

/** `/rest/api/2/issue/{key}` (+ optional fields / expand query). */
export function issuePath(key: string, fields?: string, expand?: string): string {
  return `/rest/api/2/issue/${seg(key)}${query({ fields, expand })}`;
}

/** `/rest/api/2/issue/{key}` without a query string. */
export function issueItemPath(key: string): string {
  return `/rest/api/2/issue/${seg(key)}`;
}

/** `/rest/api/2/issue/{key}` + the deleteSubtasks flag. */
export function deleteIssuePath(key: string, deleteSubtasks: boolean): string {
  const flag = deleteSubtasks ? query({ deleteSubtasks: true }) : '';
  return `${issueItemPath(key)}${flag}`;
}

/** `/rest/api/2/issue/{key}/transitions` */
export function transitionsPath(key: string): string {
  return `${issueItemPath(key)}/transitions`;
}

/** `/rest/api/2/issue/{key}/comment` (+ paging query). */
export function commentsPath(key: string, startAt?: number, maxResults?: number): string {
  return `${issueItemPath(key)}/comment${query({ startAt, maxResults })}`;
}

/** `/rest/api/2/issue/{key}/comment/{commentId}` */
export function commentPath(key: string, commentId: string): string {
  return `${commentsPath(key)}/${seg(commentId)}`;
}

/** `/rest/api/2/issue/{key}/attachments` */
export function attachmentsPath(key: string): string {
  return `${issueItemPath(key)}/attachments`;
}

/** `/rest/api/2/issue/{key}/watchers` */
export function watchersPath(key: string): string {
  return `${issueItemPath(key)}/watchers`;
}

/** `/rest/api/2/issue/{key}/worklog` (+ paging query). */
export function worklogsPath(key: string, startAt?: number, maxResults?: number): string {
  return `${issueItemPath(key)}/worklog${query({ startAt, maxResults })}`;
}

/** `/rest/api/2/issue/{key}/worklog/{worklogId}` */
export function worklogPath(key: string, worklogId: string): string {
  return `${worklogsPath(key)}/${seg(worklogId)}`;
}

/** `/rest/api/2/issue/{key}/editmeta` */
export function editMetaPath(key: string): string {
  return `${issueItemPath(key)}/editmeta`;
}

/** `/rest/api/2/issue/createmeta?projectKeys={projectKey}&expand=...` */
export function createMetaPath(projectKey: string): string {
  return `/rest/api/2/issue/createmeta${query({ projectKeys: projectKey, expand: 'projects.issuetypes.fields' })}`;
}

/** `/rest/api/2/project/{key}` */
export function projectPath(key: string): string {
  return `/rest/api/2/project/${seg(key)}`;
}

/** `/rest/api/2/project/{key}/versions` */
export function projectVersionsPath(key: string): string {
  return `${projectPath(key)}/versions`;
}

/** `/rest/api/2/project/{key}/components` */
export function projectComponentsPath(key: string): string {
  return `${projectPath(key)}/components`;
}

/** `/rest/api/2/project/{key}/role` */
export function projectRolesPath(key: string): string {
  return `${projectPath(key)}/role`;
}

/** `/rest/api/2/attachment/{id}` */
export function attachmentPath(id: string): string {
  return `/rest/api/2/attachment/${seg(id)}`;
}

/** `/rest/api/2/filter/{id}` */
export function filterPath(id: string): string {
  return `/rest/api/2/filter/${seg(id)}`;
}

/** `/rest/api/2/customFieldOption/{fieldId}` */
export function customFieldOptionPath(fieldId: string): string {
  return `/rest/api/2/customFieldOption/${seg(fieldId)}`;
}

/** `/rest/api/3/search/jql?...` */
export function searchJqlPath(
  jql: string, fields?: string, expand?: string, startAt?: number, maxResults?: number,
): string {
  return `/rest/api/3/search/jql${query({ jql, startAt, maxResults, fields, expand })}`;
}

/** `/rest/api/2/user/search?query=...` */
export function userSearchPath(queryText: string, startAt?: number, maxResults?: number): string {
  return `/rest/api/2/user/search${query({ query: queryText, startAt, maxResults })}`;
}

/** `/rest/agile/1.0/board` (+ paging query). */
export function boardsPath(startAt?: number, maxResults?: number): string {
  return `/rest/agile/1.0/board${query({ startAt, maxResults })}`;
}

/** `/rest/agile/1.0/board/{boardId}/sprint` (+ paging query). */
export function boardSprintsPath(boardId: number, startAt?: number, maxResults?: number): string {
  return `/rest/agile/1.0/board/${seg(String(boardId))}/sprint${query({ startAt, maxResults })}`;
}

/** `/rest/agile/1.0/board/{boardId}/sprint/{sprintId}/issue` (+ paging query). */
export function boardSprintIssuesPath(
  boardId: number, sprintId: number, startAt?: number, maxResults?: number,
): string {
  const base = `/rest/agile/1.0/board/${seg(String(boardId))}/sprint/${seg(String(sprintId))}/issue`;
  return `${base}${query({ startAt, maxResults })}`;
}

/** `/rest/agile/1.0/board/{boardId}/backlog` (+ paging query). */
export function boardBacklogPath(boardId: number, startAt?: number, maxResults?: number): string {
  return `/rest/agile/1.0/board/${seg(String(boardId))}/backlog${query({ startAt, maxResults })}`;
}

/** `/rest/agile/1.0/board/{boardId}/epic/{epicId}/issue` (+ paging query). */
export function boardEpicIssuesPath(
  boardId: number, epicId: number | string, startAt?: number, maxResults?: number,
): string {
  const base = `/rest/agile/1.0/board/${seg(String(boardId))}/epic/${seg(String(epicId))}/issue`;
  return `${base}${query({ startAt, maxResults })}`;
}
